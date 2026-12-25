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

/** 9E-2：审阅评论按版本区分、时间点定位、排序后不错位、恢复不丢意见。 */
class ReviewVersion9ETest {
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
  void commentsAreStampedWithVersionAndFollowShots(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      setup();
      // v1：编辑对第一镜提意见，审批人提时间点意见（1.5s 在 2s 镜内合法）
      var c1 = postComment("liran", Map.of("action", "post", "shotId", "one",
          "text", "v1 第一镜构图太紧", "team", true), 200);
      assertEquals(1, feed("liran").path("version").asInt());
      var f = feed("liran");
      assertEquals(1, versionOf(f, "v1 第一镜构图太紧"));
      postComment("chen", Map.of("action", "post", "shotId", "one",
          "offset", 1.5, "text", "1.5s 处转场太快", "team", true), 200);
      assertEquals(1, versionOf(feed("chen"), "1.5s 处转场太快"));
      // 超出镜长的时间点评论拒绝
      postComment("chen", Map.of("action", "post", "shotId", "one",
          "offset", 99, "text", "超长", "team", true), 400);
      // 提交 v1 → 文档升到 v2；新评论打 v2，与 v1 评论可区分
      var created = commitVersion("julian", Map.of("note", "第一版", "name", "v1"), 200);
      assertEquals(2, created.path("data").path("version").asInt());
      postComment("liran", Map.of("action", "post", "shotId", "two",
          "text", "v2 第二镜光线偏暗", "team", true), 200);
      assertEquals(2, versionOf(feed("liran"), "v2 第二镜光线偏暗"));
      f = feed("liran");
      assertEquals(2, f.path("version").asInt());
      assertEquals(3, f.path("comments").size());
      var versions = new HashSet<Integer>();
      for (var n : f.path("comments")) versions.add(n.path("version").asInt());
      assertEquals(Set.of(1, 2), versions);
      // 排序：把第二镜移到前面，评论仍按镜头 id 关联，不错位
      as("liran");
      var data = state(team);
      var shots = (ArrayNode) data.withArray("docs").get(0).withArray("shots");
      var first = shots.remove(0);
      shots.add(first);
      putState(team, data, 200);
      assertEquals("two", state(team).at("/docs/0/shots/0/id").asText());
      f = feed("liran");
      var byShot = new HashMap<String, List<String>>();
      for (var n : f.path("comments"))
        byShot.computeIfAbsent(n.path("shotId").asText(), k -> new ArrayList<>()).add(n.path("text").asText());
      assertEquals(List.of("v1 第一镜构图太紧", "1.5s 处转场太快"), byShot.get("one"));
      assertEquals(List.of("v2 第二镜光线偏暗"), byShot.get("two"));
      // 处理 v1 意见：审批人标为已解决；恢复 v1 后意见仍在、版本戳不变
      postComment("chen", Map.of("action", "resolve", "id", c1.path("id").asText()), 200);
      assertTrue(feed("chen").path("comments").get(0).path("done").asBoolean());
      var restored = commitVersion("julian", Map.of("restore", 1, "note", "回看 v1"), 200);
      assertEquals(4, restored.path("data").path("version").asInt()); // 恢复快照 v3，文档再递进一版
      var history = app.call(get("/api/frame/documents/summer/versions").header(HEADER, team), null, 200);
      assertEquals(3, history.size()); // v1 快照 + 恢复前自动保存 + 恢复自 v1
      f = feed("liran");
      var texts = new ArrayList<String>();
      for (var n : f.path("comments")) texts.add(n.path("text").asText());
      assertEquals(List.of("v1 第一镜构图太紧", "1.5s 处转场太快", "v2 第二镜光线偏暗"), texts);
      versions.clear();
      for (var n : f.path("comments")) versions.add(n.path("version").asInt());
      assertEquals(Set.of(1, 2), versions);
      // 回复 v1 意见：回复打当前版本戳（4），不冒充 v1 意见
      postComment("liran", Map.of("action", "post", "shotId", "one", "parent", c1.path("id").asText(),
          "text", "已按意见调整构图", "team", true), 200);
      assertEquals(4, versionOf(feed("liran"), "已按意见调整构图"));
    }
  }
}
