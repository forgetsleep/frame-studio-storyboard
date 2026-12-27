package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** 个人版版本去重：名字给新稿、相同内容不重复建版、回退至多多一份。 */
class PersonalVersionPointerTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private static final String STATE = "/api/frame/workspace";
  private static final String VERSIONS = "/api/frame/documents/film/versions";

  private ObjectNode state() throws Exception {
    return (ObjectNode) app.call(get(STATE), null, 200);
  }

  private JsonNode commit(Map<String, Object> body) throws Exception {
    var current = state();
    var payload = new HashMap<>(body);
    payload.put("workspaceId", current.path("workspaceId").asText());
    payload.put("revision", current.path("revision").asLong());
    payload.put("personal", true);
    return app.call(post(VERSIONS), payload, 200);
  }

  private JsonNode history() throws Exception {
    return app.call(get(VERSIONS), null, 200);
  }

  private void editTitle(String title) throws Exception {
    var data = state();
    ((ObjectNode) data.at("/docs/0/shots/0")).put("title", title);
    app.call(put(STATE), data, 200);
  }

  @Test
  void personalVersionsDedupeAndNameGoesToNewDraft(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      app.call(post("/api/auth/register"),
          Map.of("username", "owner", "displayName", "owner", "password", "test-only-4cr"), 201);
      var data = state();
      data.putArray("projects").addObject().put("id", "p").put("name", "海岸线");
      var doc = data.putArray("docs").addObject().put("name", "夏天").put("type", "分镜")
          .put("id", "film").put("version", 1).put("parent", "p").put("status", "草稿");
      doc.putArray("shots").addObject().put("id", "s1").put("title", "第一镜").put("sec", 3);
      app.call(put(STATE), data, 200);

      // 建版：名字给新稿 v2，被定格的 v1 保留默认名。
      var created = commit(Map.of("name", "旁白优化", "note", ""));
      assertEquals(2, created.at("/data/version").asInt());
      assertEquals("旁白优化", created.at("/data/versionName").asText());
      assertEquals(1, history().size());
      assertEquals("版本 1", history().get(0).path("name").asText());

      // 内容没变再建版：不重复建版，只改当前稿名字。
      var again = commit(Map.of("name", "改名", "note", ""));
      assertEquals(2, again.at("/data/version").asInt());
      assertEquals("改名", again.at("/data/versionName").asText());
      assertEquals(1, history().size());

      // 改内容后建版：v2 以「改名」定格，新稿 v3 带新名字。
      editTitle("第一镜改");
      var third = commit(Map.of("name", "节奏定稿", "note", ""));
      assertEquals(3, third.at("/data/version").asInt());
      assertEquals(2, history().size());
      assertEquals("改名", history().get(0).path("name").asText());

      // 回退到 v1：当前内容已在 v2 快照里，不备份；只多一个工作稿 v4，标注基于 v1。
      var restored = commit(Map.of("restore", 1, "note", ""));
      assertEquals(4, restored.at("/data/version").asInt());
      assertEquals("基于 v1", restored.at("/data/versionName").asText());
      assertEquals(1, restored.at("/data/basedOn").asInt());
      assertEquals(2, history().size());

      // 再回退到内容相同的 v1：不产生新版本。
      var noop = commit(Map.of("restore", 1, "note", ""));
      assertEquals(4, noop.at("/data/version").asInt());
      assertEquals(2, history().size());

      // 改出新内容后回退 v2：当前内容不在历史里，备份一份后成为 v5，历史只多一份。
      editTitle("全新一镜");
      var back = commit(Map.of("restore", 2, "note", ""));
      assertEquals(5, back.at("/data/version").asInt());
      assertEquals("基于 v2", back.at("/data/versionName").asText());
      assertEquals(3, history().size());
      assertEquals("恢复前自动保存", history().get(0).path("name").asText());
    }
  }
}
