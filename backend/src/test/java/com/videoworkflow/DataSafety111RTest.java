package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpSession;

/**
 * 11.1-R 数据安全：个人空间归档只读、409 不覆盖、失败回滚、被移除成员提交、
 * 项目负责人被移除后自动转交空间所有者、空间所有者不可离开、跨空间 ID 拒绝。
 * 全部在临时 H2 隔离实例运行，不碰正式库。
 */
class DataSafety111RTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String STATE = "/api/frame/workspace";
  private static final String HEADER = "X-Workspace";
  private String ownerId, personal, team;

  private String register(String username, String name) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", name, "email", username + "@example.org", "password", "isolated-111r-test"), 201);
    sessions.put(username, app.session);
    return account.get("id").asText();
  }

  private void as(String username) { app.session = sessions.get(username); }

  private ObjectNode state(String space) throws Exception {
    return (ObjectNode) app.call(get(STATE).header(HEADER, space), null, 200);
  }

  private void putState(String space, ObjectNode data, int expected) throws Exception {
    app.call(put(STATE).header(HEADER, space), data, expected);
  }

  private ObjectNode seedDoc(ObjectNode data, String projectId, String docId, String body) {
    data.withArray("projects").addObject().put("id", projectId).put("name", "项目" + projectId)
        .put("parent", "").put("archived", false).putArray("participantIds");
    var doc = data.withArray("docs").addObject().put("id", docId).put("type", "脚本")
        .put("parent", projectId).put("name", "脚本" + docId).put("status", "草稿")
        .put("body", body).put("version", 1);
    doc.putArray("shots");
    return data;
  }

  @Test
  void personalArchivedReadOnlyConflictAndRollback(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      ownerId = register("owner111r", "Owner");
      var spaces = app.call(get(SPACES), null, 200);
      for (var s : spaces) if ("PERSONAL".equals(s.path("type").asText())) personal = s.path("id").asText();
      assertNotNull(personal);
      putState(personal, seedDoc(state(personal), "pp1", "pd1", "原文"), 200);

      // 归档（仅开关）允许
      var data = state(personal);
      ((ObjectNode) data.at("/projects/0")).put("archived", true);
      putState(personal, data, 200);
      long revAfterArchive = state(personal).path("revision").asLong();

      // T17 归档后直连 API 改正文 -> 403 且内容不变（11.1-R 前个人空间可绕过）
      data = state(personal);
      ((ObjectNode) data.at("/docs/0")).put("body", "归档后偷改");
      putState(personal, data, 403);
      assertEquals("原文", state(personal).at("/docs/0/body").asText());
      assertEquals(revAfterArchive, state(personal).path("revision").asLong());

      // 归档项目下新建文档 -> 403；删除归档文档 -> 403
      data = state(personal);
      data.withArray("docs").addObject().put("id", "pd2").put("type", "脚本")
          .put("parent", "pp1").put("name", "新稿").put("status", "草稿").put("body", "x")
          .put("version", 1).putArray("shots");
      putState(personal, data, 403);
      data = state(personal);
      data.withArray("docs").removeAll();
      putState(personal, data, 403);

      // 恢复归档后可编辑
      data = state(personal);
      ((ObjectNode) data.at("/projects/0")).put("archived", false);
      putState(personal, data, 200);
      data = state(personal);
      ((ObjectNode) data.at("/docs/0")).put("body", "恢复后正文");
      putState(personal, data, 200);

      // T09 旧 revision 提交 -> 409，服务器内容不被覆盖
      var stale = state(personal);
      long staleRev = stale.path("revision").asLong();
      var fresh = state(personal);
      ((ObjectNode) fresh.at("/docs/0")).put("body", "较新正文");
      putState(personal, fresh, 200);
      ((ObjectNode) stale.at("/docs/0")).put("body", "过期覆盖");
      stale.put("revision", staleRev);
      putState(personal, stale, 409);
      assertEquals("较新正文", state(personal).at("/docs/0/body").asText());

      // 失败回滚：重复文档 ID -> 400，revision 与内容不变
      long revBefore = state(personal).path("revision").asLong();
      data = state(personal);
      var dup = ((ObjectNode) data.at("/docs/0")).deepCopy();
      data.withArray("docs").add(dup);
      putState(personal, data, 400);
      assertEquals(revBefore, state(personal).path("revision").asLong());
      assertEquals("较新正文", state(personal).at("/docs/0/body").asText());
      assertEquals(1, state(personal).withArray("docs").size());

      // 跨空间 workspaceId 不匹配 -> 403
      data = state(personal);
      data.put("workspaceId", "not-this-space");
      putState(personal, data, 403);
    }
  }

  @Test
  void removedMemberAndLeaderHandover(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      ownerId = register("boss111r", "Boss");
      team = app.call(post(SPACES), Map.of("name", "返修团队"), 200).get("id").asText();
      var ticket = app.call(post(SPACES + "/" + team + "/invitations"), Map.of(
          "email", "lead111r@example.org",
          "assignment", Map.of("job", "导演", "role", "MEMBER")), 200);
      String leadId = register("lead111r", "Lead");
      app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
          Map.of("token", ticket.get("token").asText()), 200);

      as("boss111r");
      putState(team, seedDoc(state(team), "tp1", "td1", "团队原文"), 200);
      // 把项目负责人设为 lead（管理员指派）
      var data = state(team);
      var project = (ObjectNode) data.at("/projects/0");
      project.put("leaderId", leadId);
      project.withArray("participantIds").add(leadId);
      putState(team, data, 200);
      assertEquals(leadId, state(team).at("/projects/0/leaderId").asText());

      // 移除负责人：leaderId 自动转交空间所有者，参与者清理
      app.call(delete(SPACES + "/" + team + "/members/" + leadId), null, 200);
      data = state(team);
      assertEquals(ownerId, data.at("/projects/0/leaderId").asText(),
          "负责人离开后项目不得无主");
      for (var p : data.at("/projects/0/participantIds"))
        assertNotEquals(leadId, p.asText());

      // T16 被移除成员再提交 -> 403，内容不变
      as("lead111r");
      var forged = (ObjectNode) data.deepCopy();
      ((ObjectNode) forged.at("/docs/0")).put("body", "被移除后偷改");
      putState(team, forged, 403);
      as("boss111r");
      assertEquals("团队原文", state(team).at("/docs/0/body").asText());

      // T19 空间所有者不可离开/被移除（防空间无主）
      app.call(delete(SPACES + "/" + team + "/members/" + ownerId), null, 403);
    }
  }
}
