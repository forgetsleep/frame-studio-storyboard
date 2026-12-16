package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;

class FrameMediaTest {
  private final PersistenceIntegrationTest server = new PersistenceIntegrationTest();
  private static final String BASE = "/api/frame/";
  private static final String TREE = BASE+"workspace";
  private static final String FILES = BASE+"assets";
  private static final String VERSIONS = BASE+"documents/board/versions";
  private String space;

  private ObjectNode read() throws Exception {
    return (ObjectNode)server.call(get(TREE),null,200);
  }

  private String upload(String type,byte[] bytes) throws Exception {
    var file = new MockMultipartFile("file","../example",type,bytes);
    return server.call(multipart(FILES).file(file).param("workspaceId",space),null,200).get("key").asText();
  }

  private String url(String key) { return FILES+"/"+key.substring(6)+"/content"; }

  private Map<String,String> account(String name) {
    return Map.of("username",name,"password","integration-only","displayName","作者");
  }

  @Test
  void mediaRestartAndIsolation(@TempDir Path root) throws Exception {
    String audio,scene,preview,image;
    var sound = new java.io.ByteArrayOutputStream();
    var format = new javax.sound.sampled.AudioFormat(8000,16,1,true,false);
    var pcm = new java.io.ByteArrayInputStream(new byte[128000]);
    javax.sound.sampled.AudioSystem.write(new javax.sound.sampled.AudioInputStream(pcm,format,64000),
        javax.sound.sampled.AudioFileFormat.Type.WAVE,sound);
    byte[] wav = sound.toByteArray();
    var png = new java.io.ByteArrayOutputStream();
    javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(20,20,1),"png",png);
    try (var app = server.open(root)) {
      server.call(post("/api/auth/register"),account("author"),201);
      space = read().get("workspaceId").asText();
      var invalid = new MockMultipartFile("file","fake.png","image/png",wav);
      server.call(multipart(FILES).file(invalid).param("workspaceId",space),null,400);
      image = upload("image/png",png.toByteArray());
      preview = upload("image/png",png.toByteArray());
      audio = upload("audio/wav",wav);
      scene = upload("application/json",("""
          {"schemaVersion":1,"width":1280,"height":720,"layers":[
          {"kind":"图片","key":"%s"},{"kind":"文字","text":"字幕"},{"kind":"箭头"}]}
          """).formatted(image).getBytes(java.nio.charset.StandardCharsets.UTF_8));
      var state = read();
      var prefs = (ObjectNode)state.get("preferences");
      prefs.putObject("scenes").put(preview,scene);
      prefs.putObject("sources").putArray(preview).add(image);
      state.putArray("projects").addObject().put("id","p").put("name","短片");
      var docs = state.putArray("docs");
      docs.addObject().put("id","script").put("name","脚本").put("parent","p").put("type","脚本")
          .put("body","开场").putArray("shots");
      var board = docs.addObject().put("id","board").put("name","分镜").put("parent","p")
          .put("type","分镜").put("version",1);
      var shots = board.putArray("shots");
      var first = shots.addObject().put("id","x").put("sec",3).put("rev",1).put("locked",true);
      first.putArray("images").add(image).add(preview);
      var notes = first.putArray("comments");
      notes.addObject().put("text","时间点").put("id","n").put("offset",1.235).put("done",true);
      notes.addObject().put("text","回复").put("id","r").put("parent","n");
      shots.addObject().put("id","y").put("sec",2);
      shots.add(shots.remove(0));
      board.putArray("tracks").addObject().put("key",audio).put("id","t").put("volume",61)
          .put("trim",1).put("end",6).put("duration",8).put("start",0).put("fadeIn",1).put("fadeOut",2);
      server.call(put(TREE),state,200);
      server.call(put(TREE),state,409);
      state = read();
      assertEquals("画布",state.at("/docs/1/shots/1/imageHistory/1/source").asText());
      ((ObjectNode)state.at("/docs/1/shots/1")).put("rev",0);
      server.call(put(TREE),state,409);
      var save = Map.of("revision",1,"workspaceId",space,"note","首版");
      server.call(post(VERSIONS),save,200);
      server.call(post(VERSIONS),save,409);
      state = read();
      ((ObjectNode)state.at("/docs/1/shots/1")).put("title","修改");
      ((ObjectNode)state.at("/preferences/catalog").get(image)).put("trash",true);
      server.call(put(TREE),state,200);
      for (int invalidVersion : java.util.List.of(0, 2, 3)) {
        server.call(post(VERSIONS), Map.of("revision",3,"workspaceId",space,"restore",invalidVersion),400);
      }
      assertEquals(1,server.call(get(VERSIONS),null,200).size());
      var restore = Map.of("revision",3,"workspaceId",space,"restore",1);
      server.call(post(VERSIONS), restore, 200);
      server.call(post(VERSIONS), restore, 409);
      var snapshots = server.call(get(VERSIONS),null,200);
      assertEquals(1, snapshots.at("/0/restoredFrom").asInt());
      assertEquals(2, snapshots.at("/0/backupVersion").asInt());
      assertEquals("修改", snapshots.at("/1/data/shots/1/title").asText());
      assertFalse(read().at("/docs/1/shots/1").has("title"));
      assertEquals(3,server.call(get(VERSIONS),null,200).size());
      server.call(post("/api/auth/logout"),null,200);
      server.mvc.perform(get(url(image))).andExpect(status().isUnauthorized());
      server.call(post("/api/auth/register"),account("other"),201);
      server.call(get(url(audio)),null,404);
      server.call(put(TREE),state,403);
      server.call(post(VERSIONS),save,403);
      assertTrue(server.call(get(VERSIONS),null,200).isEmpty());
      var other = read();
      ((ObjectNode)other.get("preferences")).put("key",audio);
      server.call(put(TREE),other,404);
    }
    try (var app = server.open(root,"validate")) {
      server.call(post("/api/auth/login"),account("author"),200);
      var state = read();
      assertTrue(state.at("/preferences/catalog").get(image).get("trash").asBoolean());
      assertEquals(61,state.at("/docs/1/tracks/0/volume").asInt());
      assertEquals("x",state.at("/docs/1/shots/1/id").asText());
      assertEquals(1.235,state.at("/docs/1/shots/1/comments/0/offset").asDouble());
      assertTrue(state.at("/docs/1/shots/1/comments/0/done").asBoolean());
      assertEquals("n",state.at("/docs/1/shots/1/comments/1/parent").asText());
      assertEquals(3,server.call(get(VERSIONS),null,200).size());
      assertEquals(3,server.call(get(url(scene)),null,200).path("layers").size());
      server.mvc.perform(get(url(audio)).session(server.session).header("Range","bytes=4-9"))
          .andExpect(status().isPartialContent()).andExpect(content().bytes(Arrays.copyOfRange(wav,4,10)));
      server.mvc.perform(get(url(preview)).session(server.session))
          .andExpect(status().isOk()).andExpect(content().bytes(png.toByteArray()));
      assertFalse(server.call(get(FILES+"/"+image.substring(6)+"/references"),null,200).isEmpty());
      Files.delete(root.resolve("uploads").resolve(scene.substring(6)));
      server.call(get(url(scene)),null,404);
      server.call(post(VERSIONS),Map.of("revision",4,"workspaceId",space,"restore",1),409);
      assertEquals(3,server.call(get(VERSIONS),null,200).size());
      assertEquals(4,read().get("revision").asLong());
    }
  }

  @Test
  void migratePopulatedV1(@TempDir Path root) throws Exception {
    String url = "jdbc:h2:file:"+root.resolve("database")+";MODE=MySQL";
    try (var db = java.sql.DriverManager.getConnection(url,"sa",""); var st = db.createStatement()) {
      for (var sql : Files.readString(Path.of("../database/migrations/V1__H2.sql")).split(";"))
        if (!sql.isBlank()) st.execute(sql);
      st.execute("insert into accounts values ('a',now(),'作者','hash','MANAGER','old')");
      st.execute("insert into frame_workspaces values ('w',now(),'{}',7,'a')");
      st.execute("insert into frame_projects values ('p',now(),'p','{}',0,now(),null,null,false,'片名','w',null)");
      st.execute("insert into frame_documents (id,created_at,client_id,content,sort_index,updated_at,kind,name,project_id,workspace_id) values ('d',now(),'d','{}',0,now(),'分镜','稿','p','w')");
      st.execute("insert into frame_shots (id,created_at,client_id,content,sort_index,updated_at,duration,document_id,workspace_id) values ('s',now(),'s','{}',0,now(),3,'d','w')");
      for (var sql : Files.readString(Path.of("../database/migrations/h2/V2__frame_media.sql")).split(";"))
        if (!sql.isBlank()) st.execute(sql);
      var rows = st.executeQuery("""
          select revision, p.name, d.name, s.duration from frame_workspaces w
          join frame_projects p on w.id=p.workspace_id join frame_documents d on p.id=d.project_id
          join frame_shots s on d.id=s.document_id
          """);
      assertTrue(rows.next());
      assertEquals(7,rows.getLong(1));
      assertEquals("片名",rows.getString(2));
      assertEquals("稿",rows.getString(3));
      assertEquals(3,rows.getInt(4));
      for (var sql : Files.readString(Path.of("../database/migrations/h2/V3__reviews.sql")).split(";"))
        if (!sql.isBlank()) st.execute(sql);
    }
    try (var app = server.open(root)) {
      var jdbc = app.getBean(org.springframework.jdbc.core.JdbcTemplate.class);
      assertEquals("a", jdbc.queryForObject("select leader_id from frame_projects where id='p'", String.class));
      assertEquals("a", jdbc.queryForObject(
          "select account_id from frame_project_members where project_id='p'", String.class));
      server.call(post("/api/auth/register"), account("teamowner"), 201);
      server.call(post("/api/workspaces"), Map.of("name","升级后团队"), 200);
      assertEquals(7, jdbc.queryForObject("select revision from frame_workspaces where id='w'", Integer.class));
    }
  }
}
