package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;

/**
 * 后台分镜表分批任务（§2.4）：落库/列表/详情、单对话单任务、payload 上限、
 * 暂停/继续/取消/收集、grant 与项目成员权限复核拦截（权限变更后详情/继续 403）。
 * VM 无 Java，本文件随交付在 Mac 跑：mvn -Dtest=TableTaskTest test。
 */
class TableTaskTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String TASKS = "/api/me/agent-chats/tasks";
  private static final String CHATS = "/api/me/agent-chats";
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

  /** 在当前空间种一个项目 sub + 分镜 b（1 镜）。 */
  private void seedProject(String space) throws Exception {
    var get = get("/api/frame/workspace");
    if (space != null) get.header(HEADER, space);
    var state = (com.fasterxml.jackson.databind.node.ObjectNode) app.call(get, null, 200);
    state.set("projects", app.json.readTree(
        "[{\"id\":\"sub\",\"parent\":\"root\",\"name\":\"短片\"},"
            + "{\"id\":\"root\",\"parent\":\"\",\"name\":\"根\"}]"));
    state.set("docs", app.json.readTree(
        "[{\"id\":\"b\",\"parent\":\"sub\",\"name\":\"分镜\",\"type\":\"分镜\",\"shots\":["
            + "{\"id\":\"x\",\"sec\":2,\"desc\":\"\",\"voice\":\"\",\"size\":\"\",\"camera\":\"\"}]}]"));
    var put = put("/api/frame/workspace");
    if (space != null) put.header(HEADER, space);
    app.call(put, state, 200);
  }

  private void putChat(String space, String id, String grant) throws Exception {
    var request = put(CHATS + "/" + id);
    if (space != null) request.header(HEADER, space);
    app.call(request, Map.of("title", "助手", "chat", Map.of(
        "scope", Map.of("primary", "sub", "grants", Map.of("sub", grant)),
        "messages", List.of())), 200);
  }

  /** completed=total=1 的就绪任务入参（不触发模型调用）。 */
  private Map<String, Object> readyInput(String chatId) {
    return Map.of(
        "chatId", chatId, "projectId", "sub", "title", "分镜",
        "job", Map.of("completed", 1, "total", 1, "shotCount", 1, "columnCount", 1,
            "fields", List.of(Map.of("key", "desc", "label", "动作", "checked", true,
                "entries", List.of(Map.of("id", "x", "no", 1, "label", "",
                    "before", "", "value", "推开木门", "checked", true))))),
        "shots", List.of(Map.of("no", 1, "id", "x", "label", "", "desc", "")),
        "context", Map.of("prompt", "逐镜补齐动作"),
        "remaining", List.of(), "fill", true);
  }

  private JsonNode start(String space, Object body, int expected) throws Exception {
    var request = post(TASKS);
    if (space != null) request.header(HEADER, space);
    return app.call(request, body, expected);
  }

  private JsonNode control(String space, String id, String action, int expected)
      throws Exception {
    var request = post(TASKS + "/" + id + "/" + action);
    if (space != null) request.header(HEADER, space);
    return app.call(request, Map.of(), expected);
  }

  @Test
  void tableTasksPersistControlAndAuthorize(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      app.session = null;
      app.call(get(TASKS), null, 401);

      register("owner");
      seedProject(null);
      putChat(null, "chat-1", "write");

      // 落库 + 列表摘要（无 payload）+ 详情 job。
      String id = start(null, readyInput("chat-1"), 200).get("id").asText();
      var list = app.call(get(TASKS), null, 200);
      assertEquals(1, list.size());
      assertEquals("ready", list.at("/0/status").asText());
      assertEquals(1, list.at("/0/completed").asInt());
      assertTrue(list.at("/0/payload").isMissingNode(), "列表不回 payload");
      var job = app.call(get(TASKS + "/" + id), null, 200);
      assertEquals("推开木门", job.at("/fields/0/entries/0/value").asText());

      // 单对话单任务：同 chat 再入队 409。
      start(null, readyInput("chat-1"), 409);

      // grant 撤销后详情拦截 403；恢复后可收集，收集后列表为空。
      putChat(null, "chat-1", "read");
      app.call(get(TASKS + "/" + id), null, 403);
      control(null, id, "collect", 403);
      putChat(null, "chat-1", "write");
      control(null, id, "collect", 200);
      assertEquals(0, app.call(get(TASKS), null, 200).size());

      // payload 上限 5M：context 塞大 blob -> 413，且不落库。
      var big = new HashMap<>(readyInput("chat-1"));
      big.put("context", Map.of("prompt", "x".repeat(5_000_001)));
      start(null, big, 413);
      assertEquals(0, app.call(get(TASKS), null, 200).size());

      // 批次参数无效（字段 key 不支持）-> 400。
      var bad = new HashMap<>(readyInput("chat-1"));
      bad.put("job", Map.of("completed", 1, "total", 1, "shotCount", 1, "columnCount", 1,
          "fields", List.of(Map.of("key", "bogus", "label", "?", "checked", true,
              "entries", List.of()))));
      start(null, bad, 400);

      // 暂停/继续/取消：直插 running/paused 行避开模型调用（调度器可能抢先
      // 把 running 置 failed，暂停重试至多 5 次换新行）。
      var jdbc = context.getBean(JdbcTemplate.class);
      String ownerId = app.call(get("/api/auth/me"), null, 200).get("id").asText();
      String spaceId = jdbc.queryForObject(
          "select workspace_id from agent_chats where id = 'chat-1'", String.class);
      String payload = app.json.writeValueAsString(readyInput("chat-1"));
      boolean paused = false;
      for (int i = 0; i < 5 && !paused; i++) {
        jdbc.update("delete from frame_table_tasks");
        jdbc.update("insert into frame_table_tasks"
            + " (id, created_at, account_id, workspace_id, chat_id, project_id, title,"
            + " status, completed, total, revision, payload)"
            + " values ('task-run', current_timestamp, ?, ?, 'chat-1', 'sub', '分镜',"
            + " 'running', 0, 1, 0, ?)", ownerId, spaceId, payload);
        try {
          control(null, "task-run", "pause", 200);
          paused = true;
        } catch (AssertionError race) {
          // 调度器已把本行置 failed，换新行重试。
        }
      }
      assertTrue(paused, "running 任务可暂停");
      assertEquals("paused",
          app.call(get(TASKS), null, 200).at("/0/status").asText());
      // 继续前复核 grant：撤销后 403，恢复后 200 转 running，再取消删除。
      putChat(null, "chat-1", "read");
      control(null, "task-run", "resume", 403);
      putChat(null, "chat-1", "write");
      control(null, "task-run", "resume", 200);
      control(null, "task-run", "cancel", 200);
      assertEquals(0, app.call(get(TASKS), null, 200).size());
      // 状态不符的控制动作 409 / 不存在 404。
      control(null, "task-run", "pause", 404);

      // 团队成员权限：普通成员（非 ADMIN/负责人/参与者）即使 grant=write 也 403；
      // 所有者可入队。
      as("owner");
      String team = app.call(post("/api/workspaces"), Map.of("name", "任务团队"), 200)
          .get("id").asText();
      var ticket = app.call(post("/api/workspaces/" + team + "/invitations"),
          Map.of("email", "reader@example.org",
              "assignment", Map.of("job", "其他", "role", "MEMBER")), 200);
      register("reader");
      app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
          Map.of("token", ticket.get("token").asText()), 200);
      as("owner");
      seedProject(team);
      putChat(team, "chat-team", "write");
      String teamTask = start(team, readyInput("chat-team"), 200).get("id").asText();
      control(team, teamTask, "collect", 200);
      as("reader");
      putChat(team, "chat-reader", "write");
      start(team, readyInput("chat-reader"), 403);
      // 他人任务不可见：reader 列表为空，详情 404。
      assertEquals(0, app.call(get(TASKS).header(HEADER, team), null, 200).size());
    }
  }
}
