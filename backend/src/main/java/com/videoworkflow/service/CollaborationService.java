package com.videoworkflow.service;

import com.videoworkflow.repository.TaskRepository;
import com.videoworkflow.repository.DiscussionRepository;
import com.videoworkflow.entity.Project;
import com.videoworkflow.entity.Discussion;
import com.videoworkflow.enums.*;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CollaborationService {
  private final AccessService access;
  private final PipelineService pipeline;
  private final TaskRepository tasks;
  private final DiscussionRepository discussions;
  CollaborationService(
      AccessService access, PipelineService pipeline, TaskRepository tasks, DiscussionRepository discussions) {
    this.access = access;
    this.pipeline = pipeline;
    this.tasks = tasks;
    this.discussions = discussions;
  }
  public record DiscussionPage(
      List<Discussion> items,
      boolean hasNext,
      int page
  ) {
  }
  public DiscussionPage list(String id, int page, int size) {
    access.read(id);
    if (page < 0 || page > 10000 || size < 1 || size > 50)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "页码须为0至10000，每页1至50条");
    var result = discussions.findByProjectId(
        id, PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt", "id")));
    return new DiscussionPage(result.getContent(), result.hasNext(), page);
  }
  @Transactional
  public Discussion post(String id, String content) {
    access.requireFeedback(access.lock(id));
    var author = access.auth.current();
    Discussion d = new Discussion();
    d.projectId = id;
    d.authorId = author.id;
    d.author = author.displayName;
    d.content = content.strip();
    discussions.save(d);
    pipeline.event(id, "发表项目讨论", "新增一条讨论，请在项目讨论中查看。");
    return d;
  }
  @Transactional
  public Discussion removeDiscussion(String id, String discussionId) {
    Project p = access.lock(id);
    access.requireFeedback(p);
    Discussion d = discussions.findById(discussionId).orElseThrow(WorkflowService::missing);
    if (!id.equals(d.projectId)) throw WorkflowService.missing();
    var current = access.auth.current();
    if (!current.id.equals(d.authorId) && !access.manages(p))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "只能撤回自己的讨论；负责人可移除项目讨论");
    if (d.removedAt != null) return d;
    d.content = "";
    d.removedAt = LocalDateTime.now();
    d.removedBy = current.id;
    discussions.save(d);
    pipeline.event(id, "移除项目讨论", "一条讨论已移除，保留作者与时间记录。");
    return d;
  }
  @Transactional
  public void removeMember(String id, String userId, String reassignTo, boolean leaving) {
    Project p = access.lock(id);
    var current = access.auth.current();
    if (leaving) userId = current.id;
    else access.requireManager(p);
    var target = access.accounts.findById(userId).orElseThrow(WorkflowService::missing);
    if (target.id.equals(p.ownerId) || target.role == Role.MANAGER)
      throw WorkflowService.conflict("项目负责人及工作空间管理员不能移除或退出项目");
    var membership = access.members.findByProjectId(id).stream()
      .filter(m -> m.userId.equals(target.id))
      .findFirst()
      .orElseThrow(WorkflowService::missing);
    var unfinished = tasks.findByProjectIdOrderByCreatedAtAsc(id).stream()
      .filter(t -> target.id.equals(t.assigneeId) && t.status != TaskStatus.DONE)
      .toList();
    if (!unfinished.isEmpty()) {
      if (leaving || reassignTo == null || reassignTo.isBlank())
        throw WorkflowService.conflict("该成员仍有未完成任务，请负责人先完成任务交接");
      if (target.id.equals(reassignTo) || !access.assignable(p, reassignTo))
        throw WorkflowService.conflict("接手人必须是项目内的其他成员");
      var receiver = access.accounts.findById(reassignTo).orElseThrow(WorkflowService::missing);
      for (var task : unfinished) {
        task.assigneeId = receiver.id;
        task.assignee = receiver.displayName;
      }
      tasks.saveAll(unfinished);
      pipeline.event(
          id,
          "交接未完成任务", target.displayName + " → " + receiver.displayName + "，共" + unfinished.size() + "项");
    }
    access.members.delete(membership);
    access.members.flush();
    pipeline.event(id, leaving ? "协作者退出项目" : "移除协作者", target.id + " " + target.displayName);
  }
}
