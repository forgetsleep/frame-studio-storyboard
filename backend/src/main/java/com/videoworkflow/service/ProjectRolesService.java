package com.videoworkflow.service;

import org.springframework.stereotype.Service;
import com.videoworkflow.repository.TaskRepository;
import com.videoworkflow.entity.ProjectMember;
import com.videoworkflow.enums.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class ProjectRolesService {
  public final AccessService access;
  public final PipelineService pipeline;
  final TaskRepository tasks;
  ProjectRolesService(AccessService access, PipelineService pipeline, TaskRepository tasks) {
    this.access = access;
    this.pipeline = pipeline;
    this.tasks = tasks;
  }
  public record Permissions(
      boolean manage,
      boolean edit,
      boolean review,
      boolean feedback
  ) {
  }
  public record MemberView(
      String id,
      String username,
      String displayName,
      Role role,
      String projectRole,
      List<String> duties,
      boolean assignable
  ) {
  }
  public record Change(@NotNull ProjectRole projectRole, @NotNull Set<@NotNull Duty> duties) {
  }
  public record Transfer(@NotBlank String userId, @NotBlank String expectedOwnerId) {
  }
  public Permissions permissions(String id) {
    var p = access.read(id);
    return new Permissions(access.manages(p), access.edits(p), access.reviews(p), access.feedback(p));
  }
  public static List<String> duties(ProjectMember m) {
    return m == null || m.duties.isBlank() ? List.of() : List.of(m.duties.split(","));
  }
  ProjectMember membership(String id, String userId) {
    return access.members.findByProjectId(id).stream().filter(m -> m.userId.equals(userId)).findFirst().orElse(null);
  }
  ProjectMember ensureMember(String id, String userId) {
    var m = membership(id, userId);
    if (m == null) {
      m = new ProjectMember();
      m.projectId = id;
      m.userId = userId;
    }
    return m;
  }
  public void change(String id, String userId, @Valid Change input) {
    var p = access.lock(id);
    access.requireManager(p);
    if (!access.belongs(p, userId)) throw WorkflowService.missing();
    var m = ensureMember(id, userId);
    if (p.ownerId.equals(userId) && input.projectRole() != ProjectRole.COLLABORATOR)
      throw WorkflowService.conflict("负责人只能通过明确的负责人转移操作变更；可单独调整职责");
    if (!p.ownerId.equals(userId) && input.projectRole() != ProjectRole.COLLABORATOR && tasks.findByProjectIdOrderByCreatedAtAsc(id).stream().anyMatch(t -> userId.equals(t.assigneeId) && t.status != TaskStatus.DONE))
      throw WorkflowService.conflict("请先交接该成员的未完成任务，再调整为只读或审核角色");
    String previous = m.projectRole + "/" + m.duties;
    m.projectRole = input.projectRole();
    m.duties = input.duties().stream().map(Enum::name).sorted().collect(java.util.stream.Collectors.joining(","));
    access.members.saveAndFlush(m);
    pipeline.event(id,"调整项目权限与职责", userId + " " + previous + " → " + m.projectRole + "/" + m.duties);
  }
  public void transfer(String id, @Valid Transfer input) {
    var p = access.lock(id);
    access.requireManager(p);
    if (!Objects.equals(p.ownerId, input.expectedOwnerId())) throw WorkflowService.conflict("负责人已变化，请刷新后重新确认");
    if (Objects.equals(p.ownerId, input.userId())) throw WorkflowService.conflict("请选择其他成员接任");
    if (!access.belongs(p, input.userId())) throw WorkflowService.conflict("请先将新负责人加入项目");
    var next = access.accounts.findById(input.userId()).orElseThrow(WorkflowService::missing);
    String previous = p.ownerId;
    var former = ensureMember(id, previous);
    former.projectRole = ProjectRole.COLLABORATOR;
    access.members.save(former);
    var incoming = ensureMember(id, next.id);
    incoming.projectRole = ProjectRole.COLLABORATOR;
    access.members.saveAndFlush(incoming);
    p.ownerId = next.id;
    p.owner = next.displayName;
    access.projects.saveAndFlush(p);
    pipeline.event(id,"转移项目负责人", previous + " → " + next.id + "；原负责人保留协作者身份");
  }
}
