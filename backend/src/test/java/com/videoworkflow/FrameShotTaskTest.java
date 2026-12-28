package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpSession;

/** 团队分工工作流：分派待开始→编辑制作中→提交待审阅锚版本→打回→再提交→通过→打回重做；权限三档+通知。 */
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

      // 所有者分派给成员 → 待开始，成员收到被分派通知。
      var assigned = putTask(team, cell(List.of(member), "unassigned"), 200);
      assertEquals("todo", assigned.path("status").asText());
      assertEquals(member, assigned.path("assignees").get(0).asText());
      as("taskmember");
      var memberInbox = app.call(get("/api/frame/inbox").header(HEADER, team), null, 200);
      assertTrue(memberInbox.path("inbox").toString().contains("被分派"));

      // 成员不能改分派、不能跳步提交、不能批准；编辑自动制作中。
      putTask(team, cell(List.of(owner), "todo"), 403);
      var jump = new LinkedHashMap<>(cell(List.of(member), "review"));
      jump.put("action", "submit");
      putTask(team, jump, 400);
      var edit = new LinkedHashMap<>(cell(List.of(member), "doing"));
      edit.put("action", "edit");
      assertEquals("doing", putTask(team, edit, 200).path("status").asText());
      putTask(team, cell(List.of(member), "done"), 403);

      // 提交待审阅锚当前里程碑版本，不自动建版；所有者收到待审阅通知。
      var submitted = new LinkedHashMap<>(cell(List.of(member), "review"));
      submitted.put("action", "submit");
      submitted.put("version", "v2");
      submitted.put("comment", "画面好了");
      var review = putTask(team, submitted, 200);
      assertEquals("review", review.path("status").asText());
      assertTrue(review.path("history").toString().contains("\"version\":\"v2\""));
      as("taskowner");
      var ownerInbox = app.call(get("/api/frame/inbox").header(HEADER, team), null, 200);
      assertTrue(ownerInbox.path("inbox").toString().contains("待审阅"));

      // 管理员能打回（必填意见锚 v2），不能通过。
      as("taskadmin");
      var approve = new LinkedHashMap<>(cell(List.of(member), "done"));
      approve.put("action", "approve");
      putTask(team, approve, 403);
      var noOpinion = new LinkedHashMap<>(cell(List.of(member), "retake"));
      noOpinion.put("action", "retake");
      putTask(team, noOpinion, 400);
      var retake = new LinkedHashMap<>(cell(List.of(member), "retake"));
      retake.put("action", "retake");
      retake.put("comment", "构图再推近一点");
      var retaken = putTask(team, retake, 200);
      assertEquals("retake", retaken.path("status").asText());
      assertTrue(retaken.path("history").toString().contains("构图再推近一点"));
      as("taskmember");
      assertTrue(app.call(get("/api/frame/inbox").header(HEADER, team), null, 200)
          .path("inbox").toString().contains("被打回"));

      // 修改自动制作中 → 再提交 → 所有者通过 → 已完成打回重做留记录。
      assertEquals("doing", putTask(team, edit, 200).path("status").asText());
      assertEquals("review", putTask(team, submitted, 200).path("status").asText());
      as("taskowner");
      assertEquals("done", putTask(team, approve, 200).path("status").asText());
      var reopen = new LinkedHashMap<>(cell(List.of(member), "retake"));
      reopen.put("action", "reopen");
      reopen.put("comment", "客户改方向，重做");
      var reopened = putTask(team, reopen, 200);
      assertEquals("retake", reopened.path("status").asText());
      assertTrue(reopened.path("history").toString().contains("reopen"));
      var list = app.call(get(TASKS).header(HEADER, team), null, 200);
      assertEquals("OWNER", list.path("role").asText());
      assertEquals(1, list.path("tasks").size());

      // 批量分派成员被拒，管理员可，分派后待开始。
      as("taskmember");
      app.call(put(TASKS + "/batch").header(HEADER, team), Map.of(
          "cells", List.of(Map.of("docId", "doc1", "shotId", "shot2", "taskType", "voice")),
          "assignees", List.of(member)), 403);
      as("taskadmin");
      var batch = app.call(put(TASKS + "/batch").header(HEADER, team), Map.of(
          "cells", List.of(Map.of("docId", "doc1", "shotId", "shot2", "taskType", "voice")),
          "assignees", List.of(member), "due", "2027-01-05"), 200);
      assertEquals("todo", batch.path("tasks").get(0).path("status").asText());
      assertEquals("2027-01-05", batch.path("tasks").get(0).path("due").asText());

      // 非成员无权访问。
      register("taskoutsider");
      app.call(get(TASKS).header(HEADER, team), null, 403);
    }
  }
}
