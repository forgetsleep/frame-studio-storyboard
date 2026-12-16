package com.videoworkflow.service;

import com.videoworkflow.repository.PublicationRepository;
import com.videoworkflow.entity.Publication;
import com.videoworkflow.repository.AssetRepository;
import com.videoworkflow.entity.Asset;
import com.videoworkflow.repository.TaskRepository;
import com.videoworkflow.repository.ReviewRepository;
import com.videoworkflow.repository.ReviewNoteRepository;
import com.videoworkflow.repository.ProjectRepository;
import com.videoworkflow.repository.ActivityRepository;
import com.videoworkflow.repository.VideoRepository;
import com.videoworkflow.entity.Activity;
import com.videoworkflow.entity.Review;
import com.videoworkflow.entity.VideoVersion;
import com.videoworkflow.entity.ProjectMember;
import com.videoworkflow.entity.Project;
import com.videoworkflow.repository.ScriptRepository;
import com.videoworkflow.entity.ScriptVersion;
import com.videoworkflow.dto.PipelineDtos.*;
import com.videoworkflow.enums.*;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import com.videoworkflow.entity.Account;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PipelineService {
  public final AccessService access;
  public final ProjectRepository projects;
  final TaskRepository tasks;
  final ScriptRepository scripts;
  public final VideoRepository videos;
  public final AssetRepository assets;
  final ReviewRepository reviews;
  private final ReviewNoteRepository notes;
  final PublicationRepository publications;
  final ActivityRepository activities;
  PipelineService(
      ReviewNoteRepository notes,
      AccessService access, ProjectRepository projects, TaskRepository tasks, ScriptRepository scripts, VideoRepository videos, AssetRepository assets, ReviewRepository reviews, PublicationRepository publications, ActivityRepository activities) {
    this.notes = notes;
    this.access = access;
    this.projects = projects;
    this.tasks = tasks;
    this.scripts = scripts;
    this.videos = videos;
    this.assets = assets;
    this.reviews = reviews;
    this.publications = publications;
    this.activities = activities;
  }
  public AccessService access() {
    return access;
  }
  public List<Account> users(){return access.accounts.findAll().stream().sorted(Comparator.comparing(a->a.username)).toList();}
  public List<Activity> activities(String id) {
    access.read(id);
    return activities.findTop100ByProjectIdOrderByCreatedAtDesc(id);
  }
  public void event(String id, String action, String detail) {
    Activity a = new Activity();
    a.projectId = id;
    a.actor = access.auth.current().displayName;
    a.action = action;
    a.detail = "[操作者 " + access.auth.current().id + "] " + detail;
    activities.save(a);
  }
  public void requireMutable(Project p) {
    access.requireEdit(p);
    requireProductionOpen(p);
  }
  public void requireProductionOpen(Project p) {
    access.requireActive(p);
    if (publications.existsByProjectIdAndStatus(p.id, "PUBLISHED"))
      throw WorkflowService.conflict("项目已有发布记录，制作内容已锁定，请另建项目");
  }
  public boolean tasksDone(String id) {
    var list = tasks.findByProjectIdOrderByCreatedAtAsc(id);
    return !list.isEmpty() && list.stream().allMatch(t -> t.status == TaskStatus.DONE);
  }
  public void refresh(Project p) {
    if (publications.existsByProjectIdAndStatus(p.id, "PUBLISHED"))
      p.stage = ProjectStage.PUBLISHED;
    else if (!tasksDone(p.id))
      p.stage = tasks.findByProjectIdOrderByCreatedAtAsc(p.id).stream()
      .anyMatch(t -> t.status != TaskStatus.TODO)
    ? ProjectStage.IN_PRODUCTION
    : ProjectStage.PLANNING;
    else {
      var list = videos.findByProjectIdOrderByVersionNumberDesc(p.id);
      if (list.isEmpty() || !Objects.equals(list.get(0).scriptId, p.confirmedScriptId))
        p.stage = ProjectStage.READY_FOR_REVIEW;
      else
      p.stage = switch (list.get(0).status) {
        case DRAFT -> ProjectStage.READY_FOR_REVIEW;
        case SUBMITTED -> ProjectStage.IN_REVIEW;
        case CHANGES_REQUESTED -> ProjectStage.CHANGES_REQUESTED;
        case APPROVED -> ProjectStage.READY_TO_PUBLISH;
      };
    }
    projects.save(p);
  }
  public List<ScriptVersion> scripts(String id) {
    access.read(id);
    return scripts.findByProjectIdOrderByVersionNumberDesc(id);
  }
  @Transactional
  public ScriptVersion script(String id, ScriptInput i) {
    Project p = access.lock(id);
    requireMutable(p);
    var list = scripts.findByProjectIdOrderByVersionNumberDesc(id);
    int currentVersion = list.isEmpty() ? 0 : list.get(0).versionNumber;
    if (!Objects.equals(i.baseVersion(), currentVersion))
      throw WorkflowService.conflict("脚本版本已变化，请查看最新版本并合并后重试；你的编辑内容仍保留，历史版本不会覆盖");
    ScriptVersion s = new ScriptVersion();
    s.projectId = id;
    s.versionNumber = list.isEmpty() ? 1 : list.get(0).versionNumber + 1;
    s.title = i.title().strip();
    s.content = i.content();
    s.changeNote = i.changeNote().strip();
    s.author = access.auth.current().displayName;
    scripts.save(s);
    event(id, "保存脚本版本", "V" + s.versionNumber + " " + s.title);
    return s;
  }
  @Transactional
  public Project confirm(String id, String scriptId) {
    Project p = access.lock(id);
    access.requireManager(p);
    requireMutable(p);
    if (videos.findByProjectIdOrderByVersionNumberDesc(id).stream()
            .findFirst()
          .map(v -> v.status == ReviewStatus.SUBMITTED)
          .orElse(false)) throw WorkflowService.conflict("当前成片正在审核，请先完成审核再更换拍摄脚本");
    ScriptVersion s = scripts.findById(scriptId).orElseThrow(WorkflowService::missing);
    if (!id.equals(s.projectId)) throw WorkflowService.missing();
    p.confirmedScriptId = s.id;
    refresh(p);
    event(id, "确认拍摄脚本", "V" + s.versionNumber);
    return p;
  }
  public List<com.videoworkflow.service.ProjectRolesService.MemberView> members(String id) {
    Project p = access.read(id);
    var ids = access.members.findByProjectId(id).stream().map(m -> m.userId).toList();
    return access.accounts.findAll().stream()
      .filter(a -> a.role == Role.MANAGER || a.id.equals(p.ownerId) || ids.contains(a.id))
      .sorted(Comparator.comparing(a -> a.username))
      .map(a -> {
          var m = access.members.findByProjectId(id).stream().filter(x -> x.userId.equals(a.id)).findFirst().orElse(null);
          return new com.videoworkflow.service.ProjectRolesService.MemberView(a.id, a.username, a.displayName, a.role, a.id.equals(p.ownerId) ? "OWNER" : m == null ? "COLLABORATOR" : m.projectRole.name(), ProjectRolesService.duties(m), access.assignable(p, a.id));
        }
    ).toList();
  }
  @Transactional
  public List<com.videoworkflow.service.ProjectRolesService.MemberView> addMember(String id, String userId) {
    return addMember(id, userId, ProjectRole.COLLABORATOR, Set.of());
  }
  @Transactional
  public List<com.videoworkflow.service.ProjectRolesService.MemberView> addMember(String id,
      String userId,
      ProjectRole role,
      Set<Duty> duties) {
    Project p = access.lock(id);
    access.requireManager(p);
    if (!access.accounts.existsById(userId)) throw WorkflowService.missing();
    if (!access.belongs(p, userId)) {
      ProjectMember m = new ProjectMember();
      m.projectId = id;
      m.userId = userId;
      m.projectRole = role == null ? ProjectRole.COLLABORATOR : role;
      m.duties = duties == null ? "" : duties.stream().map(Enum::name).sorted().collect(java.util.stream.Collectors.joining(","));
      access.members.saveAndFlush(m);
      event(id, "添加项目成员", userId + " " + m.projectRole + "/" + m.duties);
    }
    return members(id);
  }
  public List<VideoVersion> versions(String id) {
    access.read(id);
    return videos.findByProjectIdOrderByVersionNumberDesc(id);
  }
  @Transactional
  public VideoVersion version(String id, VersionInput i) {
    Project p = access.lock(id);
    requireMutable(p);
    // Compare the editor's snapshot inside the same project lock as version allocation.
    // Older clients omit these fields. An explicit empty ID expects no previous row.
    if (i.expectedScriptId() != null && !i.expectedScriptId().equals(Objects.toString(p.confirmedScriptId, "")))
      throw WorkflowService.conflict("制作脚本已更换，请重新读取并核对成片依据");
    if (p.confirmedScriptId == null) throw WorkflowService.conflict("请先确认拍摄脚本");
    Asset a = assets.findById(i.assetId()).orElseThrow(WorkflowService::missing);
    if (!id.equals(a.projectId) || !a.mediaType.startsWith("video/"))
      throw WorkflowService.conflict("请选择本项目的视频素材");
    var list = videos.findByProjectIdOrderByVersionNumberDesc(id);
    String latestId = list.isEmpty() ? "" : list.get(0).id;
    if (i.expectedLatestVersionId() != null && !i.expectedLatestVersionId().equals(latestId))
      throw WorkflowService.conflict("已有新成片，请重新读取并对照最新版本后再保存");
    if (!list.isEmpty() && list.get(0).status == ReviewStatus.SUBMITTED)
      throw WorkflowService.conflict("请先完成当前成片审核");
    if (!list.isEmpty() && list.get(0).status == ReviewStatus.CHANGES_REQUESTED && list.get(0).assetId.equals(a.id))
      throw WorkflowService.conflict("退回修改后请上传新成片，不能重复使用原视频");
    VideoVersion v = new VideoVersion();
    v.projectId = id;
    v.versionNumber = list.isEmpty() ? 1 : list.get(0).versionNumber + 1;
    v.title = i.title().strip();
    v.changeNote = i.changeNote().strip();
    v.assetId = a.id;
    v.scriptId = p.confirmedScriptId;
    v.author = access.auth.current().displayName;
    videos.saveAndFlush(v);
    refresh(p);
    event(id, "创建成片版本", "V" + v.versionNumber);
    return v;
  }
  private VideoVersion latest(Project p, String versionId) {
    var list = videos.findByProjectIdOrderByVersionNumberDesc(p.id);
    if (list.isEmpty() || !list.get(0).id.equals(versionId))
      throw WorkflowService.conflict("只能操作最新成片版本");
    VideoVersion v = list.get(0);
    if (!Objects.equals(v.scriptId, p.confirmedScriptId))
      throw WorkflowService.conflict("拍摄脚本已变更，请根据当前脚本提交新成片版本");
    return v;
  }
  private void ready(Project p) {
    if (!tasksDone(p.id)) throw WorkflowService.conflict("请先完成至少一项制作任务，并完成项目全部任务");
  }
  @Transactional
  public VideoVersion submit(String id, String versionId) {
    Project p = access.lock(id);
    requireMutable(p);
    ready(p);
    VideoVersion v = latest(p, versionId);
    if (v.status != ReviewStatus.DRAFT) throw WorkflowService.conflict("请上传新成片并创建新版本后再提交审核");
    v.status = ReviewStatus.SUBMITTED;
    videos.saveAndFlush(v);
    refresh(p);
    event(id, "提交成片审核", "V" + v.versionNumber);
    return v;
  }
  public List<Review> reviews(String id) {
    access.read(id);
    return reviews.findByProjectIdOrderByCreatedAtDesc(id);
  }
  @Transactional
  public Review review(String id, String versionId, ReviewInput i) {
    Project p = access.lock(id);
    access.requireReview(p);
    requireProductionOpen(p);
    ready(p);
    VideoVersion v = latest(p, versionId);
    if (v.status != ReviewStatus.SUBMITTED) throw WorkflowService.conflict("此版本不处于待审核状态");
    if (i.decision() != ReviewStatus.APPROVED && i.decision() != ReviewStatus.CHANGES_REQUESTED)
      throw WorkflowService.conflict("请选择通过或退回修改");
    if (i.decision() == ReviewStatus.APPROVED &&
        notes.existsByProjectIdAndNoteStatusIn(id, List.of("OPEN", "MODIFIED")))
      throw WorkflowService.conflict("仍有未解决的审片批注，请先核对并解决");
    Review review = new Review();
    review.projectId = id;
    review.versionId = v.id;
    review.reviewer = access.auth.current().displayName;
    review.decision = i.decision();
    review.comment = i.comment().strip();
    review.timecodeSeconds = i.timecodeSeconds();
    reviews.save(review);
    v.status = i.decision();
    videos.saveAndFlush(v);
    refresh(p);
    event(id, i.decision() == ReviewStatus.APPROVED ? "成片审核通过" : "成片退回修改", "V" + v.versionNumber);
    return review;
  }
  public List<Publication> publications(String id) {
    access.read(id);
    return publications.findByProjectIdOrderByPlannedAtAsc(id);
  }
  private VideoVersion approved(Project p, String versionId) {
    ready(p);
    VideoVersion v = latest(p, versionId);
    if (v.status != ReviewStatus.APPROVED) throw WorkflowService.conflict("仅最新且审核通过的成片可以发布");
    return v;
  }
  @Transactional
  public Publication plan(String id, PlanInput i) {
    Project p = access.lock(id);
    access.requireManager(p);
    approved(p, i.versionId());
    uniquePlan(id, i.versionId(), i.platform().strip(), null);
    Publication plan = new Publication();
    plan.projectId = id;
    plan.versionId = i.versionId();
    plan.platform = i.platform().strip();
    plan.plannedAt = i.plannedAt();
    publications.save(plan);
    event(id, "安排发布", plan.platform + " / " + plan.plannedAt);
    return plan;
  }
  private void uniquePlan(String id, String version, String platform, String excluding) {
    boolean duplicate = publications.findByProjectIdOrderByPlannedAtAsc(id).stream()
      .anyMatch(
        x ->
        !x.id.equals(excluding) && x.versionId.equals(version) && x.platform.equalsIgnoreCase(platform) && !"CANCELLED".equals(x.status));
    if (duplicate) throw WorkflowService.conflict("同一成片在此平台已有计划或发布记录，请修改现有计划");
  }
  private Publication pendingPlan(String id, String planId) {
    Publication plan = publications.findById(planId).orElseThrow(WorkflowService::missing);
    if (!id.equals(plan.projectId)) throw WorkflowService.missing();
    if (!"PLANNED".equals(plan.status)) throw WorkflowService.conflict("仅待发布计划可修改或取消");
    return plan;
  }
  @Transactional
  public Publication reschedule(String id, String planId, RescheduleInput i) {
    Project p = access.lock(id);
    access.requireManager(p);
    Publication plan = pendingPlan(id, planId);
    approved(p, plan.versionId);
    uniquePlan(id, plan.versionId, i.platform().strip(), plan.id);
    String previous = plan.platform + " / " + plan.plannedAt;
    plan.platform = i.platform().strip();
    plan.plannedAt = i.plannedAt();
    publications.save(plan);
    event(id, "调整发布计划", previous + " → " + plan.platform + " / " + plan.plannedAt);
    return plan;
  }
  @Transactional
  public Publication cancelPlan(String id, String planId) {
    Project p = access.lock(id);
    access.requireManager(p);
    Publication plan = pendingPlan(id, planId);
    plan.status = "CANCELLED";
    publications.save(plan);
    event(id, "取消发布计划", plan.platform + " / " + plan.plannedAt);
    return plan;
  }
  @Transactional
  public Publication publish(String id, String planId, PublishInput i) {
    Project p = access.lock(id);
    access.requireManager(p);
    Publication plan = publications.findById(planId).orElseThrow(WorkflowService::missing);
    if (!id.equals(plan.projectId)) throw WorkflowService.missing();
    if ("PUBLISHED".equals(plan.status)) {
      if (!Objects.equals(plan.publishedUrl, i.url()))
        throw WorkflowService.conflict("该计划已登记其他链接，请重新读取发布记录");
      return plan;
    }
    if ((i.expectedPlatform() != null && !i.expectedPlatform().equals(plan.platform))
        || (i.expectedPlannedAt() != null && !i.expectedPlannedAt().equals(plan.plannedAt)))
      throw WorkflowService.conflict("发布平台或时间已更改，请重新读取并核对发布计划");
    if (!"PLANNED".equals(plan.status)) throw WorkflowService.conflict("已取消的计划不能发布，请重新创建计划");
    approved(p, plan.versionId);
    java.net.URI uri;
    try {
      uri = java.net.URI.create(i.url());
    }
    catch (Exception e) {
      throw WorkflowService.conflict("请输入有效的发布链接");
    }
    if (uri.getHost() == null || !("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme())))
      throw WorkflowService.conflict("发布链接必须是HTTP或HTTPS网址");
    plan.publishedUrl = i.url();
    plan.publishedAt = LocalDateTime.now();
    plan.status = "PUBLISHED";
    publications.saveAndFlush(plan);
    refresh(p);
    event(id, "登记发布完成", plan.platform);
    return plan;
  }
}
