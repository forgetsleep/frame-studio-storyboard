package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpSession;

/** 10.0-A：历史评论无版本戳不得误标、跨团队与被移除成员隔离、删镜后评论关联保留。 */
class DataSafety10ATest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String STATE = "/api/frame/workspace";
  private static final String HEADER = "X-Workspace";
  private String team;

  private String register(String username, String name) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", name, "email", username + "@example.org", "password", "isolated-4d1-test"), 201);
    sessions.put(username, app.session);
    return account.get("id").asText();
  }

  private void as(String username) {
    app.session = sessions.get(username);
  }

  private String create(String name) throws Exception {
    return app.call(post(SPACES), Map.of("name", name), 200).get("id").asText();
  }

  private void inviteAccept(String username, String job) throws Exception {
    as("julian"); // 邀请须由负责人发起
    var ticket = app.call(post(SPACES + "/" + team + "/invitations"), Map.of("email",
        username + "@example.org", "assignment", Map.of("job", job, "role", "MEMBER")), 200);
    register(username, username); // 注册后会话即为被邀人本人
    app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
        Map.of("token", ticket.get("token").asText()), 200);
  }

  private ObjectNode state(String space) throws Exception {
    return (ObjectNode) app.call(get(STATE).header(HEADER, space), null, 200);
  }

  private void putState(String space, ObjectNode data, int expected) throws Exception {
    app.call(put(STATE).header(HEADER, space), data, expected);
  }

  private void setup() throws Exception {
    register("julian", "Julian");
    team = create("海岸线制作团队");
    inviteAccept("liran", "剪辑师");
    inviteAccept("chen", "编剧");
    as("julian");
    var data = state(team);
    var id = UUID.randomUUID().toString();
    data.withArray("projects").addObject().put("id", id).put("name", "夏天");
    var doc = data.withArray("docs").addObject().put("id", "summer").put("type", "分镜")
        .put("parent", id).put("name", "分镜");
    var shots = doc.putArray("shots");
    shots.addObject().put("id", "one").put("sec", 2).put("title", "第一镜");
    shots.addObject().put("id", "two").put("sec", 3).put("title", "第二镜");
    putState(team, data, 200);
    // liran 为项目参与者（可编辑），chen 为审批人
    data = state(team);
    var members = app.call(get(SPACES + "/" + team + "/members"), null, 200);
    var project = (ObjectNode) data.at("/projects/0");
    for (var m : members) {
      if ("liran@example.org".equals(m.path("email").asText()))
        project.withArray("participantIds").add(m.path("id").asText());
      if ("chen@example.org".equals(m.path("email").asText()))
        project.putArray("approverIds").add(m.path("id").asText());
    }
    putState(team, data, 200);
  }

  private JsonNode postComment(String actor, Map<String, Object> body, int expected) throws Exception {
    as(actor);
    return app.call(post("/api/frame/reviews/" + team + "/summer"), body, expected);
  }

  /** 在 feed 里按正文找评论并返回其版本戳。 */
  private int versionOf(JsonNode feed, String text) {
    for (var n : feed.path("comments"))
      if (text.equals(n.path("text").asText())) return n.path("version").asInt();
    fail("feed 里找不到评论：" + text);
    return 0;
  }

  private JsonNode feed(String actor) throws Exception {
    as(actor);
    return app.call(get("/api/frame/reviews/" + team + "/summer"), null, 200);
  }

  private JsonNode commitVersion(String actor, Map<String, Object> body, int expected) throws Exception {
    as(actor);
    var current = state(team);
    var payload = new HashMap<>(body);
    payload.put("workspaceId", current.path("workspaceId").asText());
    payload.put("revision", current.path("revision").asLong());
    return app.call(post("/api/frame/documents/summer/versions").header(HEADER, team), payload, expected);
  }


  @Test
  void legacyCommentHasNoVersionAndIsolationHolds(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      setup();
      var c1 = postComment("liran", Map.of("action", "post", "shotId", "one",
          "text", "历史意见", "team", true), 200);
      // 模拟 V12 迁移前的历史评论：版本戳为空。feed 不得补造 version=1。
      var repo = context.getBean(com.videoworkflow.repository.ReviewCommentRepository.class);
      var row = repo.findById(c1.path("id").asText()).orElseThrow();
      row.version = null;
      repo.save(row);
      var f = feed("liran");
      JsonNode legacy = null;
      for (var n : f.path("comments")) if ("历史意见".equals(n.path("text").asText())) legacy = n;
      assertNotNull(legacy);
      assertEquals("历史意见", legacy.path("text").asText());
      assertFalse(legacy.has("version"), "无版本戳的历史评论不得显示为 v1");
      // 新评论仍打当前工作稿版本戳，与历史意见可区分。
      postComment("chen", Map.of("action", "post", "shotId", "two",
          "text", "新意见", "team", true), 200);
      assertEquals(1, versionOf(feed("chen"), "新意见"));
      // 删除镜头后评论关联保留（shotId 不变，不串到其他镜头）。
      as("liran");
      var data = state(team);
      var shots = (ArrayNode) data.withArray("docs").get(0).withArray("shots");
      shots.remove(0);
      putState(team, data, 200);
      f = feed("liran");
      for (var n : f.path("comments"))
        assertEquals("历史意见".equals(n.path("text").asText()) ? "one" : "two",
            n.path("shotId").asText(), "删镜后评论关联不得串位");
      // 跨团队：外人建自己的团队后读本团队 feed 应 403。
      register("outsider", "外人");
      var other = create("别人的团队");
      app.call(get("/api/frame/reviews/" + team + "/summer"), null, 403);
      assertNotEquals(team, other);
      // 被移除成员：chen 被移除后读写均 403。
      as("julian");
      var members = app.call(get(SPACES + "/" + team + "/members"), null, 200);
      String chenId = null;
      for (var m : members) if ("chen@example.org".equals(m.path("email").asText())) chenId = m.path("id").asText();
      app.call(delete(SPACES + "/" + team + "/members/" + chenId), null, 200);
      as("chen");
      app.call(get("/api/frame/reviews/" + team + "/summer"), null, 403);
      app.call(get(STATE).header(HEADER, team), null, 403);
    }
  }
}
