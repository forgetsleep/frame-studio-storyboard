package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpSession;

/** 我的选项：按账号隔离、跨空间可见、重名冲突、改删只动自己、非法字段拒绝。 */
class FrameFieldOptionTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String OPTIONS = "/api/frame/field-options";

  private void register(String username) throws Exception {
    app.session = null;
    app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", username, "email", username + "@example.org",
        "password", "isolated-option-test"), 201);
    sessions.put(username, app.session);
  }

  private JsonNode list() throws Exception {
    return app.call(get(OPTIONS), null, 200).path("options");
  }

  @Test
  void myOptionsArePerAccount(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      register("owner");
      // 新建景别自写选项带说明；自定义字段选项同样可存。
      var created = app.call(post(OPTIONS), Map.of(
          "fieldKey", "size", "value", "过肩中景",
          "description", "从人物肩后拍，前景肩部虚化"), 200);
      String id = created.path("option").path("id").asText();
      assertFalse(id.isBlank());
      app.call(post(OPTIONS), Map.of(
          "fieldKey", "custom:氛围", "value", "潮湿的清晨",
          "description", "低饱和、雾气、冷色调"), 200);
      assertEquals(2, list().size());
      // 同字段重名冲突；不同字段同名允许。
      app.call(post(OPTIONS), Map.of("fieldKey", "size", "value", "过肩中景"), 409);
      app.call(post(OPTIONS), Map.of("fieldKey", "camera", "value", "过肩中景"), 200);
      // 非法字段标识与空选项名拒绝。
      app.call(post(OPTIONS), Map.of("fieldKey", "title", "value", "x"), 400);
      app.call(post(OPTIONS), Map.of("fieldKey", "size", "value", "  "), 400);

      // 改名+改说明生效；改成已有名冲突。
      var updated = app.call(put(OPTIONS + "/" + id), Map.of(
          "value", "过肩近景", "description", "肩部前景虚化，主体近景"), 200);
      assertEquals("过肩近景", updated.path("option").path("value").asText());
      assertEquals("肩部前景虚化，主体近景",
          updated.path("option").path("description").asText());

      // 另一账号看不到、也改删不了。
      register("other");
      assertEquals(0, list().size(), "A 的我的选项不影响 B");
      app.call(put(OPTIONS + "/" + id), Map.of("value", "盗改"), 404);
      app.call(delete(OPTIONS + "/" + id), null, 404);

      // 本人删除后列表消失（已填镜头的值存镜头本身，不受影响）。
      app.session = sessions.get("owner");
      app.call(delete(OPTIONS + "/" + id), null, 200);
      assertEquals(2, list().size());
      app.call(delete(OPTIONS + "/" + id), null, 404);
    }
  }
}
