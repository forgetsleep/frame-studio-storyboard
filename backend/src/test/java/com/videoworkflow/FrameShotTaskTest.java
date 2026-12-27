package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpSession;

/** 镜头×工种分工权限三档：所有者分派+批准，管理员分派不批准，成员推进自己不分派。 */
class FrameShotTaskTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String TASKS = "/api/frame/shot-tasks";
  private static final String HEADER = "X-Workspace";

  private String register(String username) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", username, "email", username + "@example.org",
        "password", "isolated-task-test"), 201);
    sessions.put(username, app.session);
    return account.get("id").asText();
  }

  private void as(String username) {
    app.session = sessions.get(username);
  }

  private void inviteAccept(String team, String email, String role, String username)
      throws Exception {
    var ticket = app.call(post(SPACES + "/" + team + "/invitations"),
        Map.of("email", email, "assignment", Map.of("job", "分镜师", "role", role)), 200);
    register(username);
    app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
        Map.of("token", ticket.get("token").asText()), 200);
  }

  private JsonNode putTask(String team, Map<String,Object> body, int expected) throws Exception {
    return app.call(put(TASKS).header(HEADER, team), body, expected);
  }

  private Map<String,Object> cell(List<String> assignees, String status) {
    Map<String,Object> body = new LinkedHashMap<>();
    body.put("docId", "doc1");
    body.put("shotId", "shot1");
    body.put("taskType", "board");
    body.put("assignees", assignees);
    body.put("status", status);
    body.put("due", "");
    return body;
  }

  @Test
  void threeTierPermissions(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      String owner = register("taskowner");
      String team = app.call(post(SPACES), Map.of("name", "分工团队"), 200).get("id").asText();
      inviteAccept(team, "taskadmin@example.org", "ADMIN", "taskadmin");
      as("taskowner");
      inviteAccept(team, "taskmember@example.org", "MEMBER", "taskmember");
      String member = null;
      as("taskowner");
      for (var person : app.call(get(SPACES + "/" + team + "/members"), null, 200))
        if ("taskmember".equals(person.path("displayName").asText()))
          member = person.path("id").asText();
      assertNotNull(member);

      // 所有者分派给成员，自动制作中。
      var assigned = putTask(team, cell(List.of(member), "unassigned"), 200);
      assertEquals("doing", assigned.path("status").asText());
      assertEquals(member, assigned.path("assignees").get(0).asText());

      // 成员不能改分派、不能批准；能提交待批准并评论。
      as("taskmember");
      putTask(team, cell(List.of(owner), "doing"), 403);
      putTask(team, cell(List.of(member), "done"), 403);
      var submitted = new LinkedHashMap<>(cell(List.of(member), "review"));
      submitted.put("comment", "画面好了");
      var review = putTask(team, submitted, 200);
      assertEquals("review", review.path("status").asText());
      assertEquals(1, review.path("comments").size());

      // 管理员能分派与退回（必填意见），不能批准。
      as("taskadmin");
      putTask(team, cell(List.of(member), "done"), 403);
      putTask(team, cell(List.of(member), "retake"), 400);
      var retake = new LinkedHashMap<>(cell(List.of(member), "retake"));
      retake.put("comment", "构图再推近一点");
      assertEquals("retake", putTask(team, retake, 200).path("status").asText());

      // 所有者批准；列表角色与任务可见。
      as("taskowner");
      assertEquals("done", putTask(team, cell(List.of(member), "done"), 200).path("status").asText());
      var list = app.call(get(TASKS).header(HEADER, team), null, 200);
      assertEquals("OWNER", list.path("role").asText());
      assertEquals(1, list.path("tasks").size());
      assertEquals(2, list.path("tasks").get(0).path("comments").size());

      // 批量分派成员被拒，管理员可。
      as("taskmember");
      app.call(put(TASKS + "/batch").header(HEADER, team), Map.of(
          "cells", List.of(Map.of("docId", "doc1", "shotId", "shot2", "taskType", "voice")),
          "assignees", List.of(member)), 403);
      as("taskadmin");
      var batch = app.call(put(TASKS + "/batch").header(HEADER, team), Map.of(
          "cells", List.of(Map.of("docId", "doc1", "shotId", "shot2", "taskType", "voice")),
          "assignees", List.of(member)), 200);
      assertEquals("doing", batch.path("tasks").get(0).path("status").asText());

      // 非成员无权访问。
      register("taskoutsider");
      app.call(get(TASKS).header(HEADER, team), null, 403);
    }
  }
}
