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

/** 9E-1：归档只读、已完成文档保护、成员移除、只读成员、409 冲突契约。 */
class TeamPermissions9ETest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String STATE = "/api/frame/workspace";
  private static final String HEADER = "X-Workspace";
  private String team;

  private String register(String username, String name) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", name, "email", username + "@example.org", "password", "isolated-9e-test"), 201);
    sessions.put(username, app.session);
    return account.get("id").asText();
  }

  private void as(String username) {
    app.session = sessions.get(username);
  }

  private String create(String name) throws Exception {
    return app.call(post(SPACES), Map.of("name", name), 200).get("id").asText();
  }

  private JsonNode invite(String username, String job) throws Exception {
    return app.call(post(SPACES + "/" + team + "/invitations"), Map.of("email", username + "@example.org",
        "assignment", Map.of("job", job, "role", "MEMBER")), 200);
  }

  private void respond(JsonNode ticket, int status) throws Exception {
    app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
        Map.of("token", ticket.get("token").asText()), status);
  }

  private ObjectNode state(String space) throws Exception {
    return (ObjectNode) app.call(get(STATE).header(HEADER, space), null, 200);
  }

  private void putState(String space, ObjectNode data, int expected) throws Exception {
    app.call(put(STATE).header(HEADER, space), data, expected);
  }

  /** 负责人建项目 + 分镜文档；编辑 liran 为参与者，审阅 chen 为审批人。 */
  private String[] setup() throws Exception {
    String owner = register("julian", "Julian");
    team = create("9E 权限测试组");
    var cut = invite("liran", "剪辑师");
    var review = invite("chen", "编剧");
    var guest = invite("wang", "其他");
    String editor = register("liran", "李然");
    respond(cut, 200);
    String reviewer = register("chen", "陈悦");
    respond(review, 200);
    String readonlyMember = register("wang", "王明");
    respond(guest, 200);
    as("julian");
    var data = state(team);
    var id = UUID.randomUUID().toString();
    data.withArray("projects").addObject().put("id", id).put("name", "夏天");
    data.withArray("docs").addObject().put("id", "summer").put("type", "分镜")
        .put("parent", id).put("name", "分镜").putArray("shots").addObject().put("id", "one").put("sec", 2);
    putState(team, data, 200);
    data = state(team);
    var project = (ObjectNode) data.at("/projects/0");
    project.withArray("participantIds").add(editor);
    project.putArray("approverIds").add(reviewer);
    putState(team, data, 200);
    return new String[]{owner, editor, reviewer, readonlyMember, id};
  }

  private ObjectNode withDocTitle(String space, String title) throws Exception {
    var data = state(space);
    ((ObjectNode) data.at("/docs/0")).put("name", title);
    return data;
  }

  private ObjectNode withDocStatus(String space, String status) throws Exception {
    var data = state(space);
    ((ObjectNode) data.at("/docs/0")).put("status", status);
    return data;
  }

  private ObjectNode withDocShotSec(String space, double sec) throws Exception {
    var data = state(space);
    ((ObjectNode) data.at("/docs/0/shots/0")).put("sec", sec);
    return data;
  }

  @Test
  void shotStatusesRespectApproval(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      setup();
      as("liran");
      var data = state(team);
      ((ObjectNode)data.at("/docs/0/shots/0")).put("status","审阅中");
      putState(team,data,200);
      data = state(team);
      ((ObjectNode)data.at("/docs/0/shots/0")).put("status","已完成");
      putState(team,data,403);
      as("chen");
      data = state(team);
      ((ObjectNode)data.at("/docs/0/shots/0")).put("status","已完成");
      putState(team,data,200);
      as("wang");
      data = state(team);
      ((ObjectNode)data.at("/docs/0/shots/0")).put("status","草稿");
      putState(team,data,403);
      as("liran");
      data = state(team);
      ((ObjectNode)data.at("/docs/0/shots/0")).put("status","草稿");
      putState(team,data,403);
    }
  }

  @Test
  void archivedProjectIsReadOnly(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      var ids = setup();
      String editor = ids[1];
      // 归档：负责人操作成功
      var data = state(team);
      ((ObjectNode) data.at("/projects/0")).put("archived", true);
      putState(team, data, 200);
      // 归档后只读可读、不可写
      as("liran");
      assertFalse(app.call(get(STATE).header(HEADER, team), null, 200).path("projects").isEmpty());
      putState(team, withDocTitle(team, "归档后改名"), 403);
      as("julian");
      putState(team, withDocTitle(team, "负责人归档后改名"), 403);
      data = state(team);
      ((ObjectNode) data.at("/projects/0")).put("name", "归档后改项目名");
      putState(team, data, 403);
      data = state(team);
      ((ObjectNode) data.at("/docs/0/shots/0")).put("sec", 9);
      putState(team, data, 403);
      // 恢复归档后编辑恢复
      data = state(team);
      ((ObjectNode) data.at("/projects/0")).put("archived", false);
      putState(team, data, 200);
      as("liran");
      putState(team, withDocTitle(team, "恢复后改名"), 200);
      assertEquals("恢复后改名", state(team).at("/docs/0/name").asText());
      // 归档子项目随父项目只读：新建子项目再归档父项目
      as("julian");
      data = state(team);
      data.withArray("projects").addObject().put("id", "child").put("name", "子项目").put("parent", ids[4]);
      data.withArray("docs").addObject().put("id", "child-doc").put("type", "分镜")
          .put("parent", "child").put("name", "子分镜").putArray("shots")
          .addObject().put("id", "c1").put("sec", 2);
      putState(team, data, 200);
      data = state(team);
      ((ObjectNode) data.at("/projects/0")).put("archived", true);
      putState(team, data, 200);
      as("liran");
      data = state(team);
      ((ObjectNode) data.at("/docs/1")).put("name", "子文档归档后改名");
      putState(team, data, 403);
      // 已归档项目可整项删除：编辑无管理权限拒绝，负责人可删项目及全部文档
      data = state(team);
      data.putArray("projects");
      data.putArray("docs");
      putState(team, data, 403);
      as("julian");
      data = state(team);
      data.putArray("projects");
      data.putArray("docs");
      putState(team, data, 200);
      assertTrue(state(team).path("projects").isEmpty());
      assertTrue(state(team).path("docs").isEmpty());
    }
  }

  @Test
  void completedDocNeedsApproverToReopen(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      setup();
      as("liran");
      putState(team, withDocStatus(team, "审阅中"), 200);
      as("chen");
      putState(team, withDocStatus(team, "已完成"), 200);
      // 已完成：编辑改正文、编辑转回制作中均拒绝；负责人直接改正文也拒绝
      as("liran");
      putState(team, withDocShotSec(team, 12), 403);
      putState(team, withDocStatus(team, "制作中"), 403);
      as("julian");
      putState(team, withDocShotSec(team, 12), 403);
      // 负责人转回制作中后编辑恢复
      putState(team, withDocStatus(team, "制作中"), 200);
      as("liran");
      putState(team, withDocShotSec(team, 12), 200);
      assertEquals(12, state(team).at("/docs/0/shots/0/sec").asDouble());
    }
  }

  @Test
  void versionRestoreOnCompletedDocRequiresApprover(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      setup();
      as("liran");
      putState(team, withDocTitle(team, "第一版标题"), 200);
      // 保存 v1 版本快照
      var current = state(team);
      var commit = Map.of("workspaceId", current.path("workspaceId").asText(),
          "revision", current.path("revision").asLong(), "note", "第一版", "name", "v1");
      var created = app.call(post("/api/frame/documents/summer/versions").header(HEADER, team), commit, 200);
      assertEquals(2, created.path("data").path("version").asInt());
      as("chen");
      putState(team, withDocStatus(team, "已完成"), 200);
      // 编辑对已完成文档做版本恢复 → 403，且不产生新的快照
      as("liran");
      current = state(team);
      var restore = Map.of("workspaceId", current.path("workspaceId").asText(),
          "revision", current.path("revision").asLong(), "restore", 1, "note", "编辑恢复");
      app.call(post("/api/frame/documents/summer/versions").header(HEADER, team), restore, 403);
      assertEquals(1, app.call(get("/api/frame/documents/summer/versions").header(HEADER, team), null, 200).size());
      // 负责人恢复 → 200，恢复前自动保存，文档回到草稿且版本递进
      as("julian");
      current = state(team);
      restore = Map.of("workspaceId", current.path("workspaceId").asText(),
          "revision", current.path("revision").asLong(), "restore", 1, "note", "负责人恢复");
      var result = app.call(post("/api/frame/documents/summer/versions").header(HEADER, team), restore, 200);
      assertEquals("草稿", result.path("data").path("status").asText());
      assertEquals(4, result.path("data").path("version").asInt());
      var history = app.call(get("/api/frame/documents/summer/versions").header(HEADER, team), null, 200);
      assertEquals(3, history.size());
      assertTrue(history.toString().contains("恢复前自动保存"));
      assertEquals("第一版标题", state(team).at("/docs/0/name").asText());
    }
  }

  @Test
  void removedMemberAndReadOnlyMemberCannotWrite(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      var ids = setup();
      String editor = ids[1];
      // 无项目角色的团队成员：可读不可写
      as("wang");
      assertTrue(app.call(get(STATE).header(HEADER, team), null, 200).path("workspaceId").isTextual());
      putState(team, withDocTitle(team, "只读成员改名"), 403);
      // 移除成员后读写均拒绝
      as("julian");
      app.call(delete(SPACES + "/" + team + "/members/" + editor), null, 200);
      var removedBody = withDocTitle(team, "被移除成员改名");
      as("liran");
      app.call(get(STATE).header(HEADER, team), null, 403);
      putState(team, removedBody, 403);
      // 被移除成员的参与者身份已清理
      as("julian");
      assertFalse(state(team).at("/projects/0/participantIds").toString().contains(editor));
    }
  }

  @Test
  void staleRevisionConflictKeepsServerContent(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      setup();
      as("liran");
      var first = withDocTitle(team, "先提交的标题");
      putState(team, first, 200);
      // 用旧 revision 再次提交 → 409，服务端仍是先提交的内容
      putState(team, first, 409);
      assertEquals("先提交的标题", state(team).at("/docs/0/name").asText());
    }
  }
}
