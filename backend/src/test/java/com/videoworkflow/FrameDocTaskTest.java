package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpSession;

/** 小团队文档级分工：分派→待开始→制作中→待审阅→打回→再提交→通过；权限三档+通知+整空间保存防绕过。 */
class FrameDocTaskTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String TASKS = "/api/frame/doc-tasks";
  private static final String HEADER = "X-Workspace";

  private String register(String username) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", username, "email", username + "@example.org",
        "password", "isolated-doc-task-test"), 201);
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

  private Map<String,Object> task(String owner, String reviewer, String due, String action) {
    Map<String,Object> body = new LinkedHashMap<>();
    body.put("docId", "doc1");
    body.put("owner", owner);
    body.put("reviewer", reviewer);
    body.put("due", due);
    if (action != null) body.put("action", action);
    body.put("title", "项目一 · 分镜一");
    return body;
  }

  @Test
  void documentWorkflowThreeTiers(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      String owner = register("docowner");
      String team = app.call(post(SPACES), Map.of("name", "小团队"), 200).get("id").asText();
      inviteAccept(team, "docadmin@example.org", "ADMIN", "docadmin");
      as("docowner");
      inviteAccept(team, "docmember@example.org", "MEMBER", "docmember");
      String admin = null, member = null;
      as("docowner");
      for (var person : app.call(get(SPACES + "/" + team + "/members"), null, 200)) {
        if ("docadmin".equals(person.path("displayName").asText())) admin = person.path("id").asText();
        if ("docmember".equals(person.path("displayName").asText())) member = person.path("id").asText();
      }
      assertNotNull(admin);
      assertNotNull(member);

      // 所有者建项目+文档（整空间保存真实路径）。
      var state = (ObjectNode) app.call(get("/api/frame/workspace").header(HEADER, team), null, 200);
      state.set("projects", app.json.readTree(
          "[{\"id\":\"proj1\",\"parent\":\"\",\"name\":\"项目一\",\"leaderId\":\"" + owner
          + "\",\"participantIds\":[\"" + owner + "\",\"" + admin + "\",\"" + member
          + "\"],\"approverIds\":[]}]"));
      state.set("docs", app.json.readTree(
          "[{\"id\":\"doc1\",\"parent\":\"proj1\",\"name\":\"分镜一\",\"type\":\"分镜\","
          + "\"status\":\"草稿\",\"version\":1,\"comments\":[],"
          + "\"shots\":[{\"id\":\"shot1\",\"sec\":3,\"images\":[],\"comments\":[]}]}]"));
      app.call(put("/api/frame/workspace").header(HEADER, team), state, 200);

      // 成员不能分派；所有者分派负责人+审阅人+截止，成员收到被分派通知。
      as("docmember");
      putTask(team, task(member, admin, "2027-01-10", null), 403);
      as("docowner");
      var assigned = putTask(team, task(member, admin, "2027-01-10", null), 200);
      assertEquals("草稿", assigned.path("status").asText());
      assertEquals(member, assigned.path("assignment").path("owner").asText());
      assertEquals(admin, assigned.path("assignment").path("reviewer").asText());
      assertEquals("2027-01-10", assigned.path("assignment").path("due").asText());
      as("docmember");
      assertTrue(app.call(get("/api/frame/inbox").header(HEADER, team), null, 200)
          .path("inbox").toString().contains("被分派"));

      // 成员跳步提交被拒；开始制作→提交审阅，审阅人收到待审阅通知。
      putTask(team, task(member, admin, "2027-01-10", "submit"), 400);
      assertEquals("制作中",
          putTask(team, task(member, admin, "2027-01-10", "edit"), 200).path("status").asText());
      assertEquals("审阅中",
          putTask(team, task(member, admin, "2027-01-10", "submit"), 200).path("status").asText());
      as("docadmin");
      assertTrue(app.call(get("/api/frame/inbox").header(HEADER, team), null, 200)
          .path("inbox").toString().contains("待审阅"));

      // 管理员不能通过；打回必填意见，意见记入文档评论并通知负责人。
      putTask(team, task(member, admin, "2027-01-10", "approve"), 403);
      putTask(team, task(member, admin, "2027-01-10", "retake"), 400);
      var retake = task(member, admin, "2027-01-10", "retake");
      retake.put("comment", "第二镜构图再推近");
      assertEquals("要求修改", putTask(team, retake, 200).path("status").asText());
      as("docmember");
      assertTrue(app.call(get("/api/frame/inbox").header(HEADER, team), null, 200)
          .path("inbox").toString().contains("被打回"));
      var afterRetake = app.call(get("/api/frame/workspace").header(HEADER, team), null, 200);
      assertTrue(afterRetake.path("docs").get(0).path("comments").toString()
          .contains("第二镜构图再推近"));

      // 修改→再提交→只有所有者通过。
      assertEquals("制作中",
          putTask(team, task(member, admin, "2027-01-10", "edit"), 200).path("status").asText());
      assertEquals("审阅中",
          putTask(team, task(member, admin, "2027-01-10", "submit"), 200).path("status").asText());
      as("docowner");
      assertEquals("已完成",
          putTask(team, task(member, admin, "2027-01-10", "approve"), 200).path("status").asText());
      as("docmember");
      assertTrue(app.call(get("/api/frame/inbox").header(HEADER, team), null, 200)
          .path("inbox").toString().contains("已通过"));

      // 管理员可改截止；整空间保存绕过：管理员把已完成改要求修改可以，改回已完成被拒。
      as("docadmin");
      assertEquals("2027-01-12",
          putTask(team, task(member, admin, "2027-01-12", null), 200)
              .path("assignment").path("due").asText());
      var bulk = (ObjectNode) app.call(get("/api/frame/workspace").header(HEADER, team), null, 200);
      ((ObjectNode) bulk.path("docs").get(0)).put("status", "要求修改");
      app.call(put("/api/frame/workspace").header(HEADER, team), bulk, 200);
      bulk = (ObjectNode) app.call(get("/api/frame/workspace").header(HEADER, team), null, 200);
      ((ObjectNode) bulk.path("docs").get(0)).put("status", "已完成");
      app.call(put("/api/frame/workspace").header(HEADER, team), bulk, 403);

      // 角色分离：负责人不能通过/打回自己；负责人与审阅人同一人分派被拒。
      as("docowner");
      putTask(team, task(owner, owner, "2027-01-12", null), 400);
      as("docmember");
      putTask(team, task(member, admin, "2027-01-12", "approve"), 403);
      var selfRetake = task(member, admin, "2027-01-12", "retake");
      selfRetake.put("comment", "自己打回自己");
      putTask(team, selfRetake, 403);

      // 非成员无权访问。
      register("docoutsider");
      putTask(team, task(member, admin, "", null), 403);
    }
  }
}
