package com.videoworkflow.service;

import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.entity.Account;
import com.videoworkflow.repository.MemberRepository;
import com.videoworkflow.repository.ProjectRepository;
import com.videoworkflow.entity.Topic;
import com.videoworkflow.entity.Project;
import com.videoworkflow.enums.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AccessService {
  public final AuthService auth;
  public final ProjectRepository projects;
  public final MemberRepository members;
  public final AccountRepository accounts;
  AccessService(
      AuthService auth, ProjectRepository projects, MemberRepository members, AccountRepository accounts) {
    this.auth = auth;
    this.projects = projects;
    this.members = members;
    this.accounts = accounts;
  }
  public boolean manager() {
    return auth.current().role == Role.MANAGER;
  }
  public boolean visible(Project p) {
    Account a = auth.current();
    return a.role == Role.MANAGER || a.id.equals(p.ownerId) || members.existsByProjectIdAndUserId(p.id, a.id);
  }
  public Project read(String id) {
    Project p = projects.findById(id).orElseThrow(WorkflowService::missing);
    if (!visible(p)) throw WorkflowService.missing();
    return p;
  }
  public Project lock(String id) {
    Project p = lockIncludingArchived(id);
    requireActive(p);
    return p;
  }
  public void requireActive(Project p) {
    if (p.archivedAt != null) throw WorkflowService.conflict("项目已归档，请先由负责人或管理员恢复；历史记录仍可查看");
  }
  public Project lockIncludingArchived(String id) {
    Project p = projects.lockById(id).orElseThrow(WorkflowService::missing);
    if (!visible(p)) throw WorkflowService.missing();
    return p;
  }
  public boolean manages(Project p) {
    Account a = auth.current();
    return a.role == Role.MANAGER || a.id.equals(p.ownerId);
  }
  public void requireManager(Project p) {
    if (!manages(p)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅项目负责人或管理员可以操作");
  }
  public ProjectRole projectRole(Project p, String userId) {
    return members.findByProjectId(p.id).stream().filter(m -> m.userId.equals(userId))
      .map(m -> m.projectRole).findFirst().orElse(null);
  }
  public boolean edits(Project p) {
    return manages(p) || projectRole(p, auth.current().id) == ProjectRole.COLLABORATOR;
  }
  public boolean reviews(Project p) {
    return manages(p) || projectRole(p, auth.current().id) == ProjectRole.REVIEWER;
  }
  public boolean feedback(Project p) {
    return edits(p) || reviews(p);
  }
  public void requireEdit(Project p) {
    if (!edits(p)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "当前项目角色不能编辑制作内容");
  }
  public void requireReview(Project p) {
    if (!reviews(p)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅负责人、管理员或审核者可以审核");
  }
  public void requireFeedback(Project p) {
    if (!feedback(p)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "只读访客不能发表或移除反馈");
  }
  public boolean assignable(Project p, String userId) {
    return accounts.findById(userId).map(a -> a.role == Role.MANAGER || a.id.equals(p.ownerId) || projectRole(p, userId) == ProjectRole.COLLABORATOR).orElse(false);
  }
  public boolean belongs(Project p, String userId) {
    return accounts
      .findById(userId)
      .map(
        a ->
        a.role == Role.MANAGER || a.id.equals(p.ownerId) || members.existsByProjectIdAndUserId(p.id, a.id))
      .orElse(false);
  }
  public void topic(Topic t) {
    if (!manager() && !auth.current().id.equals(t.creatorId)) throw WorkflowService.missing();
  }
}
