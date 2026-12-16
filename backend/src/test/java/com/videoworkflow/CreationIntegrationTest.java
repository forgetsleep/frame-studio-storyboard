package com.videoworkflow;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.fasterxml.jackson.databind.*;
import com.videoworkflow.enums.*;
import com.videoworkflow.provider.*;
import com.videoworkflow.entity.AiJob;
import com.videoworkflow.repository.AiJobRepository;
import com.videoworkflow.service.AiJobService;
import com.videoworkflow.repository.*;
import com.videoworkflow.entity.Account;
import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.entity.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import java.util.*;
import java.util.concurrent.*;
@SpringBootTest(properties={"app.upload-dir=target/studio-test-uploads","spring.datasource.url=jdbc:h2:mem:creationtest;DB_CLOSE_DELAY=-1","spring.jpa.hibernate.ddl-auto=create-drop"})
@AutoConfigureMockMvc
class CreationIntegrationTest {
 @Autowired MockMvc mvc; @Autowired ObjectMapper json;
 @Autowired AccountRepository accounts; @Autowired ProjectRepository projects; @Autowired MemberRepository members;
 @Autowired CreationPlanRepository plans; @Autowired AiJobRepository jobs; @Autowired AiJobService ai;
 @MockitoBean AiProvider provider;
 String path;Project project;Account owner;
 @BeforeEach void setup(){
 reset(provider);when(provider.name()).thenReturn("isolated-test");when(provider.model()).thenReturn("fixture-no-real-call");
 for(String name:List.of("creator","collaborator","visitor","unrelated"))if(accounts.findByUsername(name).isEmpty()){var a=new Account();a.username=name;a.displayName=name;a.passwordHash="unused";a.role=Role.MEMBER;accounts.saveAndFlush(a);}
 owner=accounts.findByUsername("creator").orElseThrow();project=new Project();project.title="创作";project.topicId=UUID.randomUUID().toString();project.owner=owner.displayName;project.ownerId=owner.id;project.platform="其他";projects.saveAndFlush(project);
 for(String name:List.of("collaborator","visitor")){var m=new ProjectMember();m.projectId=project.id;m.userId=accounts.findByUsername(name).orElseThrow().id;m.projectRole=name.equals("visitor")?ProjectRole.VIEWER:ProjectRole.COLLABORATOR;members.saveAndFlush(m);}
 path="/api/projects/"+project.id;
 }
 Map<String,Object> brief(){return Map.ofEntries(Map.entry("theme","桌面收纳"),Map.entry("platform","其他"),Map.entry("audience","小团队"),Map.entry("objective","分享技巧"),Map.entry("durationSeconds",30),Map.entry("style","自然"),Map.entry("teamSize",2),Map.entry("shootingConditions","手机室内"),Map.entry("budget","100元"),Map.entry("requirements","无"),Map.entry("referenceAssetIds",List.of()));}
 Map<String,Object> plan(){return Map.of("titles",List.of("桌面整理"),"positioning","教程","hook","三步整理","advice","自然拍摄","script","先整理桌面，再展示结果。","shots",List.of(Map.of("id","shot_1","order",1,"visual","桌面","framing","中景","spoken","一起整理","subtitle","第一步","durationSeconds",10)),"assetNeeds",List.of(Map.of("description","桌面画面","status","TO_SHOOT")),"productionAdvice","固定机位");}
 JsonNode call(MockHttpServletRequestBuilder request,Object body,int status)throws Exception{return call(request,body,status,"creator");}
 JsonNode call(MockHttpServletRequestBuilder request,Object body,int status,String user)throws Exception{
 request.with(user(user)).with(csrf());if(body!=null)request.contentType("application/json").content(json.writeValueAsString(body));
 var r=mvc.perform(request).andExpect(status().is(status)).andReturn().getResponse();String text=r.getContentAsString();return text.isBlank()?json.createObjectNode():json.readTree(text);
 }
 void saveBrief()throws Exception{call(put(path+"/creation-brief"),Map.of("expectedRevision",0,"brief",brief()),200);}
 Map<String,Object> generation(String key,String head,String base,List<String> feedback){var data=new HashMap<String,Object>();data.put("requestKey",key);data.put("briefRevision",1);data.put("expectedHeadId",head);data.put("basePlanId",base);data.put("feedbackIds",feedback);data.put("consent",true);return data;}
 JsonNode await(String id,String status)throws Exception{
 long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);JsonNode job=null;
 while(System.nanoTime()<end){job=call(get("/api/ai/jobs/"+id),null,200);if(job.get("status").asText().equals(status))return job;Thread.sleep(20);}
 fail("AI job did not reach "+status+": "+job);return null;
 }
 @Test void studioPersonalDelivery() throws Exception {
   deliverStudioProject(false);
 }

 @Test void studioTeamRevision() throws Exception {
   deliverStudioProject(true);
 }

 // This tests the HTTP contract. MediaRecorder and actual playback need a browser.
 void deliverStudioProject(boolean team) throws Exception {
   var projectInput = Map.of("brief", brief(), "projectType", team ? "TEAM" : "PERSONAL");
   String root = "/api/projects/" + call(post("/api/studio"), projectInput, 201).path("id").asText();
   String editor = team ? "collaborator" : "creator";
   String editorId = accounts.findByUsername(editor).orElseThrow().id;
   if (team) call(post(root + "/members"), Map.of("userId", editorId), 200);
   String first = call(post(root + "/plans"), Map.of("briefRevision", 1, "plan", plan()), 201).path("id").asText();
   var revised = new HashMap<>(plan());
   revised.put("hook", "整理前后对照");
   String second = call(post(root + "/plans"), Map.of("briefRevision", 1, "basePlanId", first,
       "expectedHeadId", first, "plan", revised), 201, editor).path("id").asText();
   String uri = root + "/plans/" + second;
   var approved = call(post(uri + "/approve"), Map.of("expectedHeadId", second,
       "expectedBriefRevision", 1), 200);
   assertEquals(2, call(get(root + "/plans"), null, 200).size());
   call(post(uri + "/production-tasks"), Map.of("assigneeId", editorId, "dueDate", "2027-01-01"), 200);
   for (var task : call(get(root + "/tasks"), null, 200)) {
     String statusPath = root + "/tasks/" + task.path("id").asText() + "/status";
     for (String status : List.of("IN_PROGRESS", "DONE"))
       call(patch(statusPath), Map.of("status", status), 200, editor);
   }
   String latest = "";
   for (int n = 1; n <= (team ? 2 : 1); n++) {
     byte[] sample = {0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,(byte)n};
     var file = new org.springframework.mock.web.MockMultipartFile("file", "test.mp4", "video/mp4", sample);
     String asset = call(multipart(root + "/assets").file(file), null, 200, editor).path("id").asText();
     if (n == 1) call(put(uri + "/shots/shot_1/media"), Map.of("assetId", asset), 200, editor);
     latest = call(post(root + "/versions"), Map.of("title", "成片", "changeNote", "字幕修订",
         "assetId", asset, "expectedLatestVersionId", latest,
         "expectedScriptId", approved.path("scriptId").asText()), 200, editor).path("id").asText();
     String version = root + "/versions/" + latest;
     call(post(version + "/submit"), null, 200, editor);
     boolean reject = team && n == 1;
     call(post(version + "/reviews"), Map.of("decision", reject ? "CHANGES_REQUESTED" : "APPROVED",
         "comment", reject ? "修正字幕" : "确认通过"), 200);
   }
   assertEquals("READY_TO_PUBLISH", call(get(root), null, 200).path("stage").asText());
   assertEquals(team ? 2 : 1, call(get(root + "/versions"), null, 200).size());
   if (!team) {
     String pub = call(post(root + "/publications"), Map.of("versionId", latest,
         "platform", "其他", "plannedAt", "2027-01-01T12:00"), 200).path("id").asText();
     call(post(root + "/publications/" + pub + "/publish"), Map.of("url", "https://example.org/test"), 200);
     call(post(root + "/retrospectives"), Map.of("publicationId", pub, "observedAt", "2027-01-02T12:00",
         "basis", "CUMULATIVE", "source", "SIMULATED", "conclusion", "开场有效", "nextAction", "增加对照镜头"), 200);
     assertEquals(1, call(get(root + "/retrospectives"), null, 200).size());
   }
 }
 @Test void studioCreatesBriefAndAssignsOwnerAtomically() throws Exception {
   String next = accounts.findByUsername("collaborator").orElseThrow().id;
   for (String type : List.of("PERSONAL", "TEAM")) {
     var created = call(post("/api/studio"), Map.of("brief", brief(), "projectType", type, "ownerId", next), 201);
     assertEquals(type.equals("TEAM") ? next : owner.id, created.path("ownerId").asText());
     String id = created.path("id").asText();
     assertEquals(30, call(get("/api/projects/"+id+"/creation-brief"), null, 200)
         .path("brief").path("durationSeconds").asInt());
     var list = call(get("/api/studio"), null, 200);
     var summary = list.findParents("project").stream()
         .filter(row -> row.path("project").path("id").asText().equals(id)).findFirst().orElseThrow();
     assertTrue(summary.path("hasBrief").asBoolean());
     assertEquals(type.equals("PERSONAL"), summary.path("manage").asBoolean());
     assertTrue(summary.path("edit").asBoolean());
   }
   long count = projects.count();
   call(post("/api/studio"), Map.of("brief", brief(), "projectType", "TEAM", "ownerId", "missing"), 404);
   assertEquals(count, projects.count());
 }
 @Test void projectIdentityIsExplicitAndRequirementsMayBeProgressive()throws Exception{
  for(String type:List.of("PERSONAL","TEAM")){
   var input=new HashMap<String,Object>();input.put("title","项目类型"+type);input.put("description","");input.put("audience","");input.put("platform","其他");input.put("projectType",type);input.put("dueDate","2026-12-31");
   var created=call(post("/api/projects/start"),input,201);String id=created.get("id").asText();
   assertEquals(owner.id,created.get("ownerId").asText());
   assertEquals(type,call(get("/api/projects/"+id),null,200).get("projectType").asText());
   assertEquals("2026-12-31",call(get("/api/projects/"+id),null,200).get("dueDate").asText());
   assertEquals(0,call(get("/api/projects/"+id+"/publications"),null,200).size());
   call(get("/api/projects/"+id),null,404,"unrelated");
  }
  var partial=new HashMap<String,Object>(brief());for(String key:List.of("audience","objective","style","shootingConditions","budget"))partial.put(key,"");
  call(put(path+"/creation-brief"),Map.of("expectedRevision",0,"brief",partial),200);
  assertEquals("",call(get(path+"/creation-brief"),null,200).get("brief").get("objective").asText());
  call(post("/api/projects/start"),Map.of("title","非法类型","description","","audience","","platform","其他","projectType","SWITCH"),400);
  assertNull(call(get(path),null,200).get("projectType").textValue());
 }
 @Test
 void planHasCreationTimeAndApprovalChecksTheBriefReadByTheReviewer() throws Exception {
   saveBrief();
   var first = call(post(path + "/plans"), Map.of("briefRevision", 1, "plan", plan()), 201);
   String id = first.get("id").asText();
   var history = call(get(path + "/plans"), null, 200);
   assertFalse(history.get(0).path("createdAt").asText().isBlank());
   var updated = new HashMap<>(brief());
   updated.put("objective", "改为家庭收纳");
   call(put(path + "/creation-brief"), Map.of("expectedRevision", 1, "brief", updated), 200);
   String approve = path + "/plans/" + id + "/approve";
   call(post(approve), Map.of("expectedHeadId", id, "expectedBriefRevision", 1), 409);
   assertNull(projects.findById(project.id).orElseThrow().confirmedScriptId);
   assertTrue(call(get(path + "/scripts"), null, 200).isEmpty());
   var approved = call(post(approve), Map.of("expectedHeadId", id, "expectedBriefRevision", 2), 200);
   assertEquals(history.get(0).path("createdAt"), approved.get("createdAt"));
   assertEquals(1, approved.get("briefRevision").asInt());
   assertEquals(id, call(get(path + "/creation-brief"), null, 200).get("approvedPlanId").asText());
 }

 @Test void aiFeedbackRevisionApprovalAssetsExportTasksAndOriginalDelivery()throws Exception{
 String created=call(post("/api/projects/start"),Map.of("title","桌面整理主题","description","三步整理","audience","小团队","platform","其他"),201).get("id").asText();
 project=projects.findById(created).orElseThrow();path="/api/projects/"+created;
 assertEquals(0,call(get(path+"/publications"),null,200).size());
 saveBrief();when(provider.generate(anyString(),anyString())).thenReturn(json.writeValueAsString(plan()));
 var input=generation("first",null,null,List.of());var job=call(post(path+"/plan-generations"),input,202);
 String first=await(job.get("id").asText(),"SUCCEEDED").get("resultPlanId").asText();
 assertNull(projects.findById(project.id).orElseThrow().confirmedScriptId);
 assertEquals(job.get("id"),call(post(path+"/plan-generations"),input,202).get("id"));
 String feedback=call(post(path+"/plans/"+first+"/feedback"),Map.of("content","缩短开场"),200).get("id").asText();
 var revision=call(post(path+"/plans/"+first+"/revisions"),generation("revise",first,first,List.of(feedback)),202);
 String second=await(revision.get("id").asText(),"SUCCEEDED").get("resultPlanId").asText();
 var snapshot=jobs.findById(revision.get("id").asText()).orElseThrow().inputSnapshot;assertTrue(snapshot.contains("缩短开场"));assertTrue(snapshot.contains(first));
 var approval=new HashMap<String,Object>();approval.put("expectedHeadId",second);approval.put("expectedScriptId",null);
 var approved=call(post(path+"/plans/"+second+"/approve"),approval,200);String script=approved.get("scriptId").asText();assertNotNull(script);
 byte[] mp4={0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0};
 String asset=call(multipart(path+"/assets").file(new org.springframework.mock.web.MockMultipartFile("file","shoot.mp4","video/mp4",mp4)),null,200).get("id").asText();
 call(post(path+"/plans/"+second+"/assets"),Map.of("assetId",asset,"shotId","shot_1","purpose","开场参考"),200);
 String output=call(post(path+"/plans/"+second+"/tools/storyboard-csv"),Map.of(),200).get("id").asText();
 mvc.perform(get("/api/tool-outputs/"+output).with(user("creator"))).andExpect(status().isOk()).andExpect(content().string(org.hamcrest.Matchers.containsString("shot_1")));
 call(get("/api/tool-outputs/"+output),null,404,"unrelated");
 assertEquals(1,call(get(path+"/plans/"+second+"/production-tasks"),null,200).size());
 var tasks=Map.of("assigneeId",owner.id,"dueDate","2026-12-31");call(post(path+"/plans/"+second+"/production-tasks"),tasks,200);call(post(path+"/plans/"+second+"/production-tasks"),tasks,409);
 for(var t:call(get(path+"/tasks"),null,200)){String tid=t.get("id").asText();call(patch(path+"/tasks/"+tid+"/status"),Map.of("status","IN_PROGRESS"),200);call(patch(path+"/tasks/"+tid+"/status"),Map.of("status","DONE"),200);}
 String video=call(post(path+"/versions"),Map.of("assetId",asset,"title","成片","changeNote","制作完成"),200).get("id").asText();
 call(post(path+"/versions/"+video+"/submit"),null,200);
 call(post(path+"/versions/"+video+"/reviews"),Map.of("decision","APPROVED","comment","通过"),200);
 String pub=call(post(path+"/publications"),Map.of("versionId",video,"platform","其他","plannedAt","2026-12-31T12:00"),200).get("id").asText();
 call(post(path+"/publications/"+pub+"/publish"),Map.of("url","https://example.org/video"),200);
 call(post(path+"/retrospectives"),Map.of("publicationId",pub,"observedAt","2027-01-01T12:00","basis","CUMULATIVE","source","SIMULATED","conclusion","流程验证","nextAction","继续创作"),200);
 call(post(path+"/plans"),Map.of("expectedHeadId",second,"briefRevision",1,"plan",plan()),409);
 assertEquals(2,plans.findByProjectIdOrderByNumberDesc(project.id).size());
 }
 @Test void staleAiNeverOverwritesAndConcurrentManualSaveConflicts()throws Exception{
 saveBrief();var start=new CountDownLatch(1);var release=new CountDownLatch(1);
 when(provider.generate(anyString(),anyString())).thenAnswer(inv->{start.countDown();assertTrue(release.await(5,TimeUnit.SECONDS));return json.writeValueAsString(plan());});
 String job=call(post(path+"/plan-generations"),generation("slow",null,null,List.of()),202).get("id").asText();assertTrue(start.await(5,TimeUnit.SECONDS));
 var input=Map.of("briefRevision",1,"plan",plan());String manual=call(post(path+"/plans"),input,201).get("id").asText();
 call(post(path+"/plans"),input,409);call(put(path+"/creation-brief"),Map.of("expectedRevision",1,"brief",brief()),200);
 release.countDown();String result=await(job,"SUCCEEDED").get("resultPlanId").asText();assertTrue(call(get(path+"/plans/"+result),null,200).get("stale").asBoolean());
 assertEquals(manual,call(get(path+"/creation-brief"),null,200).get("headPlanId").asText());
 }
 @Test void simultaneousManualSavesKeepBothInputsAndOnlyCommitOneHead()throws Exception{
 saveBrief();var pool=Executors.newFixedThreadPool(2);var start=new CountDownLatch(1);
 java.util.concurrent.Callable<Integer> save=()->{start.await();return mvc.perform(post(path+"/plans").with(user("creator")).with(csrf()).contentType("application/json").content(json.writeValueAsString(Map.of("briefRevision",1,"plan",plan())))).andReturn().getResponse().getStatus();};
 try{var a=pool.submit(save);var b=pool.submit(save);start.countDown();var results=new ArrayList<>(List.of(a.get(5,TimeUnit.SECONDS),b.get(5,TimeUnit.SECONDS)));Collections.sort(results);assertEquals(List.of(201,409),results);assertEquals(1,plans.findByProjectIdOrderByNumberDesc(project.id).size());}finally{pool.shutdownNow();}
 }
 @Test void validationPermissionsArchiveAndSharedAssets()throws Exception{
 saveBrief();call(get(path+"/plans"),null,404,"unrelated");
 call(put(path+"/creation-brief"),Map.of("expectedRevision",1,"brief",brief()),403,"collaborator");
 call(post(path+"/plans"),Map.of("briefRevision",1,"plan",plan()),403,"visitor");
 call(post(path+"/plan-generations"),generation("deny",null,null,List.of()),403,"visitor");
 var bad=new HashMap<>(plan());bad.put("shots",List.of());call(post(path+"/plans"),Map.of("briefRevision",1,"plan",bad),400);
 String pid=call(post(path+"/plans"),Map.of("briefRevision",1,"plan",plan()),201,"collaborator").get("id").asText();
 call(post(path+"/plans/"+pid+"/feedback"),Map.of("content","意见"),403,"collaborator");
 call(post(path+"/plans/"+pid+"/approve"),Map.of("expectedHeadId",pid),403,"collaborator");
 call(post(path+"/plans/"+pid+"/tools/storyboard-csv"),Map.of(),403,"visitor");
 var file=new org.springframework.mock.web.MockMultipartFile("file","reference.txt","text/plain","reference".getBytes());
 String asset=call(multipart(path+"/assets").file(file),null,200).get("id").asText();
 call(get("/api/assets/"+asset+"/scope"),null,404,"unrelated");
 call(put("/api/assets/"+asset+"/scope"),Map.of("shared",true),200);
 call(get("/api/assets/"+asset+"/scope"),null,200,"unrelated");
 call(put("/api/assets/"+asset+"/scope"),Map.of("shared",false),200);
 project=projects.findById(project.id).orElseThrow();project.archivedAt=java.time.LocalDateTime.now();projects.saveAndFlush(project);
 call(post(path+"/plan-generations"),generation("archive",pid,null,List.of()),409);
 call(post(path+"/plans/"+pid+"/tools/storyboard-csv"),Map.of(),409);
 call(post(path+"/plans/"+pid+"/assets"),Map.of("assetId",asset,"purpose","测试"),409);
 call(get(path+"/plans/"+pid),null,200);
 }
 @Test void failuresRateLimitCancellationAndRestartRecovery()throws Exception{
 saveBrief();when(provider.generate(anyString(),anyString())).thenThrow(new ProviderFailure("AI调用超时",true));
 var job=call(post(path+"/plan-generations"),generation("timeout",null,null,List.of()),202);await(job.get("id").asText(),"FAILED");verify(provider,times(2)).generate(anyString(),anyString());
 reset(provider);when(provider.name()).thenReturn("isolated-test");when(provider.model()).thenReturn("fixture");when(provider.generate(anyString(),anyString())).thenReturn("{\"script\":\"自由文本不合格\"}");
 var invalid=call(post(path+"/plan-generations"),generation("invalid",null,null,List.of()),202);await(invalid.get("id").asText(),"FAILED");assertTrue(plans.findByProjectIdOrderByNumberDesc(project.id).isEmpty());
 when(provider.generate(anyString(),anyString())).thenThrow(new ProviderFailure("AI未配置",false));var noConfig=call(post(path+"/plan-generations"),generation("missing",null,null,List.of()),202);assertTrue(await(noConfig.get("id").asText(),"FAILED").get("message").asText().contains("未配置"));
 var start=new CountDownLatch(1);doAnswer(inv->{start.countDown();Thread.sleep(10000);return "{}";}).when(provider).generate(anyString(),anyString());
 var slow=call(post(path+"/plan-generations"),generation("cancel",null,null,List.of()),202);assertTrue(start.await(5,TimeUnit.SECONDS));
 call(post(path+"/plan-generations"),generation("duplicate-running",null,null,List.of()),429);
 call(post("/api/ai/jobs/"+slow.get("id").asText()+"/cancel"),null,200);await(slow.get("id").asText(),"CANCELLED");
 var interrupted=new AiJob();interrupted.projectId=project.id;interrupted.actorId=owner.id;interrupted.requestKey="restart";interrupted.status="RUNNING";interrupted.provider="test";interrupted.model="fixture";interrupted.inputSnapshot="{}";jobs.saveAndFlush(interrupted);
 ai.recover();assertTrue(jobs.findById(interrupted.id).orElseThrow().message.contains("重启"));
 }

 @Test
 void cutRestoreChecksRolesAndRevisionAndKeepsAnUndoPoint() throws Exception {
   saveBrief();
   String id = call(post(path + "/plans"), Map.of("briefRevision", 1, "plan", plan()), 201).get("id").asText();
   String uri = path + "/plans/" + id;
   var approved = call(post(uri + "/approve"), Map.of("expectedHeadId", id), 200);
   var initial = Map.of("wide", false, "mute", false, "burn", true,
       "frames", List.of(Map.of("shotId", "shot_1", "start", 0)));
   var body = Map.of("name", "保留文字卡", "edit", initial);
   String cutId = call(post(uri + "/cuts"), body, 200).get("id").asText();
   String restore = uri + "/cuts/" + cutId + "/restore";
   call(post(uri + "/cuts"), body, 403, "visitor");
   call(post(restore), initial, 403, "visitor");
   call(get(path + "/cuts"), null, 404, "unrelated");
   call(get("/api/tool-outputs/" + cutId), null, 404, "unrelated");
   assertEquals(1, call(get(path + "/cuts"), null, 200, "visitor").size());

   byte[] mp4 = {0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0};
   var file = new org.springframework.mock.web.MockMultipartFile("file", "shoot.mp4", "video/mp4", mp4);
   String asset = call(multipart(path + "/assets").file(file), null, 200).get("id").asText();
   var next = call(put(uri + "/shots/shot_1/media"), Map.of("assetId", asset), 200);
   String ref = next.get("assets").get(0).get("id").asText();
   call(post(uri + "/cuts"), body, 409);
   call(post(restore), initial, 409);
   var edited = Map.of("wide", true, "mute", false, "burn", true,
       "frames", List.of(Map.of("shotId", "shot_1", "start", 0.25, "referenceId", ref)));
   var video = Map.of("assetId", asset, "title", "粗剪", "changeNote", "测试",
       "expectedLatestVersionId", "outdated", "expectedScriptId", approved.get("scriptId").asText());
   call(post(uri + "/cuts"), Map.of("name", "过期", "edit", edited, "video", video), 409);
   assertEquals(1, call(get(path + "/cuts"), null, 200).size());
   assertEquals(0, call(get(path + "/versions"), null, 200).size());

   var result = call(post(restore), edited, 200, "collaborator");
   assertTrue(result.at("/plan/assets").isEmpty());
   assertEquals(0.25, result.at("/backup/recipe/frames/0/start").asDouble());
   assertEquals(asset, result.at("/backup/recipe/frames/0/assetId").asText());
   var undo = uri + "/cuts/" + result.at("/backup/id").asText() + "/restore";
   var restored = call(post(undo), initial, 200);
   assertEquals(asset, restored.at("/plan/assets/0/assetId").asText());
   assertNotEquals(ref, restored.at("/plan/assets/0/id").asText());
   assertEquals(3, call(get(path + "/cuts"), null, 200).size());
 }
}
