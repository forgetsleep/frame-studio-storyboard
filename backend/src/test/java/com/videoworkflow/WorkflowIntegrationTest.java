package com.videoworkflow;

import com.videoworkflow.enums.Role;
import com.videoworkflow.enums.*;
import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.entity.Account;


import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:workflowtest;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=create-drop"
    })
@AutoConfigureMockMvc
class WorkflowIntegrationTest {
  @Autowired MockMvc mvc;
  @Autowired ObjectMapper json;
  @Autowired WebApplicationContext context;
  @Autowired AccountRepository accounts;
  String assignee;

  @BeforeEach
  void authenticated() {
    var user =
        accounts
            .findByUsername("regression")
            .orElseGet(
                () -> {
                  var a = new Account();
                  a.username = "regression";
                  a.displayName = "测试管理员";
                  a.passwordHash = "unused";
                  a.role = Role.MANAGER;
                  return accounts.saveAndFlush(a);
                });
    assignee = user.id;
    mvc =
        MockMvcBuilders.webAppContextSetup(context)
            .apply(springSecurity())
            .defaultRequest(get("/").with(user("regression").roles("MANAGER")).with(csrf()))
            .build();
  }

  @Test
  void explicitExampleInheritedOnPromotion() throws Exception {
    var topic = json.readTree(mvc.perform(post("/api/topics").contentType("application/json")
      .content("{\"title\":\"普通标题\",\"description\":\"测试\",\"audience\":\"测试\",\"platform\":\"其他\",\"example\":true}"))
      .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    mvc.perform(post("/api/topics/" + topic.get("id").asText() + "/promote"))
      .andExpect(status().isOk()).andExpect(jsonPath("$.example").value(true));
    assertFalse(createTopic().get("example").asBoolean());
  }

  JsonNode createTopic() throws Exception {
    return json.readTree(
        mvc.perform(
                post("/api/topics")
                    .contentType("application/json")
                    .content(
                        """
                        {"title":"手冲咖啡入门","description":"60秒展示基本步骤","audience":"咖啡爱好者","platform":"视频号","owner":"成员A"}
                        """))
            .andExpect(status().isCreated())
            .andReturn()
            .getResponse()
            .getContentAsString());
  }

  String project() throws Exception {
    String id = createTopic().get("id").asText();
    return json.readTree(
            mvc.perform(post("/api/topics/" + id + "/promote"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString())
        .get("id")
        .asText();
  }

  String task(String project) throws Exception {
    return json.readTree(
            mvc.perform(
                    post("/api/projects/" + project + "/tasks")
                        .contentType("application/json")
                        .content(
                            """
                            {"title":"拍摄素材","assigneeId":"%s","dueDate":"2026-11-10"}
                            """
                                .formatted(assignee)))
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getContentAsString())
        .get("id")
        .asText();
  }

  void stage(String id, String expected) throws Exception {
    mvc.perform(get("/api/projects/" + id))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.stage").value(expected));
  }

  void change(String p, String t, String state) throws Exception {
    mvc.perform(
            patch("/api/projects/" + p + "/tasks/" + t + "/status")
                .contentType("application/json")
                .content("{\"status\":\"" + state + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value(state));
  }

  @Test
  void fullLifecycleAndReopening() throws Exception {
    String p = project();
    stage(p, "PLANNING");
    String t = task(p);
    change(p, t, "IN_PROGRESS");
    stage(p, "IN_PRODUCTION");
    change(p, t, "DONE");
    stage(p, "READY_FOR_REVIEW");
    change(p, t, "IN_PROGRESS");
    stage(p, "IN_PRODUCTION");
  }

  @Test
  void everyTaskMustFinishBeforeProjectIsReady() throws Exception {
    String p = project(), first = task(p), second = task(p);
    change(p, first, "IN_PROGRESS");
    change(p, first, "DONE");
    stage(p, "IN_PRODUCTION");
    change(p, second, "IN_PROGRESS");
    change(p, second, "DONE");
    stage(p, "READY_FOR_REVIEW");
    task(p);
    stage(p, "IN_PRODUCTION");
  }

  @Test
  void cannotSkipTaskStart() throws Exception {
    String p = project(), t = task(p);
    mvc.perform(
            patch("/api/projects/" + p + "/tasks/" + t + "/status")
                .contentType("application/json")
                .content("{\"status\":\"DONE\"}"))
        .andExpect(status().isConflict());
    stage(p, "PLANNING");
  }

  @Test
  void cannotChangeTaskThroughAnotherProject() throws Exception {
    String p = project(), t = task(p), another = project();
    mvc.perform(
            patch("/api/projects/" + another + "/tasks/" + t + "/status")
                .contentType("application/json")
                .content("{\"status\":\"IN_PROGRESS\"}"))
        .andExpect(status().isNotFound());
    mvc.perform(get("/api/projects/" + p + "/tasks"))
        .andExpect(jsonPath("$[0].status").value("TODO"));
  }

  @Test
  void invalidInputAndMissingRecordsAreRejected() throws Exception {
    mvc.perform(post("/api/topics").contentType("application/json").content("{\"title\":\"   \"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.message").exists());
    mvc.perform(post("/api/topics/missing/promote")).andExpect(status().isNotFound());
    mvc.perform(get("/api/projects/missing/tasks")).andExpect(status().isNotFound());
    String p = project(), t = task(p);
    mvc.perform(
            post("/api/projects/" + p + "/tasks")
                .contentType("application/json")
                .content("{\"title\":\"test\",\"assignee\":\"A\",\"dueDate\":\"not-a-date\"}"))
        .andExpect(status().isBadRequest());
    mvc.perform(
            patch("/api/projects/" + p + "/tasks/" + t + "/status")
                .contentType("application/json")
                .content("{\"status\":\"UNKNOWN\"}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void concurrentPromotionCreatesOnlyOneProject() throws Exception {
    String topic = createTopic().get("id").asText();
    ExecutorService executor = Executors.newFixedThreadPool(4);
    try {
      List<Callable<String>> calls = new ArrayList<>();
      for (int i = 0; i < 8; i++)
        calls.add(
            () ->
                json.readTree(
                        mvc.perform(post("/api/topics/" + topic + "/promote"))
                            .andExpect(status().isOk())
                            .andReturn()
                            .getResponse()
                            .getContentAsString())
                    .get("id")
                    .asText());
      Set<String> ids = new HashSet<>();
      for (Future<String> result : executor.invokeAll(calls)) ids.add(result.get());
      assertEquals(1, ids.size());
    } finally {
      executor.shutdownNow();
    }
  }
}
