package com.videoworkflow;
import com.videoworkflow.enums.*;
import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.repository.RetrospectiveRepository;
import com.videoworkflow.repository.MemberRepository;
import com.videoworkflow.repository.TopicRepository;


import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.*;
import org.springframework.mock.web.*;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.boot.web.servlet.context.AnnotationConfigServletWebApplicationContext;

/** Full controller/security/JPA pipeline, closed and reopened on an isolated file DB. No socket. */
class PersistenceIntegrationTest {
  ObjectMapper json = new ObjectMapper();
  MockMvc mvc;
  MockHttpSession session;
  AnnotationConfigServletWebApplicationContext open(Path root) { return open(root, "update"); }
  AnnotationConfigServletWebApplicationContext open(Path root, String ddl) {
    SpringApplication app = new SpringApplication(WorkflowApplication.class);
    app.setApplicationContextFactory(ApplicationContextFactory.ofContextClass(AnnotationConfigServletWebApplicationContext.class));
    app.addInitializers(context -> ((AnnotationConfigServletWebApplicationContext) context).setServletContext(new MockServletContext()));
    var context = (AnnotationConfigServletWebApplicationContext) app.run(
        "--spring.datasource.url=jdbc:h2:file:" + root.resolve("database") + ";MODE=MySQL;DB_CLOSE_ON_EXIT=FALSE",
        "--spring.jpa.hibernate.ddl-auto=" + ddl,
        "--app.upload-dir=" + root.resolve("uploads"),
        "--app.ai.images=false", "--spring.main.banner-mode=off", "--logging.level.root=WARN");
    mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    session = null;
    return context;
  }
  JsonNode call(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
    if (session != null) request.session(session);
    request.with(csrf());
    if (body != null) request.contentType("application/json").content(json.writeValueAsString(body));
    var result = mvc.perform(request).andReturn();
    assertEquals(expected, result.getResponse().getStatus(), result.getResponse().getContentAsString());
    session = (MockHttpSession) result.getRequest().getSession(false);
    String value = result.getResponse().getContentAsString();
    return value.isBlank() ? json.createObjectNode() : json.readTree(value);
  }
  @Test
  void roundOneOfflineMigrationAndConfirmedPlansSurviveRestart() throws Exception {
    Path originalRoot=Files.createTempDirectory("round1-original-");String legacy;
    try(var context=open(originalRoot)){
      call(post("/api/auth/register"),Map.of("username","roundone","displayName","负责人","password","test-only-password"),201);
      String topic=call(post("/api/topics"),Map.of("title","历史保留","description","原正文","audience","原受众","platform","其他"),201).get("id").asText();
      legacy=call(post("/api/topics/"+topic+"/promote"),null,200).get("id").asText();
    }
    Map<String,List<String>> before;
    try(var c=java.sql.DriverManager.getConnection("jdbc:h2:file:"+originalRoot.resolve("database")+";IFEXISTS=TRUE;MODE=MySQL","sa","")){
      c.createStatement().execute("alter table content_projects drop column project_type");
      c.createStatement().execute("alter table content_projects drop column due_date");before=legacyRows(c);
    }
    Files.createDirectories(originalRoot.resolve("uploads"));Files.writeString(originalRoot.resolve("uploads/retained.txt"),"original attachment");
    byte[] original=Files.readAllBytes(originalRoot.resolve("database.mv.db"));
    Path backup=originalRoot.resolveSibling(originalRoot.getFileName()+"-backup"),copy=originalRoot.resolveSibling(originalRoot.getFileName()+"-restore");
    String tool=Path.of("../tests/workflow.py").toAbsolutePath().toString();
    for(String[] command:new String[][]{
      {"python3",tool,"backup","--db",originalRoot.resolve("database").toString(),"--uploads",originalRoot.resolve("uploads").toString(),"--destination",backup.toString()},
      {"python3",tool,"restore","--source",backup.toString(),"--destination",copy.toString()}}){
      var process=new ProcessBuilder(command).redirectErrorStream(true).start();assertTrue(process.waitFor(30,java.util.concurrent.TimeUnit.SECONDS));assertEquals(0,process.exitValue(),new String(process.getInputStream().readAllBytes()));
    }
    try(var c=java.sql.DriverManager.getConnection("jdbc:h2:file:"+copy.resolve("database")+";IFEXISTS=TRUE;MODE=MySQL","sa","")){
      String sql=Files.readString(Path.of("../database/migrations/legacy/round1/h2.sql")).replaceAll("(?m)^--.*$","");
      for(var query:sql.split(";"))if(!query.isBlank())c.createStatement().execute(query);
      var after=legacyRows(c);
      for(var entry:before.entrySet()){
        if(!entry.getKey().equals("CONTENT_PROJECTS"))assertEquals(entry.getValue(),after.get(entry.getKey()),entry.getKey());
        else {
          var oldColumns=new ArrayList<String>();
          for(String row:after.get(entry.getKey())){
            var cells=new ObjectMapper().readValue(row,ArrayList.class);cells.remove(cells.size()-1);cells.remove(cells.size()-1);oldColumns.add(new ObjectMapper().writeValueAsString(cells));
          }
          Collections.sort(oldColumns);assertEquals(entry.getValue(),oldColumns,"all old project columns");
        }
      }
      try(var rows=c.createStatement().executeQuery("select id, title, project_type, due_date from content_projects")){
        assertTrue(rows.next());assertEquals(legacy,rows.getString("id"));assertEquals("历史保留",rows.getString("title"));assertNull(rows.getString("project_type"));assertNull(rows.getString("due_date"));assertFalse(rows.next());
      }
    }
    Map<String,String> ids=new HashMap<>(), confirmed=new HashMap<>();
    try(var context=open(copy,"validate")){
      call(post("/api/auth/login"),Map.of("username","roundone","password","test-only-password"),200);
      assertEquals("历史保留",call(get("/api/projects/"+legacy),null,200).get("title").asText());
      var fixture=new CreationIntegrationTest();
      for(String type:List.of("PERSONAL","TEAM")){
        String id=call(post("/api/projects/start"),Map.of("title",type,"description","","audience","","platform","其他","projectType",type,"dueDate","2026-12-31"),201).get("id").asText();ids.put(type,id);
        String prefix="/api/projects/"+id;
        call(put(prefix+"/creation-brief"),Map.of("expectedRevision",0,"brief",fixture.brief()),200);
        String plan=call(post(prefix+"/plans"),Map.of("briefRevision",1,"plan",fixture.plan()),201).get("id").asText();
        call(post(prefix+"/plans/"+plan+"/feedback"),Map.of("content","保留意见"),200);
        call(post(prefix+"/plans/"+plan+"/approve"),Map.of("expectedHeadId",plan),200);confirmed.put(type,plan);
      }
      call(post("/api/auth/logout"),null,200);call(get("/api/projects"),null,401);
      call(post("/api/auth/register"),Map.of("username","outsider","displayName","无关成员","password","test-only-password"),201);
      assertEquals(0,call(get("/api/projects"),null,200).size());
      call(get("/api/projects/"+ids.get("TEAM")),null,404);
    }
    try(var context=open(copy,"validate")){
      call(post("/api/auth/login"),Map.of("username","roundone","password","test-only-password"),200);
      for(var entry:ids.entrySet()){
        String prefix="/api/projects/"+entry.getValue();var project=call(get(prefix),null,200);
        assertEquals(entry.getKey(),project.get("projectType").asText());assertEquals("2026-12-31",project.get("dueDate").asText());
        assertEquals(confirmed.get(entry.getKey()),call(get(prefix+"/creation-brief"),null,200).get("approvedPlanId").asText());
        assertEquals("保留意见",call(get(prefix+"/plans"),null,200).get(0).get("feedback").get(0).get("content").asText());
        assertEquals(0,call(get(prefix+"/publications"),null,200).size());
      }
    }
    assertArrayEquals(original,Files.readAllBytes(originalRoot.resolve("database.mv.db")));
    assertEquals("original attachment",Files.readString(copy.resolve("uploads/retained.txt")));
  }
  @Test
  void creationMigrationOnPairedBackupPreservesLegacyAndNewVersionsSurviveRestart() throws Exception {
    Path root=Files.createTempDirectory("creation-legacy-");String project;
    try(var context=open(root)) {
      call(post("/api/auth/register"),Map.of("username","creation_legacy","displayName","原负责人","password","test-only-password"),201);
      String topic=call(post("/api/topics"),Map.of("title","原项目","description","保留正文","audience","测试","platform","其他"),201).get("id").asText();
      project=call(post("/api/topics/"+topic+"/promote"),null,200).get("id").asText();
      call(post("/api/projects/"+project+"/scripts"),Map.of("title","原脚本","content","历史内容不能丢失","changeNote","保留","baseVersion",0),200);
    }
    String[] tables={"creation_briefs","creation_plans","plan_feedback","plan_asset_references","plan_task_sources","ai_jobs","tool_outputs","asset_scopes"};
    Map<String,List<String>> before;
    try(var c=java.sql.DriverManager.getConnection("jdbc:h2:file:"+root.resolve("database")+";IFEXISTS=TRUE;MODE=MySQL","sa","")) {
      for(var table:tables)c.createStatement().execute("drop table "+table);
      before=legacyRows(c);
    }
    Files.createDirectories(root.resolve("uploads"));Files.writeString(root.resolve("uploads/original"),"original attachment");
    byte[] original=Files.readAllBytes(root.resolve("database.mv.db"));
    Path backup=root.resolveSibling(root.getFileName()+"-backup"),copy=root.resolveSibling(root.getFileName()+"-copy");
    String tool=Path.of("../tests/workflow.py").toAbsolutePath().toString();
    for(String[] command:new String[][]{
      {"python3",tool,"backup","--db",root.resolve("database").toString(),"--uploads",root.resolve("uploads").toString(),"--destination",backup.toString()},
      {"python3",tool,"restore","--source",backup.toString(),"--destination",copy.toString()}}){
      var process=new ProcessBuilder(command).redirectErrorStream(true).start();assertTrue(process.waitFor(30,java.util.concurrent.TimeUnit.SECONDS));assertEquals(0,process.exitValue(),new String(process.getInputStream().readAllBytes()));
    }
    try(var c=java.sql.DriverManager.getConnection("jdbc:h2:file:"+copy.resolve("database")+";IFEXISTS=TRUE;MODE=MySQL","sa","")) {
      String sql=Files.readString(Path.of("../database/migrations/legacy/creation/h2.sql")).replaceAll("(?m)^--.*$","");
      for(var query:sql.split(";"))if(!query.isBlank())c.createStatement().execute(query);
      var after=legacyRows(c);for(var entry:before.entrySet())assertEquals(entry.getValue(),after.get(entry.getKey()),entry.getKey());
    }
    String planId;
    try(var context=open(copy,"validate")) {
      call(post("/api/auth/login"),Map.of("username","creation_legacy","password","test-only-password"),200);
      assertEquals("历史内容不能丢失",call(get("/api/projects/"+project+"/scripts"),null,200).get(0).get("content").asText());
      var fixture=new CreationIntegrationTest();
      call(put("/api/projects/"+project+"/creation-brief"),Map.of("expectedRevision",0,"brief",fixture.brief()),200);
      planId=call(post("/api/projects/"+project+"/plans"),Map.of("briefRevision",1,"plan",fixture.plan()),201).get("id").asText();
      var job=new com.videoworkflow.entity.AiJob();job.projectId=project;job.actorId="fixture";job.requestKey="interrupted";job.status="RUNNING";job.provider="disabled";job.model="fixture";job.inputSnapshot="{}";
      context.getBean(com.videoworkflow.repository.AiJobRepository.class).saveAndFlush(job);
    }
    try(var context=open(copy,"validate")) {
      call(post("/api/auth/login"),Map.of("username","creation_legacy","password","test-only-password"),200);
      assertEquals(planId,call(get("/api/projects/"+project+"/plans"),null,200).get(0).get("id").asText());
      var job=context.getBean(com.videoworkflow.repository.AiJobRepository.class).findAll().get(0);
      assertEquals("FAILED",job.status);assertTrue(job.message.contains("重启"));
    }
    assertArrayEquals(original,Files.readAllBytes(root.resolve("database.mv.db")));
    assertEquals("original attachment",Files.readString(copy.resolve("uploads/original")));
  }
  Map<String,List<String>> legacyRows(java.sql.Connection c) throws Exception {
    var result=new TreeMap<String,List<String>>();
    try(var tables=c.createStatement().executeQuery("select table_name from information_schema.tables where table_schema='PUBLIC'")) {
      while(tables.next()){
        String table=tables.getString(1);var rows=new ArrayList<String>();
        try(var data=c.createStatement().executeQuery("select * from "+table)) {
          while(data.next()){var row=new ArrayList<String>();for(int col=1;col<=data.getMetaData().getColumnCount();col++)row.add(data.getString(col));rows.add(new ObjectMapper().writeValueAsString(row));}
        }
        Collections.sort(rows);result.put(table,rows);
      }
    }
    return result;
  }
  @Test
  void phase4aMigratesOfflineBackupCopyAndPreservesOriginalData() throws Exception {
    Path root=Files.createTempDirectory("phase4a-legacy-");
    String owner,collaborator,project;
    try(var context=open(root)) {
      owner=call(post("/api/auth/register"),Map.of("username","legacy_owner","displayName","旧负责人","password","test-only-password"),201).get("id").asText();
      String topic=call(post("/api/topics"),Map.of("title","旧项目","description","保留","audience","测试","platform","视频号"),201).get("id").asText();
      project=call(post("/api/topics/"+topic+"/promote"),null,200).get("id").asText();
      collaborator=call(post("/api/auth/register"),Map.of("username","legacy_member","displayName","旧协作者","password","test-only-password"),201).get("id").asText();
      call(post("/api/auth/login"),Map.of("username","legacy_owner","password","test-only-password"),200);
      call(post("/api/projects/"+project+"/members"),Map.of("userId",collaborator),200);
    }
    String url="jdbc:h2:file:"+root.resolve("database")+";IFEXISTS=TRUE;MODE=MySQL";
    try(var c=java.sql.DriverManager.getConnection(url,"sa","")) {
      c.createStatement().execute("ALTER TABLE project_members DROP COLUMN project_role");
      c.createStatement().execute("ALTER TABLE project_members DROP COLUMN duties");
    }
    Files.createDirectories(root.resolve("uploads"));Files.writeString(root.resolve("uploads/fixture"),"unchanged attachment");
    byte[] original=Files.readAllBytes(root.resolve("database.mv.db"));
    Path backup=root.resolveSibling(root.getFileName()+"-backup"), restored=root.resolveSibling(root.getFileName()+"-copy");
    String tool=Path.of("../tests/workflow.py").toAbsolutePath().toString();
    for(String[] command:new String[][]{
      {"python3",tool,"backup","--db",root.resolve("database").toString(),"--uploads",root.resolve("uploads").toString(),"--destination",backup.toString()},
      {"python3",tool,"restore","--source",backup.toString(),"--destination",restored.toString()}}) {
      var process=new ProcessBuilder(command).redirectErrorStream(true).start();
      assertTrue(process.waitFor(30,java.util.concurrent.TimeUnit.SECONDS));
      assertEquals(0,process.exitValue(),new String(process.getInputStream().readAllBytes()));
    }
    try(var c=java.sql.DriverManager.getConnection("jdbc:h2:file:"+restored.resolve("database")+";IFEXISTS=TRUE;MODE=MySQL","sa","")) {
      String sql=Files.readString(Path.of("../database/migrations/legacy/phase4a/schema.sql")).replaceAll("(?m)^--.*$","");
      for(String q:sql.split(";"))if(!q.isBlank())c.createStatement().execute(q);
    }
    try(var context=open(restored,"validate")) {
      call(post("/api/auth/login"),Map.of("username","legacy_member","password","test-only-password"),200);
      assertEquals(owner,call(get("/api/projects/"+project),null,200).get("ownerId").asText());
      var rights=call(get("/api/projects/"+project+"/permissions"),null,200);
      assertTrue(rights.get("edit").asBoolean()); assertFalse(rights.get("manage").asBoolean());
      var member=context.getBean(MemberRepository.class).findByProjectId(project).get(0);
      assertEquals(ProjectRole.COLLABORATOR,member.projectRole);assertEquals("",member.duties);
      assertEquals(2,context.getBean(AccountRepository.class).count());
    }
    assertArrayEquals(original,Files.readAllBytes(root.resolve("database.mv.db")));
    assertEquals("unchanged attachment",Files.readString(restored.resolve("uploads/fixture")));
    System.out.println("4A offline backup/copy migration and validate passed: "+restored);
  }
  @Test
  void phase3SqlMatchesHibernateValidation() throws Exception {
    Path root=Files.createTempDirectory("phase3-schema-");
    try(var context=open(root)) {}
    String url="jdbc:h2:file:"+root.resolve("database")+";IFEXISTS=TRUE;MODE=MySQL";
    try(var c=java.sql.DriverManager.getConnection(url,"sa","")) {
      c.createStatement().execute("DROP TABLE retrospectives");
      c.createStatement().execute("ALTER TABLE topics DROP COLUMN source_project_id");
      c.createStatement().execute("ALTER TABLE topics DROP COLUMN source_publication_id");
      c.createStatement().execute("ALTER TABLE topics DROP COLUMN source_retrospective_id");
      for(String file:new String[]{"schema.sql"}) {
        String sql=Files.readString(Path.of("../database/migrations/legacy/phase3/"+file)).replaceAll("(?m)^--.*$","");
        for(String q:sql.split(";")) if(!q.isBlank()) c.createStatement().execute(q);
      }
    }
    try(var context=open(root,"validate")) {
      assertEquals(0,context.getBean(RetrospectiveRepository.class).count());
    }
  }
  @Test
  void completeVideoAndAttachmentsSurviveContextRestart() throws Exception {
    Path root = Files.createTempDirectory("frame-persistence-");
    String projectId, scriptId, taskId, assetId, versionId, planId, timelineId, retrospectiveId, derivedTopicId;
    String content = "FRAME-STORYBOARD/1\n[{\"scene\":\"街角\",\"visual\":\"远景\",\"audio\":\"环境音\",\"duration\":\"4\"}]";
    String retrospective = "【项目复盘】\n数据来源：隔离验收\n播放量：未记录\n下次行动：补拍特写";
    byte[] fixture = {0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,0,0,0,0};
    try (var context = open(root)) {
      String account = call(post("/api/auth/register"), Map.of("username","persistence_test","displayName","隔离验收","password","test-only-password"),201).get("id").asText();
      String topic = call(post("/api/topics"),Map.of("title","隔离持久化验收","description","验证完整流程","audience","测试","platform","视频号"),201).get("id").asText();
      projectId=call(post("/api/topics/"+topic+"/promote"),null,200).get("id").asText();
      String prefix="/api/projects/"+projectId;
      assertEquals("验证完整流程",call(get(prefix+"/brief"),null,200).get("description").asText());
      scriptId=call(post(prefix+"/scripts"),Map.of("title","分镜脚本","content",content,"changeNote","首次验收","baseVersion",0),200).get("id").asText();
      call(post(prefix+"/scripts/"+scriptId+"/confirm"),null,200);
      taskId=call(post(prefix+"/tasks"),Map.of("title","拍摄和剪辑","assigneeId",account,"dueDate","2026-12-01"),201).get("id").asText();
      call(patch(prefix+"/tasks/"+taskId+"/status"),Map.of("status","IN_PROGRESS"),200);
      call(patch(prefix+"/tasks/"+taskId+"/status"),Map.of("status","DONE"),200);
      assetId=call(multipart(prefix+"/assets").file(new MockMultipartFile("file","fixture.mp4","video/mp4",fixture)),null,200).get("id").asText();
      String document=json.writeValueAsString(Map.of("schemaVersion",1,"title","剪辑安排","frameRate",Map.of("numerator",24,"denominator",1),"clips",List.of(Map.of("clipId","C1","sceneId","S1","shotId","SH1","title","开场","track","V1","startFrame",0,"durationFrames",24,"sourceInFrame",0,"assetId",assetId))));
      timelineId=call(post(prefix+"/timelines"),Map.of("document",document),201).get("id").asText();
      versionId=call(post(prefix+"/versions"),Map.of("title","成片","assetId",assetId,"changeNote","验收"),200).get("id").asText();
      call(post(prefix+"/versions/"+versionId+"/submit"),null,200);
      call(post(prefix+"/versions/"+versionId+"/reviews"),Map.of("decision","APPROVED","comment","验收通过"),200);
      planId=call(post(prefix+"/publications"),Map.of("versionId",versionId,"platform","视频号","plannedAt","2026-12-01T12:00:00"),200).get("id").asText();
      call(post(prefix+"/publications/"+planId+"/publish"),Map.of("url","https://example.invalid/test-only"),200);
      call(post(prefix+"/discussions"),Map.of("content",retrospective),201);
      retrospectiveId=call(post(prefix+"/retrospectives"),Map.of("publicationId",planId,"observedAt",java.time.LocalDateTime.now().plusHours(1).toString(),"source","SIMULATED","basis","CUMULATIVE","views",0,"conclusion","模拟复盘","nextAction","补拍特写"),200).get("id").asText();
      derivedTopicId=call(post(prefix+"/retrospectives/"+retrospectiveId+"/topic"),Map.of("title","模拟衍生选题","description","复盘结论","audience","验收","platform","视频号"),200).get("id").asText();
      call(post(prefix+"/tasks"),Map.of("title","发布后不得编辑","assigneeId",account,"dueDate","2026-12-01"),409);
    }
    // Exercise the delivered offline paired backup tool, then reopen only the restored copy.
    Path backup = root.resolveSibling(root.getFileName() + "-backup");
    Path restored = root.resolveSibling(root.getFileName() + "-restored");
    String tool = Path.of("../tests/workflow.py").toAbsolutePath().toString();
    for (String[] command : new String[][] {
        {"python3", tool, "backup", "--db", root.resolve("database").toString(), "--uploads", root.resolve("uploads").toString(), "--destination", backup.toString()},
        {"python3", tool, "restore", "--source", backup.toString(), "--destination", restored.toString()}}) {
      Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
      try {
        assertTrue(process.waitFor(30, java.util.concurrent.TimeUnit.SECONDS), "Backup/restore timed out");
        String output = new String(process.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        System.out.println(output);
        assertEquals(0, process.exitValue(), "Backup/restore failed: " + output);
      } finally { if (process.isAlive()) process.destroyForcibly(); }
    }
    System.out.println("Paired backup restore verified in copy: " + restored);
    try (var context = open(restored)) {
      call(post("/api/auth/login"),Map.of("username","persistence_test","password","test-only-password"),200);
      String prefix="/api/projects/"+projectId;
      assertEquals("PUBLISHED",call(get(prefix),null,200).get("stage").asText());
      assertEquals(projectId,call(get("/api/projects"),null,200).get(0).get("id").asText());
      assertEquals(scriptId,call(get(prefix+"/scripts"),null,200).get(0).get("id").asText());
      assertEquals(content,call(get(prefix+"/scripts"),null,200).get(0).get("content").asText());
      assertEquals("DONE",call(get(prefix+"/tasks"),null,200).get(0).get("status").asText());
      assertEquals(assetId,call(get(prefix+"/assets"),null,200).get(0).get("id").asText());
      assertEquals("APPROVED",call(get(prefix+"/versions"),null,200).get(0).get("status").asText());
      assertEquals("PUBLISHED",call(get(prefix+"/publications"),null,200).get(0).get("status").asText());
      assertEquals(timelineId,call(get(prefix+"/timelines"),null,200).get(0).get("id").asText());
      assertEquals(retrospective,call(get(prefix+"/discussions"),null,200).get("items").get(0).get("content").asText());
      assertEquals(retrospectiveId,call(get(prefix+"/retrospectives"),null,200).get(0).get("id").asText());
      assertEquals(derivedTopicId,call(get(prefix+"/retrospectives"),null,200).get(0).get("topicId").asText());
      assertEquals(retrospectiveId,context.getBean(TopicRepository.class).findById(derivedTopicId).get().sourceRetrospectiveId);
      var download=mvc.perform(get("/api/assets/"+assetId+"/file").session(session)).andReturn().getResponse();
      assertEquals(200,download.getStatus());assertArrayEquals(fixture,download.getContentAsByteArray());
    }
  }
}
