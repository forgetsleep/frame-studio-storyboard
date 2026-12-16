package com.videoworkflow;

import com.videoworkflow.enums.Role;
import com.videoworkflow.enums.*;
import com.videoworkflow.repository.PublicationRepository;
import com.videoworkflow.entity.Publication;
import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.repository.AssetRepository;
import com.videoworkflow.repository.TaskRepository;
import com.videoworkflow.repository.ReviewRepository;
import com.videoworkflow.repository.MemberRepository;
import com.videoworkflow.repository.DiscussionRepository;
import com.videoworkflow.repository.TimelineRepository;
import com.videoworkflow.repository.ProjectRepository;
import com.videoworkflow.repository.TopicRepository;
import com.videoworkflow.repository.TimelineClipRepository;
import com.videoworkflow.repository.ActivityRepository;
import com.videoworkflow.repository.VideoRepository;
import com.videoworkflow.repository.ScriptRepository;


import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.*;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:pipelinetest;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=create-drop"
    })
@AutoConfigureMockMvc
class PipelineIntegrationTest {
  static final java.nio.file.Path TEST_UPLOAD_DIR =
      java.nio.file.Path.of(
          System.getProperty("java.io.tmpdir"), "video-workflow-tests-" + UUID.randomUUID());

  @org.springframework.test.context.DynamicPropertySource
  static void uploadProperties(org.springframework.test.context.DynamicPropertyRegistry registry) {
    registry.add("app.upload-dir", () -> TEST_UPLOAD_DIR.toString());
  }

  @Autowired TimelineRepository timelines;
  @Autowired TimelineClipRepository timelineClips;
  @Autowired DiscussionRepository discussions;
  @Autowired MockMvc mvc;
  @Autowired ObjectMapper json;
  @Autowired AccountRepository accounts;
  @Autowired TopicRepository topics;
  @Autowired ProjectRepository projects;
  @Autowired TaskRepository tasks;
  @Autowired MemberRepository members;
  @Autowired ScriptRepository scripts;
  @Autowired AssetRepository assets;
  @Autowired VideoRepository videos;
  @Autowired ReviewRepository reviews;
  @Autowired PublicationRepository plans;
  @Autowired ActivityRepository activities;
  MockHttpSession manager, creator, outsider;
  String managerId, creatorId, outsiderId;

  record Signed(MockHttpSession session, JsonNode account) {}

  @BeforeEach
  void reset() throws Exception {
    timelineClips.deleteAll();
    timelines.deleteAll();
    discussions.deleteAll();
    activities.deleteAll();
    plans.deleteAll();
    reviews.deleteAll();
    videos.deleteAll();
    assets.deleteAll();
    scripts.deleteAll();
    tasks.deleteAll();
    members.deleteAll();
    projects.deleteAll();
    topics.deleteAll();
    accounts.deleteAll();
    Signed a = register("manager"), b = register("creator"), c = register("outsider");
    manager = a.session;
    creator = b.session;
    outsider = c.session;
    managerId = a.account.get("id").asText();
    creatorId = b.account.get("id").asText();
    outsiderId = c.account.get("id").asText();
  }

  @Test
  void archiveRequiresOwnerAndPreservesPendingWorkAndStage() throws Exception {
    String p=project(creator), t=task(p, creator, creatorId), script=script(p,"保留内容");
    ok(post("/api/projects/"+p+"/members"),creator,Map.of("userId",outsiderId),200);
    var plan=new Publication(); plan.projectId=p;plan.versionId="history";plan.platform="其他";plan.plannedAt=java.time.LocalDateTime.now();plans.saveAndFlush(plan);
    String stage=projects.findById(p).orElseThrow().stage.name();
    var impact=Map.of("unfinishedTasks",1,"pendingPublications",1);
    ok(post("/api/projects/"+p+"/archive"),outsider,impact,403);
    ok(post("/api/projects/"+p+"/archive"),creator,Map.of("unfinishedTasks",0,"pendingPublications",1),409);
    ok(post("/api/projects/"+p+"/archive"),creator,impact,200);
    assertEquals(0,ok(get("/api/projects"),creator,null,200).size());
    assertEquals(1,ok(get("/api/projects?includeArchived=true"),creator,null,200).size());
    assertEquals(0,ok(get("/api/tasks/mine"),creator,null,200).size());
    assertEquals(1,ok(get("/api/tasks/mine?includeArchived=true"),creator,null,200).size());
    String range="/api/schedule?from="+java.time.LocalDate.now()+"&to="+java.time.LocalDate.now();
    assertEquals(0,ok(get(range),creator,null,200).size());
    assertTrue(ok(get(range+"&includeArchived=true"),creator,null,200).get(0).get("archived").asBoolean());
    assertEquals(script,ok(get("/api/projects/"+p+"/scripts"),creator,null,200).get(0).get("id").asText());
    taskStatus(p,t,creator,"IN_PROGRESS",409);
    ok(post("/api/projects/"+p+"/discussions"),creator,Map.of("content","不可编辑"),409);
    ok(post("/api/projects/"+p+"/publications/"+plan.id+"/cancel"),creator,null,409);
    ok(post("/api/projects/"+p+"/restore"),outsider,null,403);
    ok(post("/api/projects/"+p+"/restore"),manager,null,200);
    assertEquals(stage,projects.findById(p).orElseThrow().stage.name());
    assertEquals("PLANNED",plans.findById(plan.id).orElseThrow().status);
    assertEquals(creatorId,projects.findById(p).orElseThrow().archivedBy);
    assertEquals(managerId,projects.findById(p).orElseThrow().restoredBy);
    taskStatus(p,t,creator,"IN_PROGRESS",200);
  }

  @Test
  void categoriesDefaultWithoutGuessingAndTemplatesPreserveChoice() throws Exception {
    String p=project(creator), t=task(p,creator,creatorId);
    assertEquals(TaskCategory.OTHER,tasks.findById(t).orElseThrow().category);
    ok(put("/api/projects/"+p+"/tasks/"+t),creator,Map.of("title","剪辑任务","assigneeId",creatorId,"dueDate","2026-12-01","category","SHOOTING"),200);
    assertEquals("SHOOTING",ok(get("/api/tasks/mine"),creator,null,200).get(0).get("category").asText());
    ok(put("/api/projects/"+p+"/tasks/"+t),creator,Map.of("title","剪辑任务","assigneeId",creatorId,"dueDate","2026-12-01","category","WRONG"),400);
    String other=project(creator);
    ok(post("/api/projects/"+other+"/tasks/initialize"),creator,Map.of("tasks",List.of(Map.of("title","模板任务","assigneeId",creatorId,"dueDate","2026-12-01","category","REVIEW_PREP"))),201);
    assertEquals("REVIEW_PREP",ok(get("/api/projects/"+other+"/tasks"),creator,null,200).get(0).get("category").asText());
  }

  @Test
  void staleScriptCannotOverwriteEitherVersion() throws Exception {
    String p=project(creator);
    script(p,"甲的版本");
    var stale=Map.of("title","乙的版本","content","乙的内容","changeNote","","baseVersion",0);
    ok(post("/api/projects/"+p+"/scripts"),creator,stale,409);
    assertEquals(1,scripts.findByProjectIdOrderByVersionNumberDesc(p).size());
    ok(post("/api/projects/"+p+"/scripts"),creator,Map.of("title","合并","content","甲和乙的内容","changeNote","合并","baseVersion",1),200);
    assertEquals("甲的版本",scripts.findByProjectIdOrderByVersionNumberDesc(p).get(1).content);
    ok(post("/api/projects/"+p+"/scripts"),creator,Map.of("title","无基线","content","内容","changeNote",""),400);
  }

  Signed register(String username) throws Exception {
    MvcResult result =
        mvc.perform(
                post("/api/auth/register")
                    .with(csrf())
                    .contentType("application/json")
                    .content(
                        json.writeValueAsString(
                            Map.of(
                                "username",
                                username,
                                "displayName",
                                username,
                                "password",
                                "strong-password-2026"))))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.passwordHash").doesNotExist())
            .andReturn();
    return new Signed(
        (MockHttpSession) result.getRequest().getSession(false),
        json.readTree(result.getResponse().getContentAsString()));
  }

  JsonNode ok(MockHttpServletRequestBuilder req, MockHttpSession session, Object body, int status)
      throws Exception {
    req.session(session).with(csrf());
    if (body != null) req.contentType("application/json").content(json.writeValueAsString(body));
    MvcResult result = mvc.perform(req).andExpect(status().is(status)).andReturn();
    String text = result.getResponse().getContentAsString();
    return text.isBlank() ? json.createObjectNode() : json.readTree(text);
  }

  String project(MockHttpSession user) throws Exception {
    String t =
        ok(
                post("/api/topics"),
                user,
                Map.of(
                    "title",
                    "测试短视频",
                    "description",
                    "业务流程测试",
                    "audience",
                    "创作者",
                    "platform",
                    "视频号"),
                201)
            .get("id")
            .asText();
    return ok(post("/api/topics/" + t + "/promote"), user, null, 200).get("id").asText();
  }

  String task(String p, MockHttpSession owner, String assignee) throws Exception {
    return ok(
            post("/api/projects/" + p + "/tasks"),
            owner,
            Map.of("title", "制作任务", "assigneeId", assignee, "dueDate", "2026-12-01"),
            201)
        .get("id")
        .asText();
  }

  void taskStatus(String p, String task, MockHttpSession user, String state, int expected)
      throws Exception {
    ok(
        patch("/api/projects/" + p + "/tasks/" + task + "/status"),
        user,
        Map.of("status", state),
        expected);
  }

  String script(String p, String content) throws Exception {
    return ok(
            post("/api/projects/" + p + "/scripts"),
            creator,
            Map.of("title", "脚本", "content", content, "changeNote", "版本说明", "baseVersion", ok(get("/api/projects/" + p + "/scripts"), creator, null, 200).size()),
            200)
        .get("id")
        .asText();
  }

  String upload(String p, MockHttpSession user) throws Exception {
    byte[] bytes = {0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0, 0, 0, 0, 0};
    return json.readTree(
            mvc.perform(
                    multipart("/api/projects/" + p + "/assets")
                        .file(new MockMultipartFile("file", "sample.mp4", "video/mp4", bytes))
                        .session(user)
                        .with(csrf()))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString())
        .get("id")
        .asText();
  }

  String version(String p, String asset) throws Exception {
    return ok(
            post("/api/projects/" + p + "/versions"),
            creator,
            Map.of("title", "成片", "assetId", asset, "changeNote", "已修改"),
            200)
        .get("id")
        .asText();
  }

  String readyProject() throws Exception {
    String p = project(creator), t = task(p, creator, creatorId);
    taskStatus(p, t, creator, "IN_PROGRESS", 200);
    taskStatus(p, t, creator, "DONE", 200);
    String s = script(p, "第一版内容");
    ok(post("/api/projects/" + p + "/scripts/" + s + "/confirm"), creator, null, 200);
    return p;
  }

  String approve(String p) throws Exception {
    String v = version(p, upload(p, creator));
    ok(post("/api/projects/" + p + "/versions/" + v + "/submit"), creator, null, 200);
    ok(
        post("/api/projects/" + p + "/versions/" + v + "/reviews"),
        creator,
        Map.of("decision", "APPROVED", "comment", "检查完成，通过"),
        200);
    return v;
  }

  @Test
  void briefIsLinkedToOriginalTopicAndProtectedByProjectMembership() throws Exception {
    String p = project(creator);
    JsonNode brief = ok(get("/api/projects/" + p + "/brief"), creator, null, 200);
    assertEquals("业务流程测试", brief.get("description").asText());
    assertEquals("创作者", brief.get("audience").asText());
    assertEquals(projects.findById(p).orElseThrow().topicId, brief.get("id").asText());
    ok(get("/api/projects/" + p + "/brief"), outsider, null, 404);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    assertEquals(brief, ok(get("/api/projects/" + p + "/brief"), outsider, null, 200));
    ok(post("/api/projects/" + p + "/members/" + outsiderId + "/remove"), creator, Map.of(), 204);
    ok(get("/api/projects/" + p + "/brief"), outsider, null, 404);
  }

  @Test
  void registrationRolesPasswordsAndDuplicateNames() throws Exception {
    assertEquals(Role.MANAGER, accounts.findById(managerId).orElseThrow().role);
    assertEquals(Role.MEMBER, accounts.findById(creatorId).orElseThrow().role);
    String hash = accounts.findById(creatorId).orElseThrow().passwordHash;
    assertTrue(hash.startsWith("$2"));
    assertNotEquals("strong-password-2026", hash);
    mvc.perform(
            post("/api/auth/register")
                .with(csrf())
                .contentType("application/json")
                .content(
                    "{\"username\":\"CREATOR\",\"displayName\":\"again\",\"password\":\"long-password\"}"))
        .andExpect(status().isConflict());
    mvc.perform(
            post("/api/auth/register")
                .with(csrf())
                .contentType("application/json")
                .content("{\"username\":\"short\",\"displayName\":\"again\",\"password\":\"123\"}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void sessionLoginLogoutAndCsrf() throws Exception {
    mvc.perform(get("/api/topics")).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/topics").session(creator).contentType("application/json").content("{}"))
        .andExpect(status().isForbidden());
    mvc.perform(get("/api/auth/csrf"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.token").isNotEmpty());
    MvcResult login =
        mvc.perform(
                post("/api/auth/login")
                    .with(csrf())
                    .contentType("application/json")
                    .content("{\"username\":\"creator\",\"password\":\"strong-password-2026\"}"))
            .andExpect(status().isOk())
            .andReturn();
    MockHttpSession session = (MockHttpSession) login.getRequest().getSession(false);
    mvc.perform(get("/api/auth/me").session(session))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.username").value("creator"));
    mvc.perform(post("/api/auth/logout").session(session).with(csrf())).andExpect(status().isOk());
    assertTrue(session.isInvalid());
    mvc.perform(
            post("/api/auth/login")
                .with(csrf())
                .contentType("application/json")
                .content("{\"username\":\"creator\",\"password\":\"wrong\"}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void csrfTokenFromEndpointWorksForRealSession() throws Exception {
    MvcResult token = mvc.perform(get("/api/auth/csrf")).andExpect(status().isOk()).andReturn();
    String value = json.readTree(token.getResponse().getContentAsString()).get("token").asText();
    mvc.perform(
            post("/api/auth/login")
                .session((MockHttpSession) token.getRequest().getSession(false))
                .header("X-CSRF-TOKEN", value)
                .contentType("application/json")
                .content("{\"username\":\"creator\",\"password\":\"strong-password-2026\"}"))
        .andExpect(status().isOk());
  }

  @Test
  void projectMembershipAndTaskAssignmentAreEnforced() throws Exception {
    String p = project(creator);
    ok(get("/api/projects/" + p), outsider, null, 404);
    assertEquals(0, ok(get("/api/projects"), outsider, null, 200).size());
    ok(
        post("/api/projects/" + p + "/tasks"),
        creator,
        Map.of("title", "任务", "assigneeId", outsiderId, "dueDate", "2026-12-01"),
        409);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    ok(get("/api/projects/" + p), outsider, null, 200);
    String own = task(p, creator, creatorId), assigned = task(p, creator, outsiderId);
    taskStatus(p, own, outsider, "IN_PROGRESS", 403);
    taskStatus(p, assigned, outsider, "IN_PROGRESS", 200);
    assertEquals(1, ok(get("/api/tasks/mine"), outsider, null, 200).size());
    ok(post("/api/projects/" + p + "/members"), outsider, Map.of("userId", managerId), 403);
    ok(get("/api/projects/" + p), manager, null, 200);
  }

  @Test
  void immutableScriptsAndProjectScope() throws Exception {
    String p = project(creator), one = script(p, "原始内容"), two = script(p, "修改后的内容");
    JsonNode list = ok(get("/api/projects/" + p + "/scripts"), creator, null, 200);
    assertEquals(2, list.size());
    assertEquals(2, list.get(0).get("versionNumber").asInt());
    assertEquals("原始内容", list.get(1).get("content").asText());
    String other = project(creator);
    ok(post("/api/projects/" + other + "/scripts/" + one + "/confirm"), creator, null, 404);
    ok(post("/api/projects/" + p + "/scripts/" + two + "/confirm"), creator, null, 200);
    assertEquals(
        two, ok(get("/api/projects/" + p), creator, null, 200).get("confirmedScriptId").asText());
  }

  @Test
  void staleVideoCreationNeverBindsAnUnseenScriptOrSupersedesANewerVideo() throws Exception {
    String project = readyProject();
    String path = "/api/projects/" + project;
    String original = projects.findById(project).orElseThrow().confirmedScriptId;
    String asset = upload(project, creator);
    var input = new HashMap<>(Map.of(
        "assetId", asset, "title", "原方案粗剪", "changeNote", "",
        "expectedScriptId", original, "expectedLatestVersionId", ""));
    String next = script(project, "新分镜");
    ok(post(path + "/scripts/" + next + "/confirm"), creator, null, 200);
    ok(post(path + "/versions"), creator, input, 409);
    assertTrue(videos.findByProjectIdOrderByVersionNumberDesc(project).isEmpty());

    input.put("expectedScriptId", next);
    JsonNode first = ok(post(path + "/versions"), creator, input, 200);
    assertEquals(next, first.get("scriptId").asText());
    ok(post(path + "/versions"), creator, input, 409);
    input.put("expectedLatestVersionId", first.get("id").asText());
    input.put("assetId", upload(project, creator));
    var second = ok(post(path + "/versions"), creator, input, 200);
    assertEquals(2, second.get("versionNumber").asInt());
    ok(post(path + "/versions"), creator, input, 409);
    assertEquals(2, videos.findByProjectIdOrderByVersionNumberDesc(project).size());
    assertEquals(asset, videos.findById(first.get("id").asText()).orElseThrow().assetId);
  }

  @Test
  void concurrentFirstCutsCommitExactlyOneVersion() throws Exception {
    String project = readyProject();
    String path = "/api/projects/" + project + "/versions";
    String script = projects.findById(project).orElseThrow().confirmedScriptId;
    var gate = new CyclicBarrier(2);
    var pool = Executors.newFixedThreadPool(2);
    try {
      var writes = new ArrayList<Future<Integer>>();
      for (var user : List.of(creator, manager)) {
        var input = Map.of("assetId", upload(project, user), "title", "并发保存", "changeNote", "",
            "expectedScriptId", script, "expectedLatestVersionId", "");
        writes.add(pool.submit(() -> {
          gate.await(10, TimeUnit.SECONDS);
          return mvc.perform(post(path).session(user).with(csrf()).contentType("application/json")
              .content(json.writeValueAsString(input))).andReturn().getResponse().getStatus();
        }));
      }
      var statuses = new ArrayList<Integer>();
      for (var result : writes) statuses.add(result.get(15, TimeUnit.SECONDS));
      Collections.sort(statuses);
      assertEquals(List.of(200, 409), statuses);
      var saved = videos.findByProjectIdOrderByVersionNumberDesc(project);
      assertEquals(1, saved.size());
      assertEquals(1, saved.get(0).versionNumber);
    } finally {
      pool.shutdownNow();
    }
  }

  @Test
  void newVideoRequiresFreshReviewAndObsoletesOldPublicationPlans() throws Exception {
    String project = readyProject(), first = approve(project);
    String base = "/api/projects/" + project;
    String plan = plan(project, first, "视频号", "2026-12-01T12:00:00");
    String latest = version(project, upload(project, creator));
    assertEquals(ReviewStatus.APPROVED, videos.findById(first).orElseThrow().status);
    assertEquals(ReviewStatus.DRAFT, videos.findById(latest).orElseThrow().status);
    ok(post(base + "/publications/" + plan + "/publish"), creator,
        Map.of("url", "https://example.com/v1"), 409);
    ok(post(base + "/versions/" + latest + "/submit"), creator, null, 200);
    ok(post(base + "/versions/" + latest + "/reviews"), creator,
        Map.of("decision", "APPROVED", "comment", "修订通过"), 200);
    ok(post(base + "/publications/" + plan + "/publish"), creator,
        Map.of("url", "https://example.com/v1"), 409);
    assertEquals("PLANNED", plans.findById(plan).orElseThrow().status);
    ok(post(base + "/publications/" + plan + "/cancel"), creator, null, 200);
  }

  @Test
  void publishingChecksScheduleSnapshotAndRetriesOnlyForTheSameLink() throws Exception {
    String project = readyProject(), approved = approve(project);
    String plan = plan(project, approved, "视频号", "2026-12-01T12:00:00");
    String path = "/api/projects/" + project + "/publications/" + plan;
    var input = new HashMap<>(Map.of("url", "https://example.com/video",
        "expectedPlatform", "视频号", "expectedPlannedAt", "2026-12-01T12:00:00"));
    ok(put(path), creator, Map.of("platform", "抖音", "plannedAt", "2026-12-02T13:00:00"), 200);
    ok(post(path + "/publish"), creator, input, 409);
    input.put("expectedPlatform", "抖音");
    ok(post(path + "/publish"), creator, input, 409);
    assertEquals("PLANNED", plans.findById(plan).orElseThrow().status);
    input.put("expectedPlannedAt", "2026-12-02T13:00:00");
    ok(post(path + "/publish"), creator, input, 200);
    ok(post(path + "/publish"), creator, input, 200);
    input.put("url", "https://example.com/another");
    ok(post(path + "/publish"), creator, input, 409);
    var record = plans.findById(plan).orElseThrow();
    assertEquals(approved, record.versionId);
    assertEquals("https://example.com/video", record.publishedUrl);
  }

  @Test
  void revisionRejectResubmitApproveAndPublish() throws Exception {
    String p = readyProject(), originalAsset = upload(p, creator), v1 = version(p, originalAsset);
    ok(post("/api/projects/" + p + "/versions/" + v1 + "/submit"), creator, null, 200);
    ok(
        post("/api/projects/" + p + "/versions/" + v1 + "/reviews"),
        creator,
        Map.of("decision", "CHANGES_REQUESTED", "comment", "修正字幕", "timecodeSeconds", 15),
        200);
    assertEquals(
        "CHANGES_REQUESTED",
        ok(get("/api/projects/" + p), creator, null, 200).get("stage").asText());
    ok(
        post("/api/projects/" + p + "/versions"),
        creator,
        Map.of("title", "重复原视频", "assetId", originalAsset, "changeNote", ""),
        409);
    ok(post("/api/projects/" + p + "/versions/" + v1 + "/submit"), creator, null, 409);
    String v2 = version(p, upload(p, creator));
    ok(post("/api/projects/" + p + "/versions/" + v2 + "/submit"), creator, null, 200);
    ok(
        post("/api/projects/" + p + "/versions/" + v1 + "/reviews"),
        creator,
        Map.of("decision", "APPROVED", "comment", "旧版本"),
        409);
    ok(
        post("/api/projects/" + p + "/versions/" + v2 + "/reviews"),
        creator,
        Map.of("decision", "APPROVED", "comment", "修改确认，通过"),
        200);
    JsonNode history = ok(get("/api/projects/" + p + "/reviews"), creator, null, 200);
    assertEquals(2, history.size());
    assertTrue(history.toString().contains("修正字幕"));
    String plan =
        ok(
                post("/api/projects/" + p + "/publications"),
                creator,
                Map.of("versionId", v2, "platform", "视频号", "plannedAt", "2026-12-01T10:30:00"),
                200)
            .get("id")
            .asText();
    ok(
        post("/api/projects/" + p + "/publications/" + plan + "/publish"),
        creator,
        Map.of("url", "javascript:alert(1)"),
        409);
    ok(
        post("/api/projects/" + p + "/publications/" + plan + "/publish"),
        creator,
        Map.of("url", "https://example.com/video/1"),
        200);
    assertEquals(
        "PUBLISHED", ok(get("/api/projects/" + p), creator, null, 200).get("stage").asText());
    ok(post("/api/projects/"+p+"/archive"),creator,Map.of("unfinishedTasks",0,"pendingPublications",0),200);
    ok(post("/api/projects/"+p+"/restore"),creator,null,200);
    assertEquals("PUBLISHED",projects.findById(p).orElseThrow().stage.name());
    assertEquals(2,ok(get("/api/projects/"+p+"/reviews"),creator,null,200).size());
    assertEquals("PUBLISHED",plans.findById(plan).orElseThrow().status);
    ok(
        post("/api/projects/" + p + "/scripts"),
        creator,
        Map.of("title", "变更", "content", "内容", "changeNote", "", "baseVersion", 0),
        409);
  }

  @Test
  void cannotSubmitIncompleteWorkOrPublishDraft() throws Exception {
    String p = project(creator), s = script(p, "脚本内容");
    ok(post("/api/projects/" + p + "/scripts/" + s + "/confirm"), creator, null, 200);
    String v = version(p, upload(p, creator));
    ok(post("/api/projects/" + p + "/versions/" + v + "/submit"), creator, null, 409);
    ok(
        post("/api/projects/" + p + "/publications"),
        creator,
        Map.of("versionId", v, "platform", "抖音", "plannedAt", "2026-12-01T10:30:00"),
        409);
  }

  @Test
  void staleApprovalCannotBePublishedAfterScriptChanges() throws Exception {
    String p = readyProject(), v = approve(p);
    String plan =
        ok(
                post("/api/projects/" + p + "/publications"),
                creator,
                Map.of("versionId", v, "platform", "抖音", "plannedAt", "2026-12-01T10:30:00"),
                200)
            .get("id")
            .asText();
    String next = script(p, "新脚本");
    ok(post("/api/projects/" + p + "/scripts/" + next + "/confirm"), creator, null, 200);
    ok(
        post("/api/projects/" + p + "/publications/" + plan + "/publish"),
        creator,
        Map.of("url", "https://example.com/new"),
        409);
  }

  @Test
  void fileAccessValidationAndUnauthenticatedDownload() throws Exception {
    String p = project(creator), asset = upload(p, creator);
    mvc.perform(get("/api/assets/" + asset + "/file")).andExpect(status().isUnauthorized());
    ok(get("/api/assets/" + asset + "/file"), outsider, null, 404);
    mvc.perform(get("/api/assets/" + asset + "/file").session(creator))
        .andExpect(status().isOk())
        .andExpect(header().string("X-Content-Type-Options", "nosniff"));
    mvc.perform(
            multipart("/api/projects/" + p + "/assets")
                .file(
                    new MockMultipartFile(
                        "file", "bad.mp4", "video/mp4", "<script>bad</script>".getBytes()))
                .session(creator)
                .with(csrf()))
        .andExpect(status().isBadRequest());
    mvc.perform(
            multipart("/api/projects/" + p + "/assets")
                .file(new MockMultipartFile("file", "page.html", "text/html", "hello".getBytes()))
                .session(creator)
                .with(csrf()))
        .andExpect(status().isBadRequest());
  }

  @Test
  void unconfiguredAiReportsUnavailable() throws Exception {
    String p = project(creator);
    ok(
        post("/api/projects/" + p + "/scripts/suggest"),
        creator,
        Map.of("prompt", "60秒咖啡入门视频"),
        503);
  }

  @Test
  void firstManagerRegistrationIsSerialized() throws Exception {
    accounts.deleteAll();
    ExecutorService pool = Executors.newFixedThreadPool(3);
    try {
      List<Callable<Signed>> calls =
          List.of(() -> register("first_a"), () -> register("first_b"), () -> register("first_c"));
      for (Future<Signed> result : pool.invokeAll(calls)) result.get();
      assertEquals(
          1, accounts.findAll().stream().filter(a -> a.role == Role.MANAGER).count());
    } finally {
      pool.shutdownNow();
    }
  }

  @Test
  void taskEditorAndMediaRangeRequests() throws Exception {
    String p = project(creator), t = task(p, creator, creatorId);
    ok(
        put("/api/projects/" + p + "/tasks/" + t),
        creator,
        Map.of("title", "更新后任务", "assigneeId", creatorId, "dueDate", "2026-12-20"),
        200);
    assertEquals(
        "更新后任务",
        ok(get("/api/projects/" + p + "/tasks"), creator, null, 200).get(0).get("title").asText());
    String file = upload(p, creator);
    mvc.perform(get("/api/assets/" + file + "/file").session(creator).header("Range", "bytes=0-7"))
        .andExpect(status().isPartialContent());
  }

  String plan(String p, String v, String platform, String date) throws Exception {
    return ok(
            post("/api/projects/" + p + "/publications"),
            creator,
            Map.of("versionId", v, "platform", platform, "plannedAt", date),
            200)
        .get("id")
        .asText();
  }

  @Test
  void scheduleIsScopedAndIncludesEndOfDay() throws Exception {
    String p = readyProject(), v = approve(p);
    plan(p, v, "抖音", "2026-12-31T23:59:59");
    plan(p, v, "视频号", "2027-01-01T00:00:00");
    String query = "/api/schedule?from=2026-12-01&to=2026-12-31";
    assertEquals(1, ok(get(query), creator, null, 200).size());
    assertEquals(1, ok(get(query), manager, null, 200).size());
    assertEquals(0, ok(get(query), outsider, null, 200).size());
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    assertEquals(1, ok(get(query), outsider, null, 200).size());
    ok(get("/api/schedule?from=2026-12-31&to=2026-12-01"), creator, null, 400);
    ok(get("/api/schedule?from=2025-01-01&to=2027-12-01"), creator, null, 400);
    ok(get("/api/schedule?from=invalid&to=2026-12-01"), creator, null, 400);
    ok(get("/api/schedule?from=2026-12-01"), creator, null, 400);
    mvc.perform(get(query)).andExpect(status().isUnauthorized());
  }

  @Test
  void rescheduleCancelDuplicateAndPublicationLocks() throws Exception {
    String p = readyProject(), v = approve(p);
    String id = plan(p, v, "抖音", "2026-12-01T12:00:00");
    String path = "/api/projects/" + p + "/publications/" + id;
    ok(
        post("/api/projects/" + p + "/publications"),
        creator,
        Map.of("versionId", v, "platform", " 抖音 ", "plannedAt", "2026-12-02T12:00:00"),
        409);
    Map<String, String> update = Map.of("platform", "小红书", "plannedAt", "2026-12-20T18:00:00");
    ok(put(path), outsider, update, 404);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    ok(put(path), outsider, update, 403);
    ok(post(path + "/cancel"), outsider, null, 403);
    assertEquals("小红书", ok(put(path), creator, update, 200).get("platform").asText());
    assertEquals(
        "2026-12-20T18:00:00", plans.findById(id).orElseThrow().plannedAt.toString() + ":00");
    String second = plan(p, v, "抖音", "2026-12-01T12:00:00");
    ok(put("/api/projects/" + p + "/publications/" + second), creator, update, 409);
    ok(post(path + "/cancel"), creator, null, 200);
    ok(put(path), creator, update, 409);
    ok(post(path + "/publish"), creator, Map.of("url", "https://example.com/never"), 409);
    String replacement = plan(p, v, "小红书", "2026-12-20T18:00:00");
    String published = "/api/projects/" + p + "/publications/" + replacement;
    ok(post(published + "/publish"), creator, Map.of("url", "https://example.com/video"), 200);
    ok(put(published), creator, update, 409);
    ok(post(published + "/cancel"), creator, null, 409);
    assertTrue(
        ok(get("/api/projects/" + p + "/activities"), creator, null, 200)
            .toString()
            .contains("取消发布计划"));
  }

  @Test
  void stalePlansMayBeCancelledButCannotBeRescheduledOrCrossProjectChanged() throws Exception {
    String p = readyProject(), v = approve(p);
    String id = plan(p, v, "抖音", "2026-12-01T12:00:00");
    String other = project(creator);
    Map<String, String> update = Map.of("platform", "抖音", "plannedAt", "2026-12-20T18:00:00");
    ok(put("/api/projects/" + other + "/publications/" + id), creator, update, 404);
    ok(post("/api/projects/" + other + "/publications/" + id + "/cancel"), creator, null, 404);
    String next = script(p, "改写后的脚本");
    ok(post("/api/projects/" + p + "/scripts/" + next + "/confirm"), creator, null, 200);
    ok(put("/api/projects/" + p + "/publications/" + id), creator, update, 409);
    ok(post("/api/projects/" + p + "/publications/" + id + "/cancel"), creator, null, 200);
    assertEquals("CANCELLED", plans.findById(id).orElseThrow().status);
  }

  String discuss(String p, MockHttpSession user, String content) throws Exception {
    return ok(post("/api/projects/" + p + "/discussions"), user, Map.of("content", content), 201)
        .get("id")
        .asText();
  }

  @Test
  void discussionPermissionsWithdrawalAndInputValidation() throws Exception {
    String p = project(creator);
    String first = discuss(p, creator, "请核对脚本 V2\n<script>只是纯文本</script>");
    String path = "/api/projects/" + p + "/discussions";
    ok(get(path), outsider, null, 404);
    ok(post(path), outsider, Map.of("content", "不允许"), 404);
    ok(post(path), creator, Map.of("content", "   "), 400);
    ok(post(path), creator, Map.of("content", "x".repeat(2001)), 400);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    ok(delete(path + "/" + first), outsider, null, 403);
    String mine = discuss(p, outsider, "第二条讨论");
    JsonNode removed = ok(delete(path + "/" + mine), outsider, null, 200);
    assertEquals("", removed.get("content").asText());
    assertFalse(removed.get("removedAt").isNull());
    assertEquals(outsiderId, removed.get("authorId").asText());
    ok(delete(path + "/" + mine), outsider, null, 200);
    ok(delete(path + "/" + first), manager, null, 200);
    assertTrue(ok(get(path), creator, null, 200).get("items").toString().contains("removedAt"));
    String other = project(creator);
    ok(delete("/api/projects/" + other + "/discussions/" + first), creator, null, 404);
    mvc.perform(
            post(path)
                .session(creator)
                .contentType("application/json")
                .content("{\"content\":\"no csrf\"}"))
        .andExpect(status().isForbidden());
  }

  @Test
  void discussionsArePaginatedAndRetainedAfterPublication() throws Exception {
    String p = readyProject(), v = approve(p);
    for (int i = 0; i < 3; i++) discuss(p, creator, "讨论" + i);
    String path = "/api/projects/" + p + "/discussions";
    var first = ok(get(path + "?size=2"), creator, null, 200);
    var second = ok(get(path + "?page=1&size=2"), creator, null, 200);
    assertEquals(2, first.get("items").size());
    assertTrue(first.get("hasNext").asBoolean());
    assertEquals(1, second.get("items").size());
    assertFalse(second.get("hasNext").asBoolean());
    assertNotEquals(first.get("items").get(0).get("id"), second.get("items").get(0).get("id"));
    ok(get(path + "?page=-1"), creator, null, 400);
    ok(get(path + "?size=51"), creator, null, 400);
    String planId = plan(p, v, "视频号", "2026-12-01T12:00:00");
    ok(
        post("/api/projects/" + p + "/publications/" + planId + "/publish"),
        creator,
        Map.of("url", "https://example.com/clip"),
        200);
    discuss(p, creator, "发布后的复盘讨论");
    assertEquals(4, ok(get(path), creator, null, 200).get("items").size());
  }

  @Test
  void removingMemberAtomicallyHandsOffPendingWorkAndRevokesAccess() throws Exception {
    String p = project(creator);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    String pending = task(p, creator, outsiderId), done = task(p, creator, outsiderId);
    taskStatus(p, done, outsider, "IN_PROGRESS", 200);
    taskStatus(p, done, outsider, "DONE", 200);
    String comment = discuss(p, outsider, "原成员的制作说明");
    String asset = upload(p, outsider);
    String path = "/api/projects/" + p + "/members/" + outsiderId + "/remove";
    ok(post(path), creator, Map.of(), 409);
    ok(post(path), creator, Map.of("reassignTo", outsiderId), 409);
    Signed external = register("not_a_member");
    ok(post(path), creator, Map.of("reassignTo", external.account.get("id").asText()), 409);
    assertEquals(outsiderId, tasks.findById(pending).orElseThrow().assigneeId);
    ok(get("/api/projects/" + p), outsider, null, 200);
    ok(post(path), creator, Map.of("reassignTo", creatorId), 204);
    assertEquals(creatorId, tasks.findById(pending).orElseThrow().assigneeId);
    assertEquals(outsiderId, tasks.findById(done).orElseThrow().assigneeId);
    assertEquals("原成员的制作说明", discussions.findById(comment).orElseThrow().content);
    ok(get("/api/projects/" + p), outsider, null, 404);
    ok(get("/api/projects/" + p + "/discussions"), outsider, null, 404);
    ok(get("/api/assets/" + asset + "/file"), outsider, null, 404);
    assertEquals(0, ok(get("/api/tasks/mine"), outsider, null, 200).size());
    taskStatus(p, done, creator, "IN_PROGRESS", 409);
    ok(
        put("/api/projects/" + p + "/tasks/" + done),
        creator,
        Map.of("title", "重新指派", "assigneeId", creatorId, "dueDate", "2026-12-01"),
        200);
    taskStatus(p, done, creator, "IN_PROGRESS", 200);
  }

  @Test
  void leaveProjectProtectsOwnerManagerAndUnfinishedTasks() throws Exception {
    String p = project(creator);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    String path = "/api/projects/" + p + "/members";
    ok(post(path + "/" + outsiderId + "/remove"), outsider, Map.of(), 403);
    ok(post(path + "/" + creatorId + "/remove"), manager, Map.of(), 409);
    ok(post(path + "/" + managerId + "/remove"), creator, Map.of(), 409);
    ok(post(path + "/leave"), creator, null, 409);
    ok(post(path + "/leave"), manager, null, 409);
    String t = task(p, creator, outsiderId);
    ok(post(path + "/leave"), outsider, null, 409);
    taskStatus(p, t, outsider, "IN_PROGRESS", 200);
    taskStatus(p, t, outsider, "DONE", 200);
    ok(post(path + "/leave"), outsider, null, 204);
    ok(get("/api/projects/" + p), outsider, null, 404);
    assertTrue(tasks.existsById(t));
    ok(post(path), creator, Map.of("userId", outsiderId), 200);
    ok(get("/api/projects/" + p), outsider, null, 200);
  }

  Map<String, String> batchTask(String title, String assignee) {
    return Map.of("title", title, "assigneeId", assignee, "dueDate", "2026-12-01");
  }

  @Test
  void taskInitializationIsAtomicAndManagerOnly() throws Exception {
    String p = project(creator), path = "/api/projects/" + p + "/tasks/initialize";
    var valid = Map.of("tasks", List.of(batchTask("脚本", creatorId), batchTask("拍摄", creatorId)));
    ok(post(path), outsider, valid, 404);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    ok(post(path), outsider, valid, 403);
    ok(
        post(path),
        creator,
        Map.of("tasks", List.of(batchTask("脚本", creatorId), batchTask("拍摄", "missing-user"))),
        409);
    assertEquals(0, tasks.findByProjectIdOrderByCreatedAtAsc(p).size());
    assertEquals(2, ok(post(path), creator, valid, 201).size());
    ok(post(path), creator, valid, 409);
    assertEquals(2, tasks.findByProjectIdOrderByCreatedAtAsc(p).size());
  }

  @Test
  void taskInitializationRejectsInvalidDraftsAndPublishedProjects() throws Exception {
    String p = project(creator), path = "/api/projects/" + p + "/tasks/initialize";
    ok(post(path), creator, Map.of("tasks", List.of()), 400);
    ok(post(path), creator, Map.of("tasks", List.of(batchTask("  ", creatorId))), 400);
    ok(
        post(path),
        creator,
        Map.of("tasks", List.of(batchTask("脚本", creatorId), batchTask(" 脚本 ", creatorId))),
        409);
    ok(
        post(path),
        creator,
        Map.of("tasks", java.util.Collections.nCopies(21, batchTask("拍摄", creatorId))),
        400);
    ok(
        post(path),
        creator,
        Map.of(
            "tasks",
            List.of(Map.of("title", "拍摄", "assigneeId", creatorId, "dueDate", "not-date"))),
        400);
    assertEquals(0, tasks.findByProjectIdOrderByCreatedAtAsc(p).size());
    String published = readyProject(), version = approve(published);
    String planId = plan(published, version, "抖音", "2026-12-01T12:00:00");
    ok(
        post("/api/projects/" + published + "/publications/" + planId + "/publish"),
        creator,
        Map.of("url", "https://example.com/published"),
        200);
    ok(
        post("/api/projects/" + published + "/tasks/initialize"),
        creator,
        Map.of("tasks", List.of(batchTask("额外拍摄", creatorId))),
        409);
  }

  @Test
  void concurrentTaskInitializationCreatesOnlyOneBatch() throws Exception {
    String p = project(creator), path = "/api/projects/" + p + "/tasks/initialize";
    String body =
        json.writeValueAsString(
            Map.of("tasks", List.of(batchTask("脚本", creatorId), batchTask("拍摄", creatorId))));
    ExecutorService pool = Executors.newFixedThreadPool(2);
    try {
      Callable<Integer> call =
          () ->
              mvc.perform(
                      post(path)
                          .session(creator)
                          .with(csrf())
                          .contentType("application/json")
                          .content(body))
                  .andReturn()
                  .getResponse()
                  .getStatus();
      var results = pool.invokeAll(List.of(call, call));
      List<Integer> statuses = new ArrayList<>();
      for (var result : results) statuses.add(result.get());
      Collections.sort(statuses);
      assertEquals(List.of(201, 409), statuses);
      assertEquals(2, tasks.findByProjectIdOrderByCreatedAtAsc(p).size());
    } finally {
      pool.shutdownNow();
    }
  }

  com.fasterxml.jackson.databind.node.ObjectNode timelineDoc(String asset) {
    var doc = json.createObjectNode();
    doc.put("schemaVersion", 1).put("title", "时间轴测试");
    doc.putObject("frameRate").put("numerator", 24).put("denominator", 1);
    var items = doc.putArray("clips");
    for (int i = 0; i < 2; i++)
      items
          .addObject()
          .put("clipId", "C0" + (i + 1))
          .put("sceneId", "S01")
          .put("shotId", "SH0" + (i + 1))
          .put("title", "片段" + i)
          .put("track", "V1")
          .put("startFrame", i * 24)
          .put("durationFrames", 24)
          .put("sourceInFrame", i * 24)
          .put("assetId", asset);
    return doc;
  }

  Map<String, Object> timelineInput(JsonNode doc, String base) {
    Map<String, Object> body = new HashMap<>();
    body.put("document", doc.toString());
    body.put("baseVersionId", base);
    return body;
  }

  @Test
  void timelinePreviewDoesNotWriteAndVersionsAreImmutable() throws Exception {
    String p = project(creator),
        asset = upload(p, creator),
        path = "/api/projects/" + p + "/timelines";
    var doc = timelineDoc(asset);
    var body = timelineInput(doc, null);
    assertTrue(ok(post(path + "/validate"), creator, body, 200).get("valid").asBoolean());
    assertEquals(0, timelines.count());
    assertEquals(0, timelineClips.count());
    String one = ok(post(path), creator, body, 201).get("id").asText();
    var detail = ok(get(path + "/" + one), creator, null, 200);
    assertEquals(doc, detail.get("document"));
    assertEquals(2, detail.get("clips").size());
    assertEquals(48, detail.get("version").get("totalFrames").asInt());
    doc.put("title", "新标题");
    ok(post(path), creator, timelineInput(doc, null), 409);
    String two = ok(post(path), creator, timelineInput(doc, one), 201).get("id").asText();
    assertEquals(
        "时间轴测试",
        ok(get(path + "/" + one), creator, null, 200).get("version").get("title").asText());
    assertEquals(
        one,
        ok(get(path + "/" + two), creator, null, 200)
            .get("version")
            .get("parentVersionId")
            .asText());
    assertEquals(
        "C01",
        ok(get(path + "/" + two), creator, null, 200)
            .get("clips")
            .get(0)
            .get("stableClipId")
            .asText());
    assertEquals(4, timelineClips.count());
  }

  @Test
  void timelineRejectsInvalidSchemaFramesReferencesAndMissingFiles() throws Exception {
    String p = project(creator),
        asset = upload(p, creator),
        path = "/api/projects/" + p + "/timelines";
    for (String raw :
        List.of("{bad", "{} {}", "{\"schemaVersion\":1,\"schemaVersion\":1}", "null", "[]"))
      assertFalse(
          ok(post(path + "/validate"), creator, Map.of("document", raw), 200)
              .get("valid")
              .asBoolean());
    var doc = timelineDoc(asset);
    ((com.fasterxml.jackson.databind.node.ObjectNode) doc.get("clips").get(1))
        .put("startFrame", 12)
        .put("clipId", "C01");
    var invalid = ok(post(path + "/validate"), creator, timelineInput(doc, null), 200);
    assertFalse(invalid.get("valid").asBoolean());
    assertTrue(invalid.get("errors").toString().contains("重叠"));
    ok(post(path), creator, timelineInput(doc, null), 422);
    assertEquals(0, timelines.count());
    assertEquals(0, timelineClips.count());
    doc = timelineDoc(asset);
    ((com.fasterxml.jackson.databind.node.ObjectNode) doc.get("clips").get(0))
        .put("durationFrames", 0)
        .put("startFrame", "12")
        .put("sourceInFrame", -1);
    assertFalse(
        ok(post(path + "/validate"), creator, timelineInput(doc, null), 200)
            .get("valid")
            .asBoolean());
    doc = timelineDoc(asset);
    ((com.fasterxml.jackson.databind.node.ObjectNode) doc.get("frameRate"))
        .put("numerator", 30000)
        .put("denominator", 1001);
    assertTrue(
        ok(post(path + "/validate"), creator, timelineInput(doc, null), 200)
            .get("valid")
            .asBoolean());
    String other = project(creator), foreign = upload(other, creator);
    assertFalse(
        ok(post(path + "/validate"), creator, timelineInput(timelineDoc(foreign), null), 200)
            .get("valid")
            .asBoolean());
    java.nio.file.Files.delete(TEST_UPLOAD_DIR.resolve(asset));
    assertFalse(
        ok(post(path + "/validate"), creator, timelineInput(timelineDoc(asset), null), 200)
            .get("valid")
            .asBoolean());
    ok(post(path), creator, Map.of("document", "x".repeat(262145)), 400);
    assertEquals(0, timelines.count());
  }

  @Test
  void timelinePermissionsPublicationLockAndRemovedMemberAccess() throws Exception {
    String p = readyProject(),
        asset = upload(p, creator),
        path = "/api/projects/" + p + "/timelines";
    var body = timelineInput(timelineDoc(asset), null);
    ok(get(path), outsider, null, 404);
    ok(post(path + "/validate"), outsider, body, 404);
    ok(post(path), outsider, body, 404);
    ok(post("/api/projects/" + p + "/members"), creator, Map.of("userId", outsiderId), 200);
    String id = ok(post(path), outsider, body, 201).get("id").asText();
    ok(post("/api/projects/" + p + "/members/" + outsiderId + "/remove"), creator, Map.of(), 204);
    ok(get(path + "/" + id), outsider, null, 404);
    String other = project(creator);
    ok(get("/api/projects/" + other + "/timelines/" + id), creator, null, 404);
    String v = approve(p), planId = plan(p, v, "视频号", "2026-12-01T12:00:00");
    ok(
        post("/api/projects/" + p + "/publications/" + planId + "/publish"),
        creator,
        Map.of("url", "https://example.com/p"),
        200);
    ok(post(path + "/validate"), creator, timelineInput(timelineDoc(asset), id), 409);
    ok(post(path), creator, timelineInput(timelineDoc(asset), id), 409);
    ok(get(path + "/" + id), creator, null, 200);
  }

  @Test
  void concurrentTimelineImportCreatesOnlyOneVersion() throws Exception {
    String p = project(creator),
        asset = upload(p, creator),
        path = "/api/projects/" + p + "/timelines";
    String body = json.writeValueAsString(timelineInput(timelineDoc(asset), null));
    ExecutorService pool = Executors.newFixedThreadPool(2);
    try {
      Callable<Integer> call =
          () ->
              mvc.perform(
                      post(path)
                          .session(creator)
                          .with(csrf())
                          .contentType("application/json")
                          .content(body))
                  .andReturn()
                  .getResponse()
                  .getStatus();
      List<Integer> statuses = new ArrayList<>();
      for (var f : pool.invokeAll(List.of(call, call))) statuses.add(f.get());
      Collections.sort(statuses);
      assertEquals(List.of(201, 409), statuses);
      assertEquals(1, timelines.count());
      assertEquals(2, timelineClips.count());
    } finally {
      pool.shutdownNow();
    }
  }

  @Test
  void projectRolesMatrixAndExistingSessionsAreEnforcedOnDirectRequests() throws Exception {
    String p=project(creator), other=project(manager), asset=upload(p,creator), foreign=upload(other,manager), base="/api/projects/"+p;
    var collab=register("collaborator"); var reviewer=register("reviewer"); var viewer=register("viewer");
    String c=collab.account.get("id").asText(), r=reviewer.account.get("id").asText(), v=viewer.account.get("id").asText();
    for(var entry:List.of(Map.entry(c,"COLLABORATOR"),Map.entry(r,"REVIEWER"),Map.entry(v,"VIEWER")))
      ok(post(base+"/members"),creator,Map.of("userId",entry.getKey(),"projectRole",entry.getValue(),"duties",List.of("PLANNING","EDITING")),200);
    for(var session:List.of(manager,creator,collab.session,reviewer.session,viewer.session)) {
      for(String path:List.of("","/brief","/tasks","/scripts","/assets","/versions","/reviews","/publications","/retrospectives","/members","/activities","/permissions","/timelines","/discussions")) ok(get(base+path),session,null,200);
      mvc.perform(get("/api/assets/"+asset+"/file").session(session).header("Range","bytes=0-7")).andExpect(status().isPartialContent());
    }
    ok(get(base),outsider,null,404);ok(get("/api/assets/"+asset+"/file"),outsider,null,404);
    for(var session:List.of(collab.session,reviewer.session,viewer.session)) {
      ok(get("/api/projects/"+other),session,null,404);ok(get("/api/assets/"+foreign+"/file"),session,null,404);
      ok(post(base+"/members"),session,Map.of("userId",outsiderId),403);
      ok(post(base+"/owner-transfer"),session,Map.of("userId",c,"expectedOwnerId",creatorId),403);
      ok(post(base+"/publications"),session,Map.of("versionId","fake","platform","p","plannedAt","2027-01-01T12:00:00"),403);
    }
    var scriptBody=Map.of("title","内容","content","正文","changeNote","","baseVersion",0);
    ok(post(base+"/scripts"),collab.session,scriptBody,200);
    for(var session:List.of(reviewer.session,viewer.session)) {
      ok(post(base+"/scripts"),session,scriptBody,403);
      ok(post(base+"/versions"),session,Map.of("assetId",asset,"title","v","changeNote",""),403);
      ok(post(base+"/versions/fake/submit"),session,null,403);
      ok(post(base+"/retrospectives"),session,Map.of(),403);
      ok(post(base+"/retrospectives/fake/topic"),session,Map.of("title","t","description","d","audience","a","platform","p"),403);
      ok(post(base+"/timelines/validate"),session,timelineInput(timelineDoc(asset),null),403);
      ok(post(base+"/scripts/suggest"),session,Map.of("prompt","test"),403);
      mvc.perform(multipart(base+"/assets").file(new MockMultipartFile("file","a.mp4","video/mp4",new byte[]{1})).session(session).with(csrf())).andExpect(status().isForbidden());
    }
    ok(post(base+"/discussions"),reviewer.session,Map.of("content","审核反馈"),201);
    String discussion=ok(post(base+"/discussions"),collab.session,Map.of("content","作者记录"),201).get("id").asText();
    ok(post(base+"/discussions"),viewer.session,Map.of("content","禁止"),403);
    ok(put(base+"/members/"+c),creator,Map.of("projectRole","VIEWER","duties",List.of("OPERATIONS")),200);
    ok(post(base+"/scripts"),collab.session,scriptBody,403);
    ok(delete(base+"/discussions/"+discussion),collab.session,null,403);
    assertFalse(ok(get(base+"/permissions"),collab.session,null,200).get("edit").asBoolean());
    ok(post(base+"/members/"+v+"/remove"),creator,Map.of(),204);
    ok(get(base),viewer.session,null,404);ok(get("/api/assets/"+asset+"/file"),viewer.session,null,404);
    assertTrue(activities.findTop100ByProjectIdOrderByCreatedAtDesc(p).stream().anyMatch(a->a.action.equals("调整项目权限与职责")&&a.detail.contains(creatorId)&&a.createdAt!=null));
  }

  @Test
  void competingApprovalAndCommentCannotBothWin() throws Exception {
    String id = readyProject(), base = "/api/projects/" + id;
    String version = version(id, upload(id, creator)), video = base + "/versions/" + version;
    ok(post(video + "/submit"), creator, null, 200);
    var input = Map.of("versionId", version, "action", "COMMENT", "content", "调整",
        "requestId", UUID.randomUUID());
    var gate = new CyclicBarrier(2);
    var pool = Executors.newFixedThreadPool(2);
    try {
      var comment = pool.submit(() -> {
        gate.await();
        return mvc.perform(post(base + "/review-notes").session(creator).with(csrf())
            .contentType("application/json").content(json.writeValueAsString(input)))
            .andReturn().getResponse().getStatus();
      });
      var approve = pool.submit(() -> {
        gate.await();
        return mvc.perform(post(video + "/reviews").session(manager).with(csrf())
            .contentType("application/json").content(json.writeValueAsString(
                Map.of("decision", "APPROVED", "comment", "通过"))))
            .andReturn().getResponse().getStatus();
      });
      assertEquals(List.of(200, 409), java.util.stream.Stream.of(comment.get(10, TimeUnit.SECONDS),
          approve.get(10, TimeUnit.SECONDS)).sorted().toList());
    } finally {
      pool.shutdownNow();
    }
  }

  @Test
  void reviewThreadsRespectRolesAndBlockApprovalUntilResolved() throws Exception {
    String id = readyProject(), base = "/api/projects/" + id;
    String version = version(id, upload(id, creator));
    String path = base + "/review-notes", video = base + "/versions/" + version;
    ok(post(video + "/submit"), creator, null, 200);
    var input = Map.of("versionId", version, "action", "COMMENT", "content", "字幕",
        "timecodeSeconds", 0, "requestId", UUID.randomUUID());
    ok(get(path), outsider, null, 404);
    ok(post(base + "/members"), creator, Map.of("userId", outsiderId, "projectRole", "VIEWER"), 200);
    ok(post(path), outsider, input, 403);
    String root = ok(post(path), creator, input, 200).get("id").asText();
    assertEquals(root, ok(post(path), creator, input, 200).get("id").asText());
    var decision = Map.of("decision", "APPROVED", "comment", "通过");
    ok(post(video + "/reviews"), creator, decision, 409);
    ok(put(base + "/members/" + outsiderId), creator, Map.of("projectRole", "COLLABORATOR", "duties", List.of("EDITING")), 200);
    var modified = Map.of("versionId", version, "action", "MODIFIED", "content", "",
        "parentId", root, "requestId", UUID.randomUUID());
    var resolved = Map.of("versionId", version, "action", "RESOLVED", "content", "",
        "parentId", root, "requestId", UUID.randomUUID());
    ok(post(path), outsider, modified, 200);
    ok(post(path), outsider, resolved, 403);
    ok(post(video + "/reviews"), creator, decision, 409);
    ok(put(base + "/members/" + outsiderId), creator, Map.of("projectRole", "REVIEWER", "duties", List.of("EDITING")), 200);
    ok(post(path), outsider, resolved, 200);
    ok(post(video + "/reviews"), outsider, decision, 200);
    assertEquals(3, ok(get(path), creator, null, 200).size());
    ok(post(path), outsider, input, 409);
  }

  @Test
  void reviewerCanApproveButProductionDutiesNeverGrantReview() throws Exception {
    String p=readyProject(), base="/api/projects/"+p;
    ok(post(base+"/members"),creator,Map.of("userId",outsiderId,"projectRole","COLLABORATOR","duties",List.of("OPERATIONS","PLANNING")),200);
    String v=version(p,upload(p,creator));ok(post(base+"/versions/"+v+"/submit"),creator,null,200);
    var decision=Map.of("decision","APPROVED","comment","通过");
    ok(post(base+"/versions/"+v+"/reviews"),outsider,decision,403);
    ok(put(base+"/members/"+outsiderId),creator,Map.of("projectRole","REVIEWER","duties",List.of("EDITING")),200);
    ok(post(base+"/versions/"+v+"/reviews"),outsider,decision,200);
    assertFalse(ok(get(base+"/permissions"),outsider,null,200).get("edit").asBoolean());
    String second=project(creator);
    ok(post("/api/projects/"+second+"/members"),creator,Map.of("userId",outsiderId),200);
    assertTrue(ok(get("/api/projects/"+second+"/permissions"),outsider,null,200).get("edit").asBoolean());
    assertFalse(ok(get("/api/projects/"+second+"/permissions"),outsider,null,200).get("review").asBoolean());
  }

  @Test
  void explicitOwnerTransferIsAtomicAndCannotLeaveOwnerlessProject() throws Exception {
    String p=project(creator),base="/api/projects/"+p;
    ok(post(base+"/members/"+creatorId+"/remove"),manager,Map.of(),409);
    ok(put(base+"/members/"+creatorId),manager,Map.of("projectRole","VIEWER","duties",List.of()),409);
    ok(post(base+"/owner-transfer"),creator,Map.of("userId",outsiderId,"expectedOwnerId",creatorId),409);
    ok(post(base+"/members"),creator,Map.of("userId",outsiderId,"projectRole","VIEWER"),200);
    ok(post(base+"/owner-transfer"),creator,Map.of("userId",outsiderId,"expectedOwnerId","stale"),409);
    ok(post(base+"/owner-transfer"),creator,Map.of("userId",outsiderId,"expectedOwnerId",creatorId),200);
    assertEquals(outsiderId,projects.findById(p).orElseThrow().ownerId);
    assertFalse(ok(get(base+"/permissions"),creator,null,200).get("manage").asBoolean());
    assertTrue(ok(get(base+"/permissions"),creator,null,200).get("edit").asBoolean());
    ok(post(base+"/members"),creator,Map.of("userId",managerId),403);
    ok(post(base+"/members/leave"),outsider,null,409);
    ok(post(base+"/owner-transfer"),manager,Map.of("userId",creatorId,"expectedOwnerId",outsiderId),200);
    assertEquals(creatorId,projects.findById(p).orElseThrow().ownerId);
  }

  @Test
  void roleDowngradeRequiresTaskHandoffAndRejectsInvalidInput() throws Exception {
    String p=project(creator),base="/api/projects/"+p;
    ok(post(base+"/members"),creator,Map.of("userId",outsiderId),200);
    String t=task(p,creator,outsiderId);
    ok(put(base+"/members/"+outsiderId),creator,Map.of("projectRole","VIEWER","duties",List.of()),409);
    taskStatus(p,t,outsider,"IN_PROGRESS",200); taskStatus(p,t,outsider,"DONE",200);
    ok(put(base+"/members/"+outsiderId),creator,Map.of("projectRole","VIEWER","duties",List.of()),200);
    taskStatus(p,t,outsider,"IN_PROGRESS",403);
    ok(post(base+"/tasks"),creator,Map.of("title","t","assigneeId",outsiderId,"dueDate","2027-01-01"),409);
    ok(put(base+"/members/"+outsiderId),creator,Map.of("projectRole","OWNER","duties",List.of()),400);
    ok(put(base+"/members/"+outsiderId),creator,Map.of("projectRole","REVIEWER","duties",List.of("ADMIN")),400);
  }

  @AfterEach
  void cleanTestFiles() throws Exception {
    var dir = TEST_UPLOAD_DIR;
    if (java.nio.file.Files.isDirectory(dir))
      try (var paths = java.nio.file.Files.list(dir)) {
        for (var file : paths.toList()) java.nio.file.Files.deleteIfExists(file);
      }
  }
}
