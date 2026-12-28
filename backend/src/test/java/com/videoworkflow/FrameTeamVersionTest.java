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

/**
 * 团队版 Figma 式版本历史：成员手动建里程碑、检查点去重与 15 分钟节流、
 * 批准只有所有者、恢复所有者+管理员且不涨里程碑数、退回必填意见、
 * 删里程碑信息转检查点、非团队空间 403。
 */
class FrameTeamVersionTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String STATE = "/api/frame/workspace";
  private static final String DOC = "/api/frame/documents/doc1";
  private static final String HEADER = "X-Workspace";

  private String register(String username) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", username, "email", username + "@example.org",
        "password", "isolated-version-test"), 201);
    sessions.put(username, app.session);
    return account.get("id").asText();
  }

  private void as(String username) {
    app.session = sessions.get(username);
  }

  private String inviteAccept(String team, String email, String role, String username)
      throws Exception {
    var ticket = app.call(post(SPACES + "/" + team + "/invitations"),
        Map.of("email", email, "assignment", Map.of("job", "分镜师", "role", role)), 200);
    String id = register(username);
    app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
        Map.of("token", ticket.get("token").asText()), 200);
    return id;
  }

  private JsonNode postTeam(String team, String path, Object body, int expected)
      throws Exception {
    return app.call(post(path).header(HEADER, team), body, expected);
  }

  private JsonNode timeline(String team) throws Exception {
    return app.call(get(DOC + "/timeline").header(HEADER, team), null, 200);
  }

  private long countKind(JsonNode timeline, String kind) {
    long count = 0;
    for (var node : timeline.path("nodes"))
      if (kind.equals(node.path("kind").asText())) count++;
    return count;
  }

  private String docField(String team, String field) throws Exception {
    return app.call(get(STATE).header(HEADER, team), null, 200)
        .at("/docs/0/" + field).asText();
  }

  private void editSec(String team, int sec) throws Exception {
    var data = (ObjectNode) app.call(get(STATE).header(HEADER, team), null, 200);
    ((ObjectNode) data.at("/docs/0/shots/0")).put("sec", sec);
    app.call(put(STATE).header(HEADER, team), data, 200);
  }

  @Test
  void teamVersionTimeline(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      String owner = register("verowner");
      String team = app.call(post(SPACES), Map.of("name", "版本团队"), 200).get("id").asText();
      inviteAccept(team, "veradmin@example.org", "ADMIN", "veradmin");
      as("verowner");
      String member = inviteAccept(team, "vermember@example.org", "MEMBER", "vermember");

      // 所有者建项目（成员为参与者）与分镜文档。
      as("verowner");
      var data = (ObjectNode) app.call(get(STATE).header(HEADER, team), null, 200);
      var project = data.withArray("projects").addObject()
          .put("id", "proj1").put("name", "短片");
      project.withArray("participantIds").add(owner).add(member);
      data.withArray("docs").addObject().put("id", "doc1").put("type", "分镜")
          .put("parent", "proj1").put("name", "分镜").put("status", "草稿").put("version", 1)
          .putArray("shots").addObject().put("id", "one").put("sec", 2);
      app.call(put(STATE).header(HEADER, team), data, 200);

      // 非团队空间（个人空间）版本历史不可用。
      app.call(get(DOC + "/timeline"), null, 403);

      // 成员手动建里程碑：分配 v1，当前 doc 版本名同步。
      as("vermember");
      var created = postTeam(team, DOC + "/milestones",
          Map.of("title", "初版", "description", "第一版分镜"), 200);
      assertEquals("milestone", created.at("/node/kind").asText());
      assertEquals(1, created.at("/node/versionNo").asInt());
      assertEquals("1", created.at("/node/ref").asText());
      assertEquals("制作中", created.at("/node/status").asText());
      assertFalse(created.at("/node/locked").asBoolean());
      assertEquals("初版", created.at("/data/versionName").asText());
      assertEquals(1, created.at("/data/version").asInt());

      // 内容与最新节点相同：检查点去重。
      var dedup = postTeam(team, DOC + "/checkpoints", Map.of("summary", "自动保存"), 200);
      assertFalse(dedup.path("created").asBoolean());

      // 改动后建检查点；同内容再建仍去重。
      editSec(team, 3);
      var checkpoint = postTeam(team, DOC + "/checkpoints",
          Map.of("summary", "修改了镜头时长"), 200);
      assertTrue(checkpoint.path("created").asBoolean());
      assertEquals("checkpoint", checkpoint.at("/node/kind").asText());
      assertTrue(checkpoint.at("/node/versionNo").isNull());
      assertEquals("", checkpoint.at("/node/status").asText());
      assertFalse(postTeam(team, DOC + "/checkpoints",
          Map.of("summary", "自动保存"), 200).path("created").asBoolean());

      // 15 分钟内非 force 节流，force 可建。
      editSec(team, 4);
      assertFalse(postTeam(team, DOC + "/checkpoints",
          Map.of("summary", "又改了"), 200).path("created").asBoolean());
      assertTrue(postTeam(team, DOC + "/checkpoints",
          Map.of("summary", "又改了", "force", true), 200).path("created").asBoolean());

      // 时间线：角色、合并节点、at 倒序。
      var line = timeline(team);
      assertEquals("MEMBER", line.path("role").asText());
      assertEquals(1, countKind(line, "milestone"));
      assertEquals(2, countKind(line, "checkpoint"));
      long previous = Long.MAX_VALUE;
      for (var node : line.path("nodes")) {
        assertTrue(node.path("at").asLong() <= previous);
        previous = node.path("at").asLong();
      }

      // 批准只有所有者：成员与管理员都 403。
      postTeam(team, DOC + "/milestones/1/approve", null, 403);
      as("veradmin");
      postTeam(team, DOC + "/milestones/1/approve", null, 403);
      as("verowner");
      var approved = postTeam(team, DOC + "/milestones/1/approve", null, 200);
      assertEquals("已批准", approved.path("status").asText());
      assertTrue(approved.path("locked").asBoolean());
      assertFalse(approved.path("approvedByName").asText().isBlank());
      assertTrue(approved.path("approvedAt").asLong() > 0);
      assertEquals("已完成", docField(team, "status"));

      // 退回必填意见（管理员可退回），doc 状态同步要求修改。
      as("veradmin");
      postTeam(team, DOC + "/milestones/1/return", Map.of(), 400);
      var returned = postTeam(team, DOC + "/milestones/1/return",
          Map.of("opinion", "构图再推近一点"), 200);
      assertEquals("已退回", returned.path("status").asText());
      assertFalse(returned.path("locked").asBoolean());
      assertTrue(returned.path("description").asText().contains("构图再推近一点"));
      assertFalse(returned.path("returnedByName").asText().isBlank());
      assertTrue(returned.path("returnedAt").asLong() > 0);
      assertEquals("构图再推近一点", returned.path("returnOpinion").asText());
      assertEquals("", returned.path("approvedByName").asText());
      assertEquals("要求修改", docField(team, "status"));
      // 退回通知建版人（意见变待办，走 frame_notifications 通道）。
      as("vermember");
      var memberInbox = app.call(get("/api/frame/inbox"), null, 200).toString();
      assertTrue(memberInbox.contains("被打回") || memberInbox.contains("构图再推近一点"),
          "退回后建版人收件箱应有通知：" + memberInbox);

      // 成员提交审阅不建新版，doc 状态同步审阅中。
      as("vermember");
      var submitted = postTeam(team, DOC + "/milestones/1/submit", null, 200);
      assertEquals("待审阅", submitted.path("status").asText());
      assertEquals("审阅中", docField(team, "status"));
      assertEquals(1, countKind(timeline(team), "milestone"));
      // 提交审阅通知所有者。
      as("verowner");
      var ownerInbox = app.call(get("/api/frame/inbox"), null, 200).toString();
      assertTrue(ownerInbox.contains("待审阅"), "提交后所有者收件箱应有待审阅通知：" + ownerInbox);

      // 改里程碑信息：成员 403，管理员可。
      app.call(patch(DOC + "/milestones/1").header(HEADER, team),
          Map.of("title", "改名", "description", ""), 403);
      as("veradmin");
      var patched = app.call(patch(DOC + "/milestones/1").header(HEADER, team),
          Map.of("title", "初版定稿", "description", "已确认"), 200);
      assertEquals("初版定稿", patched.path("title").asText());

      // 恢复：成员 403；管理员恢复不涨里程碑数，并先存恢复前检查点。
      as("vermember");
      postTeam(team, DOC + "/restore-node",
          Map.of("kind", "milestone", "ref", "1"), 403);
      as("veradmin");
      editSec(team, 5);
      var restored = postTeam(team, DOC + "/restore-node",
          Map.of("kind", "milestone", "ref", "1"), 200);
      assertEquals(1, restored.at("/data/version").asInt());
      assertEquals(1, restored.at("/data/basedOn").asInt());
      assertEquals("草稿", restored.at("/data/status").asText());
      assertEquals(2, restored.at("/data/shots/0/sec").asInt());
      line = timeline(team);
      assertEquals(1, countKind(line, "milestone"));
      assertEquals(3, countKind(line, "checkpoint"));
      boolean preSave = false;
      for (var node : line.path("nodes"))
        preSave |= "恢复前自动保存".equals(node.path("summary").asText());
      assertTrue(preSave);

      // 删里程碑信息转检查点，内容保留；原作者（成员）可提升回里程碑。
      as("verowner");
      var converted = app.call(delete(DOC + "/milestones/1/info").header(HEADER, team),
          null, 200);
      assertEquals("checkpoint", converted.path("kind").asText());
      assertEquals("初版定稿", converted.path("summary").asText());
      assertEquals(2, converted.at("/data/shots/0/sec").asInt());
      line = timeline(team);
      assertEquals(0, countKind(line, "milestone"));
      assertEquals(4, countKind(line, "checkpoint"));

      as("vermember");
      var promoted = postTeam(team,
          DOC + "/checkpoints/" + converted.path("ref").asText() + "/promote",
          Map.of("title", "初版定稿", "description", "提升回来"), 200);
      assertEquals("milestone", promoted.path("kind").asText());
      assertEquals(2, promoted.path("versionNo").asInt());
      line = timeline(team);
      assertEquals(1, countKind(line, "milestone"));
      assertEquals(3, countKind(line, "checkpoint"));

      // 复制节点成同项目新文档：新 id、副本名、version 1、镜头换新 id。
      var copied = postTeam(team, DOC + "/copy-node",
          Map.of("kind", "milestone", "ref", "2"), 200);
      assertNotEquals("doc1", copied.at("/data/id").asText());
      assertEquals("分镜 副本", copied.at("/data/name").asText());
      assertEquals("proj1", copied.at("/data/parent").asText());
      assertEquals(1, copied.at("/data/version").asInt());
      assertNotEquals("one", copied.at("/data/shots/0/id").asText());
      assertEquals(2, app.call(get(STATE).header(HEADER, team), null, 200)
          .path("docs").size());

      // 非成员无权访问团队时间线。
      register("veroutsider");
      app.call(get(DOC + "/timeline").header(HEADER, team), null, 403);
    }
  }
}
