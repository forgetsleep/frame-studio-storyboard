package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.repository.WorkspaceInvitations;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpSession;

class TeamsTest {
  private final PersistenceIntegrationTest app = new PersistenceIntegrationTest();
  private final Map<String, MockHttpSession> sessions = new HashMap<>();
  private static final String SPACES = "/api/workspaces";
  private static final String STATE = "/api/frame/workspace";
  private static final String HEADER = "X-Workspace";
  private String team;

  private String register(String username, String name) throws Exception {
    app.session = null;
    var account = app.call(post("/api/auth/register"), Map.of("username", username,
        "displayName", name, "email", username+"@example.org", "password", "isolated-4d1-test"), 201);
    sessions.put(username, app.session);
    assertEquals("PERSONAL", app.call(get(SPACES), null, 200).at("/0/type").asText());
    return account.get("id").asText();
  }

  private void as(String username) {
    app.session = sessions.get(username);
  }

  private String create(String name) throws Exception {
    return app.call(post(SPACES), Map.of("name", name), 200).get("id").asText();
  }

  private JsonNode invite(String username, String job) throws Exception {
    return app.call(post(SPACES+"/"+team+"/invitations"), Map.of("email", username+"@example.org",
        "assignment", Map.of("job", job, "role", "MEMBER")), 200);
  }

  private void respond(JsonNode ticket, String action, int status) throws Exception {
    app.call(post("/api/invitations/"+ticket.get("id").asText()+"/"+action),
        Map.of("token", ticket.get("token").asText()), status);
  }

  private ObjectNode state(String space) throws Exception {
    return (ObjectNode) app.call(get(STATE).header(HEADER, space), null, 200);
  }

  private void project(String space, String title, boolean board) throws Exception {
    var data = state(space);
    var id = UUID.randomUUID().toString();
    data.withArray("projects").addObject().put("id", id).put("name", title);
    if (board) data.withArray("docs").addObject().put("id","summer").put("type","分镜")
        .put("parent", id).put("name","分镜").putArray("shots").addObject().put("id","one").put("sec",2);
    app.call(put(STATE).header(HEADER,space), data, 200);
  }

  @Test
  void previewAndConcurrentAccept(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      register("julian","Julian");
      team = create("海岸线制作团队");
      var ticket = invite("liran","剪辑师");
      var path = "/api/invitations/"+ticket.path("id").asText();
      var proof = Map.of("token",ticket.path("token").asText());
      assertEquals("SENDER",app.call(post(path+"/preview"),proof,200).path("identity").asText());
      respond(ticket,"accept",403);
      app.session=null;
      var guest=app.call(post(path+"/preview"),proof,200);
      assertEquals("GUEST",guest.path("identity").asText());
      assertEquals("l***@example.org",guest.path("email").asText());
      assertFalse(guest.toString().contains("liran@"));
      assertTrue(guest.path("workspaceId").isNull());
      app.call(post(path+"/preview"),Map.of("token","x"),404);
      app.call(post("/api/invitations/"+UUID.randomUUID()+"/preview"),proof,404);
      register("chen","陈悦");
      assertEquals("OTHER",app.call(post(path+"/preview"),proof,200).path("identity").asText());
      register("liran","李然");
      assertEquals("MATCH",app.call(post(path+"/preview"),proof,200).path("identity").asText());
      var session=app.session;
      var body=app.json.writeValueAsBytes(proof);
      var pool=java.util.concurrent.Executors.newFixedThreadPool(2);
      try {
        java.util.concurrent.Callable<Integer> accept=()->app.mvc.perform(post(path+"/accept")
            .session(session).with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf())
            .contentType("application/json").content(body)).andReturn().getResponse().getStatus();
        var first=pool.submit(accept);
        var second=pool.submit(accept);
        assertEquals(Set.of(200,410),Set.of(first.get(),second.get()));
      } finally { pool.shutdownNow(); }
      assertEquals("MEMBER",app.call(post(path+"/preview"),proof,200).path("identity").asText());
      assertEquals(2,app.call(get(SPACES+"/"+team+"/members"),null,200).size());
      assertEquals(0,app.call(get("/api/me/invitations"),null,200).size());
    }
  }

  @Test
  void lifecycle(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      String owner = register("julian","Julian");
      team = create("海岸线制作团队");
      String other = create("城市影像工作室");
      project(other,"咖啡品牌广告",false);
      project(team,"下一站，夏天",true);
      var writer = invite("chen","编剧");
      register("chen","陈悦");
      respond(writer,"reject",200);
      respond(writer,"accept",410);
      String editor = register("liran","李然");
      String personal = app.call(get(STATE),null,200).path("workspaceId").asText();
      project(personal,"周末城市露营",false);
      as("julian");
      writer = invite("chen","编剧");
      var cut = invite("liran","剪辑师");
      String base = SPACES+"/"+team;
      app.call(post(base+"/leave"),null,403);
      as("chen");
      respond(cut,"accept",403);
      respond(writer,"accept",200);
      as("liran");
      assertEquals(1,app.call(get("/api/me/invitations"),null,200).size());
      app.call(post("/api/invitations/"+cut.get("id").asText()+"/accept"),Map.of(),403);
      respond(cut,"accept",200);
      respond(cut,"accept",410);
      app.call(get(STATE).header(HEADER,other),null,403);
      project(team,"城市的一天",false);
      assertEquals(editor,state(team).at("/projects/1/creatorId").asText());
      var bad = state(team);
      bad.withArray("projects").addObject().put("id","bad").put("name","越权").put("leaderId",owner);
      app.call(put(STATE).header(HEADER,team),bad,400);
      var change = Map.of("role","ADMIN","job","导演");
      app.call(patch(base+"/members/"+owner),change,403);
      app.call(patch(base+"/members/"+editor),change,403);
      String feed = "/api/frame/reviews/"+team+"/summer";
      app.call(post(feed),Map.of("action","post","team",true,"text","内部初剪"),200);
      as("julian");
      app.call(patch(base+"/members/"+editor),change,200);
      assertEquals("导演",app.call(get(feed),null,200).at("/comments/0/job").asText());
      as("liran");
      app.call(delete(base+"/members/"+owner),null,403);
      app.call(post(base+"/invitations"), Map.of("email","other@example.org",
          "assignment",change),403);
      app.call(patch(base),Map.of("name","越权"),403);
      String customer = register("wang","王明");
      app.call(get(feed),null,403);
      as("julian");
      var assignment = state(team);
      assignment.withArray("projects").addObject().put("id","bad").put("name","跨空间")
          .put("leaderId",customer);
      app.call(put(STATE).header(HEADER,team),assignment,400);
      app.call(get(STATE).header(HEADER,team).header("X-Actor",customer),null,401);
      app.call(post(feed),Map.of("action","grant","username","wang","job","客户"),200);
      var expired = invite("wang","其他");
      var repo = context.getBean(WorkspaceInvitations.class);
      var row = repo.findById(expired.path("id").asText()).orElseThrow();
      row.expiresAt = LocalDateTime.now().minusDays(1);
      repo.saveAndFlush(row);
      var cancelled = invite("wang","其他");
      var path = base+"/invitations/"+cancelled.path("id").asText();
      var renewed = app.call(post(path+"/renew"),null,200);
      as("wang");
      respond(cancelled,"accept",403);
      as("julian");
      app.call(delete(path),null,200);
      as("wang");
      assertEquals("EXPIRED",app.call(post("/api/invitations/"+expired.path("id").asText()+"/preview"),
          Map.of("token",expired.path("token").asText()),200).path("status").asText());
      assertEquals("REVOKED",app.call(post("/api/invitations/"+renewed.path("id").asText()+"/preview"),
          Map.of("token",renewed.path("token").asText()),200).path("status").asText());
      app.call(post("/api/invitations/"+cancelled.path("id").asText()+"/preview"),
          Map.of("token",cancelled.path("token").asText()),404);
      respond(expired,"accept",410);
      respond(renewed,"accept",410);
      app.call(get(STATE).header(HEADER,team),null,403);
      assertTrue(app.call(get(feed),null,200).get("comments").isEmpty());
      app.call(get(feed+"/board"),null,200);
      as("julian");
      app.call(delete(base+"/members/"+editor),null,200);
      as("liran");
      app.call(get(feed),null,403);
      app.call(get(STATE).header(HEADER,team),null,403);
      app.call(get("/api/frame/assets").header(HEADER,team),null,403);
      assertEquals("周末城市露营",state(personal).at("/projects/0/name").asText());
      as("chen");
      app.call(post(base+"/leave"),null,200);
    }
    try (var context = app.open(root,"validate")) {
      app.call(post("/api/auth/login"),Map.of("username","julian","password","isolated-4d1-test"),200);
      assertEquals(2,state(team).path("projects").size());
      assertEquals("李然",state(team).at("/docs/0/comments/0/name").asText());
      assertEquals(3,app.call(get(SPACES),null,200).size());
    }
  }

  @Test
  void projectAssignmentsAndRevocation(@TempDir Path root) throws Exception {
    try (var context = app.open(root)) {
      String owner = register("julian","Julian");
      team = create("协作测试");
      project(team,"夏天",true);
      var cut = invite("liran","剪辑师");
      var review = invite("chen","编剧");
      String editor = register("liran","李然");
      respond(cut,"accept",200);
      String reviewer = register("chen","陈悦");
      respond(review,"accept",200);
      var data = state(team);
      ((ObjectNode)data.at("/docs/0")).put("name","不能修改");
      app.call(put(STATE).header(HEADER,team),data,403);
      data = state(team);
      data.putArray("docs");
      app.call(put(STATE).header(HEADER,team),data,403);
      data = state(team);
      ((ObjectNode)data.at("/projects/0")).put("leaderId",reviewer);
      app.call(put(STATE).header(HEADER,team),data,403);
      as("julian");
      data = state(team);
      var project = (ObjectNode)data.at("/projects/0");
      project.withArray("participantIds").add(editor);
      project.putArray("approverIds").add(reviewer);
      app.call(put(STATE).header(HEADER,team),data,200);
      as("liran");
      data = state(team);
      ((ObjectNode)data.at("/docs/0")).put("name","初剪").put("status","审阅中");
      app.call(put(STATE).header(HEADER,team),data,200);
      data = state(team);
      ((ObjectNode)data.at("/docs/0")).put("status","已完成");
      app.call(put(STATE).header(HEADER,team),data,403);
      as("chen");
      ((ObjectNode)data.at("/docs/0/shots/0")).put("sec",12);
      app.call(put(STATE).header(HEADER,team),data,403);
      data = state(team);
      ((ObjectNode)data.at("/docs/0")).put("status","已完成");
      app.call(put(STATE).header(HEADER,team),data,200);
      as("julian");
      data = state(team);
      assertEquals("已完成",data.at("/docs/0/status").asText());
      ((ObjectNode)data.at("/projects/0")).put("leaderId",editor);
      app.call(put(STATE).header(HEADER,team),data,200);
      app.call(delete(SPACES+"/"+team+"/members/"+editor),null,200);
      assertEquals(owner,state(team).at("/projects/0/leaderId").asText());
      app.call(delete(SPACES+"/"+team+"/members/"+reviewer),null,200);
      assertTrue(state(team).at("/projects/0/approverIds").isEmpty());
      as("liran");
      app.call(get(STATE).header(HEADER,team),null,403);
    }
  }
}
