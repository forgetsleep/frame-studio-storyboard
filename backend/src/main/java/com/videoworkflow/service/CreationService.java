package com.videoworkflow.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.videoworkflow.dto.CreationDtos.*;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import com.videoworkflow.entity.Asset;
import com.videoworkflow.repository.AssetRepository;
import com.videoworkflow.entity.Project;
import com.videoworkflow.repository.ProjectRepository;
import com.videoworkflow.repository.ScriptRepository;
import com.videoworkflow.dto.PipelineDtos.ScriptInput;
import com.videoworkflow.dto.WorkflowDtos.TaskInput;
import com.videoworkflow.enums.TaskCategory;
import jakarta.validation.Validator;
import java.util.*;
import java.time.LocalDateTime;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional
public class CreationService {
  private final AccessService access;
  private final com.videoworkflow.service.AssetAccessService assetAccess;
  private final PipelineService pipeline;
  private final WorkflowService workflow;
  private final CreationBriefRepository briefs;
  private final CreationPlanRepository plans;
  private final PlanFeedbackRepository feedback;
  private final PlanAssetReferenceRepository references;
  private final PlanTaskSourceRepository sources;
  private final AssetRepository assets;
  private final ProjectRepository projects;
  private final ScriptRepository scripts;
  private final ObjectMapper json;
  private final Validator validator;
  private final PlatformCatalog platforms;
  public CreationService(com.videoworkflow.service.AssetAccessService assetAccess,
      AccessService access,
      PipelineService pipeline,
      WorkflowService workflow,
      CreationBriefRepository briefs,
      CreationPlanRepository plans,
      PlanFeedbackRepository feedback,
      PlanAssetReferenceRepository references,
      PlanTaskSourceRepository sources,
      AssetRepository assets,
      ProjectRepository projects,
      ScriptRepository scripts,
      ObjectMapper json,
      Validator validator,
      PlatformCatalog platforms) {
    this.assetAccess = assetAccess;
    this.access = access;
    this.pipeline = pipeline;
    this.workflow = workflow;
    this.briefs = briefs;
    this.plans = plans;
    this.feedback = feedback;
    this.references = references;
    this.sources = sources;
    this.assets = assets;
    this.projects = projects;
    this.scripts = scripts;
    this.json = json;
    this.validator = validator;
    this.platforms = platforms;
  }
  public record PlanView(
      String id,
      int number,
      LocalDateTime createdAt,
      int briefRevision,
      String basePlanId,
      String source,
      String authorId,
      Plan plan,
      boolean stale,
      String scriptId,
      boolean tasksCreated,
      String approvedBy,
      LocalDateTime approvedAt,
      List<PlanFeedback> feedback,
      List<PlanAssetReference> assets,
      boolean tasksNeedReview
  ) {
  }
  private Project edit(String id) {
    var p = access.lock(id);
    pipeline.requireMutable(p);
    return p;
  }
  private CreationBrief state(String id) {
    return briefs.findByProjectId(id).orElseThrow(()->WorkflowService.conflict("请先保存创作要求；旧项目可继续使用原制作流程"));
  }
  public BriefView brief(String id) {
    access.read(id);
    return briefs.findByProjectId(id).map(this::briefView).orElse(new BriefView(0, null, null, null));
  }
  private BriefView briefView(CreationBrief b) {
    return new BriefView(b.revision, b.headPlanId, b.approvedPlanId, decode(b.body, Brief.class));
  }
  public BriefView saveBrief(String id, BriefInput input) {
    var p = edit(id);
    access.requireManager(p);
    validate(input.brief());
    platforms.require(input.brief().platform());
    var b = briefs.findByProjectId(id).orElseGet(CreationBrief::new);
    if (b.revision != input.expectedRevision())
      throw WorkflowService.conflict("创作要求已修改，请刷新后合并；不会覆盖原内容");
    for (var asset:input.brief().referenceAssetIds())readAsset(asset);
    b.projectId = id;
    b.revision++;
    b.body = encode(input.brief());
    briefs.save(b);
    p.title = input.brief().theme();
    p.platform = input.brief().platform();
    projects.save(p);
    pipeline.event(id,"保存创作要求","修订 "+b.revision+"；目标平台不是发布记录");
    return briefView(b);
  }
  public List<PlanView> list(String id) {
    access.read(id);
    return plans.findByProjectIdOrderByNumberDesc(id).stream().map(this::view).toList();
  }
  public CreationPlan plan(String id, String planId) {
    access.read(id);
    var p = plans.findById(planId).orElseThrow(WorkflowService::missing);
    if (!p.projectId.equals(id))
      throw WorkflowService.missing();
    return p;
  }
  public PlanView get(String id, String planId) {
    return view(plan(id, planId));
  }
  private PlanView view(CreationPlan p) {
    var b = state(p.projectId);
    boolean tasksNeedReview = sources.findByProjectId(p.projectId).stream()
        .anyMatch(s -> !s.planId.equals(b.approvedPlanId) || !p.id.equals(b.approvedPlanId));
    return new PlanView(p.id, p.number, p.createdAt, p.briefRevision, p.basePlanId, p.source,
        p.authorId, decode(p.body, Plan.class), p.stale, p.scriptId, p.tasksCreated, p.approvedBy,
        p.approvedAt, feedback.findByPlanIdOrderByCreatedAtAsc(p.id), references.findByPlanId(p.id),
        tasksNeedReview);
  }
  private void checkHead(CreationBrief b, String head) {
    if (!Objects.equals(b.headPlanId, head))
      throw WorkflowService.conflict("已有新方案，请刷新对照后另存版本");
  }
  public PlanView manual(String id, PlanInput input) {
    edit(id);
    var b = state(id);
    checkHead(b, input.expectedHeadId());
    if (b.revision != input.briefRevision())
      throw WorkflowService.conflict("创作要求已变化，请刷新后另存版本");
    if (input.basePlanId() != null)plan(id, input.basePlanId());
    return view(store(id, input.plan(), input.briefRevision(), input.basePlanId(),"MANUAL", false, true, access.auth.current().id));
  }
  public PlanFeedback feedback(String id, String planId, FeedbackInput input) {
    var p = access.lock(id);
    access.requireManager(p);
    pipeline.requireProductionOpen(p);
    plan(id, planId);
    var f = new PlanFeedback();
    f.projectId = id;
    f.planId = planId;
    f.authorId = access.auth.current().id;
    f.content = input.content();
    return feedback.save(f);
  }
  public Snapshot snapshot(String id, Generation input) {
    edit(id);
    var b = state(id);
    checkHead(b, input.expectedHeadId());
    if (b.revision != input.briefRevision())
      throw WorkflowService.conflict("创作要求已变化，请刷新后生成");
    Plan base = null;
    var notes = new ArrayList<String>();
    if (input.basePlanId() != null) {
      base = decode(plan(id, input.basePlanId()).body, Plan.class);
    }
    for (var fid:new LinkedHashSet<>(input.feedbackIds())) {
      var f = feedback.findById(fid).orElseThrow(WorkflowService::missing);
      if (!id.equals(f.projectId) || !Objects.equals(input.basePlanId(), f.planId))
        throw WorkflowService.conflict("修改意见必须属于本次基础方案");
      notes.add(f.content);
    }
    return new Snapshot(decode(b.body, Brief.class), b.revision, b.headPlanId, input.basePlanId(), base, List.copyOf(notes), access.auth.current().id);
  }
  // AI responses are immutable drafts. A stale response is retained without changing the current head.
  public String acceptAi(String id, Snapshot snapshot, Plan draft) {
    edit(id);
    var b = state(id);
    boolean stale = b.revision != snapshot.briefRevision() || !Objects.equals(b.headPlanId, snapshot.expectedHeadId());
    return store(id, draft, snapshot.briefRevision(), snapshot.basePlanId(), snapshot.basePlanId() == null?"AI":"AI_REVISION", stale, !stale, snapshot.actorId()).id;
  }
  private CreationPlan store(String id,
      Plan body,
      int revision,
      String base,
      String source,
      boolean stale,
      boolean head,
      String actor) {
    validate(body);
    var list = plans.findByProjectIdOrderByNumberDesc(id);
    var p = new CreationPlan();
    p.projectId = id;
    p.number = list.isEmpty()?1:list.get(0).number+1;
    p.briefRevision = revision;
    p.basePlanId = base;
    p.source = source;
    p.authorId = actor;
    p.body = encode(body);
    p.stale = stale;
    plans.saveAndFlush(p);
    if (head) {
      var b = state(id);
      b.headPlanId = p.id;
      briefs.save(b);
    }
    return p;
  }
  public void validate(Object value) {
    if (value == null || !validator.validate(value).isEmpty())
      throw bad("内容结构不完整、字段过长或数值超出范围");
    if (value instanceof Plan p) {
      var ids = new HashSet<String>();
      int total = 0;
      for (int i = 0;i<p.shots().size();i++) {
        var shot = p.shots().get(i);
        if (!ids.add(shot.id()) || shot.order() != i+1)
          throw bad("分镜标识须唯一，顺序须从1连续递增");
        total+=shot.durationSeconds();
      }
      if (total>1800)
        throw bad("分镜总时长不能超过1800秒");
    }
  }
  public PlanView approve(String id, String planId, Approval input) {
    var project = edit(id);
    access.requireManager(project);
    var b = state(id);
    checkHead(b, input.expectedHeadId());
    if (input.expectedBriefRevision() != null && b.revision != input.expectedBriefRevision())
      throw WorkflowService.conflict("创作要求已变化，请重新读取并核对方案");
    if (!Objects.equals(project.confirmedScriptId, input.expectedScriptId()))
      throw WorkflowService.conflict("当前制作脚本已变化，请刷新核对");
    var p = plan(id, planId);
    if (p.scriptId == null) {
      var body = decode(p.body, Plan.class);
      var rows = new ArrayList<Map<String, Object>>();
      for (var shot:body.shots())rows.add(Map.of("id", shot.id(),"scene", String.valueOf(shot.order()),"visual", shot.framing()+" · "+shot.visual(),
          "audio", shot.spoken()+"\n字幕："+shot.subtitle(),"duration", String.valueOf(shot.durationSeconds()),"script", shot.order() == 1?body.script():""));
      var old = scripts.findByProjectIdOrderByVersionNumberDesc(id);
      int base = old.isEmpty()?0:old.get(0).versionNumber;
      String content = "FRAME-STORYBOARD/1\n"+encode(rows);
      if (content.length()>20000)
        throw bad("制作脚本超过20000字，请先精简分镜与脚本");
      var script = pipeline.script(id, new ScriptInput(body.titles().get(0), content,"来自创作方案 V"+p.number, base));
      p.scriptId = script.id;
    }
    pipeline.confirm(id, p.scriptId);
    p.approvedAt = LocalDateTime.now();
    p.approvedBy = access.auth.current().id;
    b.approvedPlanId = p.id;
    briefs.save(b);
    plans.save(p);
    pipeline.event(id,"确认制作方案","V"+p.number+"；旧任务需核对制作依据");
    return view(p);
  }
  public List<PlanTaskSource> taskSources(String id) {
    access.read(id);
    return sources.findByProjectId(id);
  }

  public List<TaskPreview> taskPreview(String id, String planId) {
    var p = plan(id, planId);
    return decode(p.body, Plan.class).shots().stream()
      .map(s->new TaskPreview(s.id(),"镜头 "+s.order()+" · "+s.visual().substring(0, Math.min(70, s.visual().length())))).toList();
  }
  public PlanView createTasks(String id, String planId, TaskCreation input) {
    var project = edit(id);
    access.requireManager(project);
    var p = plan(id, planId);
    if (!Objects.equals(state(id).approvedPlanId, p.id) || !Objects.equals(project.confirmedScriptId, p.scriptId))
      throw WorkflowService.conflict("请先确认此方案为当前制作依据");
    if (p.tasksCreated)
      throw WorkflowService.conflict("此方案已建立任务，请在制作任务中维护，不能重复生成");
    for (var item:taskPreview(id, planId)) {
      var task = workflow.createTask(id, new TaskInput(item.title(), input.assigneeId(), input.dueDate(), TaskCategory.SHOOTING));
      var link = new PlanTaskSource();
      link.projectId = id;
      link.planId = p.id;
      link.taskId = task.id;
      link.shotId = item.shotId();
      sources.save(link);
    }
    p.tasksCreated = true;
    plans.save(p);
    return view(p);
  }
  public Asset readAsset(String assetId) {
    return assetAccess.read(assetId);
  }
  public List<Asset> searchAssets(String query) {
    return assets.findAll().stream().filter(a->a.originalName.toLowerCase(Locale.ROOT).contains(query.toLowerCase(Locale.ROOT)))
      .filter(assetAccess::visible).limit(100).toList();
  }
  private static final String CUT_FRAME = "粗剪画面";

  // Only the active shot binding changes. Files and general plan references stay intact.
  public PlanView setMedia(String id, String planId, String shotId, String assetId, String expectedReferenceId) {
    var project = edit(id);
    var plan = plan(id, planId);
    if (!planId.equals(state(id).approvedPlanId) || !Objects.equals(project.confirmedScriptId, plan.scriptId))
      throw WorkflowService.conflict("制作依据已变化，请重新载入方案");
    if (decode(plan.body, Plan.class).shots().stream().noneMatch(s -> s.id().equals(shotId)))
      throw bad("镜头不属于此方案");

    var bindings = references.findByPlanId(planId).stream()
        .filter(r -> shotId.equals(r.shotId) && CUT_FRAME.equals(r.purpose))
        .toList();
    var latest = bindings.stream().max(Comparator.comparing(r -> r.createdAt));
    if (!Objects.equals(expectedReferenceId, latest.map(r -> r.id).orElse(null)))
      throw WorkflowService.conflict("该镜头已由其他成员调整，请刷新后再操作");
    if (assetId != null) {
      var asset = readAsset(assetId);
      if (!asset.mediaType.startsWith("image/") && !asset.mediaType.startsWith("video/"))
        throw bad("请选择图片或视频");
      var reference = new PlanAssetReference();
      reference.projectId = id;
      reference.planId = planId;
      reference.shotId = shotId;
      reference.assetId = assetId;
      reference.purpose = CUT_FRAME;
      references.save(reference);
    }
    references.deleteAll(bindings);
    return view(plan);
  }

  public PlanAssetReference link(String id, String planId, AssetInput input) {
    edit(id);
    var p = plan(id, planId);
    if (CUT_FRAME.equals(input.purpose()))
      throw bad("请在分镜制作中设置粗剪画面");
    readAsset(input.assetId());
    if (input.shotId() != null && !input.shotId().isBlank() && decode(p.body, Plan.class).shots().stream().noneMatch(s->s.id().equals(input.shotId())))
      throw bad("镜头不属于此方案");
    var r = new PlanAssetReference();
    r.projectId = id;
    r.planId = planId;
    r.assetId = input.assetId();
    r.shotId = input.shotId();
    r.purpose = input.purpose();
    return references.save(r);
  }
  public String encode(Object value) {
    try {
      return json.writeValueAsString(value);
    }
    catch (JsonProcessingException e) {
      throw new IllegalStateException("无法保存结构化内容", e);
    }
  }
  public <T>T decode(String body, Class<T> type) {
    try {
      return json.readerFor(type).without(com.fasterxml.jackson.databind.DeserializationFeature.ACCEPT_FLOAT_AS_INT).with(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).readValue(body);
    }
    catch (JsonProcessingException e) {
      throw bad("结构化内容不符合约定");
    }
  }
  private static ResponseStatusException bad(String message) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }
}
