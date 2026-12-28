package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FrameIntegrationTest {
  private final PersistenceIntegrationTest server = new PersistenceIntegrationTest();
  private static final String URL = "/api/frame/workspace";

  private JsonNode register(String username) throws Exception {
    return server.call(post("/api/auth/register"), Map.of("username",username,
        "displayName","作者","password","test-only-password"),201);
  }

  private ObjectNode read() throws Exception {
    return (ObjectNode) server.call(get(URL), null, 200);
  }

  @Test
  void personalTreeSurvivesRestart(@TempDir Path root) throws Exception {
    // 从交付的空库基线建库，再由 Hibernate 逐表校验，不依赖自动补表。
    String url = "jdbc:h2:file:" + root.resolve("database") + ";MODE=MySQL";
    try (var db = java.sql.DriverManager.getConnection(url,"sa","");
         var statement = db.createStatement()) {
      String schema = Files.readString(Path.of("../database/migrations/V1__H2.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V2__frame_media.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V3__reviews.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V4__teams.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V5__inviter.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V6__notifications.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V7__board_shares.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V8__share_appearance.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V9__guest_threads.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V10__model_settings.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V11__personal_stars.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V12__review_comment_version.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V13__shot_tasks.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V14__version_checkpoints.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V15__team_workflow.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V16__field_options.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V17__agent_chats.sql"));
      schema += Files.readString(Path.of("../database/migrations/h2/V18__table_tasks.sql"));
      for (String query : schema.split(";"))
        if (!query.isBlank()) statement.execute(query);
    }
    String ticket;
    try (var context = server.open(root,"validate")) {
      server.mvc.perform(get(URL)).andExpect(status().isUnauthorized());
      assertTrue(server.call(get("/api/auth/setup"),null,200).get("needsSetup").asBoolean());
      server.call(get("/api/ai/providers"),null,401);
      assertEquals("MANAGER", register("author").get("role").asText());
      var models=server.call(get("/api/ai/providers"),null,200);
      assertTrue(models.path("providers").isEmpty());
      assertFalse(server.call(get("/api/ai/images/session"),null,200).path("custom").asBoolean());
      server.call(put("/api/ai/images/session"),Map.of("key","invalid"),400);
      assertFalse(server.call(delete("/api/ai/images/session"),null,200).path("custom").asBoolean());
      server.mvc.perform(post("/api/ai/images/generate").session(server.session))
          .andExpect(status().isForbidden());
      server.call(post("/api/ai/images/generate"),Map.of("model","gemini-3.1-flash-image",
          "confirmed",true,"payload",Map.of("prompt","test","count",1)),503);
      server.mvc.perform(put(URL).session(server.session)).andExpect(status().isForbidden());
      server.call(put("/api/auth/profile"),Map.of("displayName","导演"),200);
      assertEquals("导演",server.call(get("/api/auth/me"),null,200).get("displayName").asText());
      var state = read();
      state.set("projects",server.json.readTree("""
          [{"id":"sub","parent":"root","name":"子项"},{"id":"root","parent":"","name":"短片"}]
          """));
      state.set("docs",server.json.readTree("""
          [{"id":"s","parent":"sub","name":"脚本","type":"脚本","shots":[],"body":"序章"},
          {"id":"b","parent":"sub","name":"分镜","type":"分镜","shots":[
            {"id":"x","sec":2,"images":["ref"],"comments":["保留"]},{"id":"y","sec":3}]}]
          """));
      server.call(put(URL),state,200);
      String links="/api/frame/documents/b/links";
      server.call(post(links), Map.of("days",1,"approval",true),400);
      server.call(post(links), Map.of("days",0),400);
      server.call(post(links), Map.of("days",1),200);
      ticket=server.call(get(links),null,200).at("/0/ticket").asText();
      assertEquals(64,ticket.length());
      String link = links+"/"+server.call(get(links),null,200).at("/0/id").asText();
      server.call(put(link),Map.of("key","dark","value",true),200);
      server.call(put(link),Map.of("key","commenting","value",true),200);
      String guest = "/api/guest/board";
      server.call(post(guest),Map.of("ticket",ticket,"action","comment","version",1,
          "guestName","旧访客","message","历史私密反馈"),200);
      var response = server.call(post(guest),Map.of("ticket",ticket,"action","discussion","version",1,
          "guestName","访客甲","shotKey","x","message","第一镜"),200);
      assertEquals(1,response.path("threads").size());
      String thread = response.at("/threads/0/id").asText();
      assertFalse(thread.isEmpty());
      server.call(post(links),Map.of("days",2,"commenting",true),200);
      String second = server.call(get(links),null,200).at("/0/ticket").asText();
      assertNotEquals(ticket,second);
      server.call(post(guest),Map.of("ticket",second,"action","discussion","version",1,
          "guestName","访客乙","shotKey","x","message","跨链接","parentKey",thread),403);
      server.call(post(guest),Map.of("ticket",ticket,"action","discussion","version",1,
          "guestName","访客甲","shotKey","y","message","错误镜头","parentKey",thread),403);
      server.call(post(link+"/threads/"+thread),Map.of("action","resolve"),200);
      server.call(post(guest),Map.of("ticket",ticket,"action","discussion","version",1,
          "guestName","访客甲","shotKey","x","message","已解决","parentKey",thread),403);
      server.call(post(link+"/threads/"+thread),Map.of("action","reopen"),200);
      server.call(put(link),Map.of("key","approval","value",true),400);
      server.call(put(link),Map.of("key","ticket","value",true),400);
      server.call(put(URL),state,409);
      state = read();
      assertEquals(2,state.get("projects").size());
      var parent = (ObjectNode) state.at("/projects/1");
      parent.put("parent","sub");
      server.call(put(URL),state,400);
      assertEquals("",read().at("/projects/1/parent").asText());
      parent.put("parent","").put("favorite",true);
      var shots = ((ObjectNode) state.at("/docs/1")).withArray("shots");
      shots.add(shots.remove(0));
      server.call(put(URL),state,200);
      server.call(put("/api/auth/password"),Map.of("currentPassword","test-only-password",
          "password","second-test-password"),200);
      server.session = null;
      assertEquals("MEMBER", register("other").get("role").asText());
      server.call(post("/api/ai/images/generate"),Map.of(),403);
      server.call(post("/api/ai/images/refine"),Map.of(),403);
      assertTrue(read().get("projects").isEmpty());
      server.call(put(URL),state,403);
      server.call(post("/api/auth/logout"),null,200);
    }
    try (var context = server.open(root,"validate")) {
      var request = Map.of("ticket",ticket,"action","view");
      var shared = server.call(post("/api/guest/board"),request,200);
      assertTrue(shared.at("/appearance/dark").asBoolean());
      assertEquals(2,shared.path("shots").size());
      assertEquals("x",shared.at("/shots/1/id").asText());
      assertEquals("x",shared.at("/threads/0/shotKey").asText());
      assertFalse(shared.toString().contains("历史私密反馈"));
      assertFalse(shared.toString().contains("保留"));
      server.call(post("/api/guest/board"),Map.of("ticket",ticket,"action","download","version",1),403);
      var repository = context.getBean(com.videoworkflow.repository.BoardShareRepository.class);
      var expired = repository.findByTicket(ticket).orElseThrow();
      expired.expires = System.currentTimeMillis()-1;
      repository.saveAndFlush(expired);
      server.call(post("/api/guest/board"),request,410);
      server.call(post("/api/auth/login"),Map.of("username","author","password","second-test-password"),200);
      var state = read();
      assertTrue(state.at("/projects/1/favorite").isMissingNode(),
          "星标已个人级，共享项目不再下发 favorite");
      assertEquals(0, server.call(get("/api/frame/stars"), null, 200).path("stars").size(),
          "整空间保存写入的旧 favorite 不产生个人星标");
      assertEquals("序章",state.at("/docs/0/body").asText());
      assertEquals("x",state.at("/docs/1/shots/1/id").asText());
      assertEquals("ref",state.at("/docs/1/shots/1/images/0").asText());
      assertEquals("保留",state.at("/docs/1/shots/1/comments/0").asText());
      var sub = (ObjectNode) state.at("/projects/0");
      sub.put("name","新名称").put("parent","").put("archived",true);
      server.call(put(URL),state,200);
      state = read();
      assertEquals("新名称",state.at("/projects/0/name").asText());
      assertEquals("",state.at("/projects/0/parent").asText());
      assertTrue(state.at("/projects/0/archived").asBoolean());
      ((ObjectNode) state.at("/projects/0")).put("archived",false);
      server.call(put(URL),state,200);
      state = read();
      assertFalse(state.at("/projects/0/archived").asBoolean());
      state.putArray("projects");
      state.putArray("docs");
      server.call(put(URL),state,200);
      assertTrue(read().get("docs").isEmpty());
    }
  }
}
