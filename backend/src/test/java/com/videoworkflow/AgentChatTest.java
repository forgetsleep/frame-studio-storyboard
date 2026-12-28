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
 * 个人 Agent 对话：按账号 + 工作空间隔离，同空间成员互不可见，他人 id 404，
 * 非成员 403，无 X-Workspace 头回个人空间，服务端覆写 id/title/updatedAt。
 */
class AgentChatTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String CHATS = "/api/me/agent-chats";
  private static final String HEADER = "X-Workspace";

  private String register(String username) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", username, "email", username + "@example.org",
        "password", "isolated-chat-test"), 201);
    sessions.put(username, app.session);
    return account.get("id").asText();
  }

  private void as(String username) {
    app.session = sessions.get(username);
  }

  private JsonNode chats(String space) throws Exception {
    var request = get(CHATS);
    if (space != null) request.header(HEADER, space);
    return app.call(request, null, 200);
  }

  private JsonNode putChat(String space, String id, Object body, int expected) throws Exception {
    var request = put(CHATS + "/" + id);
    if (space != null) request.header(HEADER, space);
    return app.call(request, body, expected);
  }

  private JsonNode deleteChat(String space, String id, int expected) throws Exception {
    var request = delete(CHATS + "/" + id);
    if (space != null) request.header(HEADER, space);
    return app.call(request, null, expected);
  }

  private static Map<String, Object> body(String title, String text) {
    return Map.of("title", title, "chat", Map.of(
        "id", "forged", "title", "伪造标题", "updatedAt", 1,
        "messages", List.of(Map.of("role", "user", "content", text))));
  }

  @Test
  void agentChatsAreIsolatedByAccountAndWorkspace(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      // 未登录：读写删都 401。
      app.session = null;
      app.call(get(CHATS), null, 401);
      putChat(null, "chat-a", body("标题", "你好"), 401);
      deleteChat(null, "chat-a", 401);

      register("owner");
      String team = app.call(post(SPACES), Map.of("name", "对话团队"), 200).get("id").asText();
      var ticket = app.call(post(SPACES + "/" + team + "/invitations"),
          Map.of("email", "reader@example.org",
              "assignment", Map.of("job", "其他", "role", "MEMBER")), 200);
      register("reader");
      app.call(post("/api/invitations/" + ticket.get("id").asText() + "/accept"),
          Map.of("token", ticket.get("token").asText()), 200);
      register("outsider");

      // 往返：服务端覆写 chat 内的 id/title/updatedAt，消息原样保留。
      as("owner");
      var saved = putChat(team, "chat-a", body("团队对话", "你好"), 200);
      assertEquals("chat-a", saved.path("id").asText());
      assertEquals("团队对话", saved.path("title").asText());
      assertEquals("chat-a", saved.at("/chat/id").asText(), "chat.id 由服务端覆写");
      assertEquals("团队对话", saved.at("/chat/title").asText(), "chat.title 由服务端覆写");
      assertTrue(saved.path("updatedAt").asLong() > 1);
      assertEquals(saved.path("updatedAt").asLong(), saved.at("/chat/updatedAt").asLong());
      assertEquals("你好", saved.at("/chat/messages/0/content").asText());
      putChat(team, "chat-b", body("第二条", "继续"), 200);
      // 更新同一 id 是 upsert，不产生重复行。
      putChat(team, "chat-a", body("团队对话·改", "改过了"), 200);
      var list = chats(team);
      assertEquals(2, list.size());
      // 倒序：把更新时间钉死后按 updated_at 降序返回。
      var jdbc = context.getBean(JdbcTemplate.class);
      jdbc.update("update agent_chats set updated_at = 1000 where id = 'chat-a'");
      jdbc.update("update agent_chats set updated_at = 2000 where id = 'chat-b'");
      list = chats(team);
      assertEquals("chat-b", list.at("/0/id").asText());
      assertEquals("chat-a", list.at("/1/id").asText());
      assertEquals("团队对话·改", list.at("/1/title").asText());
      assertEquals("改过了", list.at("/1/chat/messages/0/content").asText());

      // 同空间其他成员互不可见；他人的 id 写入/删除都 404 且不影响原记录。
      as("reader");
      assertEquals(0, chats(team).size(), "同空间成员看不到他人的对话");
      putChat(team, "chat-a", body("篡改", "篡改"), 404);
      deleteChat(team, "chat-a", 404);
      // 非成员：读、写、删都被空间权限挡下。
      as("outsider");
      app.call(get(CHATS).header(HEADER, team), null, 403);
      putChat(team, "chat-x", body("越界", "越界"), 403);
      deleteChat(team, "chat-a", 403);

      // 无头回个人空间：团队对话不可见，个人对话不串进团队；
      // id 全局唯一，同一 id 在另一空间复用同样 404，不挪用原记录。
      as("owner");
      assertEquals(0, chats(null).size(), "无头应回个人空间，看不到团队对话");
      putChat(null, "chat-a", body("跨空间", "跨空间"), 404);
      putChat(null, "personal-1", body("个人对话", "只在个人空间"), 200);
      assertEquals("personal-1", chats(null).at("/0/id").asText());
      assertEquals(2, chats(team).size(), "个人对话不出现在团队空间");
      assertEquals("团队对话·改", chats(team).at("/1/title").asText(), "原记录未被篡改");

      // 校验：id 超 36 字符、标题超 200、chat 非对象/缺失为 400；content 超 5M 字符为 413。
      putChat(team, "a".repeat(37), body("标题", "你好"), 400);
      putChat(team, "chat-long-title", body("题".repeat(201), "你好"), 400);
      putChat(team, "chat-not-object", Map.of("title", "标题", "chat", "纯文本"), 400);
      putChat(team, "chat-missing", Map.of("title", "标题"), 400);
      putChat(team, "chat-too-big",
          Map.of("title", "过大", "chat", Map.of("blob", "x".repeat(5_000_001))), 413);
      deleteChat(team, "chat-too-big", 404);
      // 边界值可存：36 字符 id + 200 字符标题；无标题时回退 chat 内标题。
      String id36 = "b".repeat(36);
      putChat(null, id36, body("题".repeat(200), "边界"), 200);
      var fallback = putChat(null, "personal-2",
          Map.of("chat", Map.of("title", "内嵌标题", "messages", List.of())), 200);
      assertEquals("内嵌标题", fallback.path("title").asText());
      deleteChat(null, id36, 200);
      deleteChat(null, "personal-2", 200);

      // 删除：删自己的成功，重复删与删不存在都 404。
      assertTrue(deleteChat(team, "chat-b", 200).path("deleted").asBoolean());
      assertEquals(1, chats(team).size());
      deleteChat(team, "chat-b", 404);
      deleteChat(team, "no-such-chat", 404);

      // 列表上限 200 且倒序：种子 205 条只回最近 200 条。
      String pager = register("pager");
      String personal = app.call(get("/api/frame/workspace"), null, 200)
          .path("workspaceId").asText();
      for (int i = 0; i < 205; i++)
        jdbc.update("insert into agent_chats(id, created_at, account_id, workspace_id,"
                + " title, content, updated_at) values (?, current_timestamp, ?, ?, ?, ?, ?)",
            "seed-" + i, pager, personal, "种子" + i,
            "{\"id\":\"seed-" + i + "\",\"title\":\"种子" + i + "\",\"updatedAt\":" + i + "}", i);
      var page = chats(null);
      assertEquals(200, page.size());
      assertEquals("seed-204", page.at("/0/id").asText());
      assertEquals("seed-5", page.at("/199/id").asText());
    }
  }
}
