package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

import java.io.*;
import java.nio.file.*;
import java.util.Map;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.MockHttpSession;

class FrameClientTest {
  @Test
  @Timeout(60)
  void vueClientAgainstSpringSecurity(@TempDir Path root) throws Exception {
    Assumptions.assumeTrue(Files.exists(Path.of("../frontend/node_modules/esbuild")),
        "请先在 frontend 执行 npm ci");
    var app = new PersistenceIntegrationTest();
    try (var context = app.open(root)) {
      Process node = new ProcessBuilder("node", "tests/server.mjs")
          .directory(new File("../frontend")).redirectError(ProcessBuilder.Redirect.INHERIT).start();
      try (var input = node.inputReader(); var output = node.outputWriter()) {
        MockHttpSession session = null;
        String line;
        while ((line = input.readLine()) != null) {
          var call = app.json.readTree(line);
          var req = request(HttpMethod.valueOf(call.get("method").asText()), call.get("path").asText());
          if (session != null && !session.isInvalid()) req.session(session);
          call.get("headers").fields().forEachRemaining(e -> req.header(e.getKey(),e.getValue().asText()));
          if (call.has("body")) req.content(call.get("body").asText());
          var result = app.mvc.perform(req).andReturn();
          session = (MockHttpSession) result.getRequest().getSession(false);
          var response = result.getResponse();
          output.write(app.json.writeValueAsString(Map.of(
              "status",response.getStatus(),"body",response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8))));
          output.newLine();
          output.flush();
        }
        assertEquals(0,node.waitFor());
      } finally {
        node.destroy();
      }
    }
  }
}
