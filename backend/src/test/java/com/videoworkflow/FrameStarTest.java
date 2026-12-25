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

/** 个人星标：按账号隔离，只读成员可星标，无权项目拒绝，不递增空间 revision。 */
class FrameStarTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String STATE = "/api/frame/workspace";
  private static final String STARS = "/api/frame/stars";
  private static final String HEADER = "X-Workspace";

  private String register(String username) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", username, "email", username + "@example.org",
        "password", "isolated-star-test"), 201);
    sessions.put(username, app.session);
    return account.get("id").asText();
  }

  private void as(String username) {
    app.session = sessions.get(username);
  }

  private ObjectNode state(String space) throws Exception {
    var request = get(STATE);
    if (space != null) request.header(HEADER, space);
    return (ObjectNode) app.call(request, null, 200);
  }

  private String addProject(String space, String title) throws Exception {
    var data = state(space);
    String id = UUID.randomUUID().toString();
    data.withArray("projects").addObject().put("id", id).put("name", title);
    var request = put(STATE);
    if (space != null) request.header(HEADER, space);
    app.call(request, data, 200);
    return id;
  }

  private JsonNode stars(String space) throws Exception {
    var request = get(STARS);
    if (space != null) request.header(HEADER, space);
    return app.call(request, null, 200).path("stars");
  }

  private JsonNode setStar(String space, String project, boolean starred, int expected)
      throws Exception {
    var request = put(STARS + "/" + project);
    if (space != null) request.header(HEADER, space);
    return app.call(request, Map.of("starred", starred), expected);
  }

  @Test
  void personalStarsAreIsolated(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      register("owner");
      String team = app.call(post(SPACES), Map.of("name", "星标团队"), 200).get("id").asText();
      String project = addProject(team, "团队短片");
      var ticket = app.call(post(SPACES + "/" + team + "/invitations"),
          Map.of("email", "reader@example.org",
              "assignment", Map.of("job", "其他", "role", "MEMBER")), 200);
      register("reader");
      app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
          Map.of("token", ticket.get("token").asText()), 200);
      register("outsider");
      // 无权访问该空间：星标与读取都被拒绝。
      setStar(team, project, true, 403);
      app.call(get(STARS).header(HEADER, team), null, 403);

      // 只读成员（非项目参与人）可给自己星标，且不影响负责人。
      as("reader");
      long revision = state(team).path("revision").asLong();
      assertEquals(0, stars(team).size());
      var result = setStar(team, project, true, 200);
      assertTrue(result.path("starred").asBoolean());
      assertEquals(project, stars(team).at("/0").asText());
      assertEquals(revision, state(team).path("revision").asLong(),
          "切换星标不得递增工作空间 revision");
      as("owner");
      assertEquals(0, stars(team).size(), "A 的星标不影响 B");
      // 不存在的项目拒绝。
      setStar(team, "no-such-project", true, 403);
      // 取消星标只影响自己。
      as("reader");
      setStar(team, project, false, 200);
      assertEquals(0, stars(team).size());

      // 个人空间旧共享 favorite 首次读取时迁移为本人星标，取消后不复活。
      as("owner");
      String personal = state(null).path("workspaceId").asText();
      String mine = addProject(null, "个人短片");
      var jdbc = context.getBean(org.springframework.jdbc.core.JdbcTemplate.class);
      jdbc.update("update frame_projects set favorite = true where client_id = ?", mine);
      assertEquals(mine, stars(null).at("/0").asText());
      setStar(null, mine, false, 200);
      assertEquals(0, stars(null).size(), "旧标记已清除，取消后不复活");
      assertEquals(personal, state(null).path("workspaceId").asText());
    }
  }
}
