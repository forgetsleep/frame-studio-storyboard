package com.videoworkflow.service;

import com.videoworkflow.repository.TaskRepository;
import com.videoworkflow.repository.ProjectRepository;
import com.videoworkflow.repository.TopicRepository;
import com.videoworkflow.entity.Task;
import com.videoworkflow.entity.Topic;
import com.videoworkflow.entity.Project;
import com.videoworkflow.dto.WorkflowDtos.*;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class WorkflowService {
  private final TopicRepository topics;
  private final com.videoworkflow.service.PlatformCatalog platforms;
  private final ProjectRepository projects;
  private final TaskRepository tasks;
  private final AccessService access;
  private final AuthService auth;
  private final PipelineService pipeline;
  public WorkflowService(
      com.videoworkflow.service.PlatformCatalog platforms,
      TopicRepository topics,
      ProjectRepository projects,
      TaskRepository tasks,
      AccessService access,
      AuthService auth,
      PipelineService pipeline) {
    this.platforms = platforms;
    this.topics = topics;
    this.projects = projects;
    this.tasks = tasks;
    this.access = access;
    this.auth = auth;
    this.pipeline = pipeline;
  }
  public static ResponseStatusException missing() {
    return new ResponseStatusException(HttpStatus.NOT_FOUND, "记录不存在或无权访问");
  }
  public static ResponseStatusException conflict(String message) {
    return new ResponseStatusException(HttpStatus.CONFLICT, message);
  }
  public List<Topic> topics() {
    return topics.findAllByOrderByCreatedAtDesc().stream()
      .filter(t -> access.manager() || auth.current().id.equals(t.creatorId))
      .toList();
  }
  public List<Project> projects() {
    return projects(false);
  }
  public List<Project> projects(boolean includeArchived) {
    return projects.findAllByOrderByCreatedAtDesc().stream().filter(access::visible).filter(p -> includeArchived || p.archivedAt == null).toList();
  }
  public Project project(String id) {
    return access.read(id);
  }
  public Topic brief(String id) {
    Project project = access.read(id);
    return topics.findById(project.topicId).orElseThrow(WorkflowService::missing);
  }
  public List<Task> tasks(String id) {
    access.read(id);
    return tasks.findByProjectIdOrderByCreatedAtAsc(id);
  }
  public List<Task> mine() {
    return mine(false);
  }
  public List<Task> mine(boolean includeArchived) {
    String user = auth.current().id;
    return tasks.findAll().stream()
      .filter(t -> user.equals(t.assigneeId) && t.status != TaskStatus.DONE)
      .filter(t -> projects.findById(t.projectId).map(p -> access.visible(p) && (includeArchived || p.archivedAt == null)).orElse(false))
      .sorted(Comparator.comparing(t -> t.dueDate))
      .toList();
  }
  public record ArchiveImpact(long unfinishedTasks, long pendingPublications) {
  }
  public ArchiveImpact archiveImpact(String id) {
    access.requireManager(access.read(id));
    return new ArchiveImpact(tasks(id).stream().filter(t -> t.status != TaskStatus.DONE).count(), pipeline.publications(id).stream().filter(p -> "PLANNED".equals(p.status)).count());
  }
  @Transactional
  public Project archive(String id, boolean archive, ArchiveImpact expected) {
    Project p = access.lockIncludingArchived(id);
    access.requireManager(p);
    if (archive == (p.archivedAt != null)) return p;
    if (archive) {
      ArchiveImpact actual = archiveImpact(id);
      if (!actual.equals(expected)) throw conflict("未完成任务或待发布计划数量已变化，请重新查看归档提示");
      p.archivedAt = java.time.LocalDateTime.now();
      p.archivedBy = auth.current().id;
      pipeline.event(id, "归档项目", "操作者ID：" + p.archivedBy + "；保留未完成任务 " + actual.unfinishedTasks() + "、待发布计划 " + actual.pendingPublications() + "；暂停编辑，不取消记录");
    }
    else {
      p.archivedAt = null;
      p.restoredAt = java.time.LocalDateTime.now();
      p.restoredBy = auth.current().id;
      pipeline.event(id, "恢复项目", "操作者ID：" + p.restoredBy + "；恢复列表展示，原阶段与历史记录保留");
    }
    return projects.save(p);
  }
  @Transactional
  public Project start(TopicInput input) {
    platforms.require(input.platform());
    Topic topic = createTopic(input);
    Project project = promote(topic.id);
    project.projectType = input.projectType() == null ? "PERSONAL" : input.projectType();
    project.dueDate = input.dueDate();
    return projects.save(project);
  }

  @Transactional
  public Topic createTopic(TopicInput input) {
    Topic t = new Topic();
    apply(t, input);
    t.creatorId = auth.current().id;
    return topics.save(t);
  }
  private void apply(Topic t, TopicInput i) {
    t.example = i.example();
    t.title = i.title().strip();
    t.description = i.description().strip();
    t.audience = i.audience().strip();
    t.platform = i.platform().strip();
    t.owner = auth.current().displayName;
  }
  @Transactional
  public Topic editTopic(String id, TopicInput input) {
    Topic t = topics.lockById(id).orElseThrow(WorkflowService::missing);
    access.topic(t);
    if (projects.findByTopicId(id).isPresent()) throw conflict("已立项的选题不可修改，请新建选题");
    apply(t, input);
    return topics.save(t);
  }
  @Transactional
  public void deleteTopic(String id) {
    Topic t = topics.lockById(id).orElseThrow(WorkflowService::missing);
    access.topic(t);
    if (projects.findByTopicId(id).isPresent()) throw conflict("已立项的选题不可删除");
    topics.delete(t);
  }
  @Transactional
  public Project updateDeadline(String id, Deadline input) {
    Project project = access.lock(id);
    access.requireManager(project);
    pipeline.requireMutable(project);
    if (!Objects.equals(project.dueDate, input.expectedDueDate()))
      throw conflict("截止日已变化，请刷新后再修改");
    project.dueDate = input.dueDate();
    pipeline.event(id, "调整制作截止日", project.dueDate == null ? "未设置" : project.dueDate.toString());
    return projects.save(project);
  }

  @Transactional
  public Project promote(String id) {
    return promote(id, null);
  }

  @Transactional
  public Project promote(String id, Promotion input) {
    Topic t = topics.lockById(id).orElseThrow(WorkflowService::missing);
    access.topic(t);
    return projects
      .findByTopicId(id)
      .orElseGet(
        () -> {
          Project p = new Project();
          p.topicId = id;
          if (input != null && input.projectType() != null) {
            p.projectType = input.projectType();
            p.dueDate = input.dueDate();
          }
          p.example = t.example;
          p.title = t.title;
          p.owner = t.owner;
          p.ownerId = t.creatorId == null ? auth.current().id : t.creatorId;
          p.platform = t.platform;
          projects.saveAndFlush(p);
          pipeline.event(p.id, "选题立项", p.title);
          return p;
        }
    );
  }
  @Transactional
  public List<Task> initializeTasks(String id, List<TaskInput> inputs) {
    Project p = access.lock(id);
    access.requireManager(p);
    pipeline.requireMutable(p);
    if (!tasks.findByProjectIdOrderByCreatedAtAsc(id).isEmpty())
      throw conflict("项目已有任务，不能重复初始化；请刷新后使用单项添加");
    Set<String> titles = new HashSet<>();
    List<Task> result = new ArrayList<>();
    for (TaskInput input : inputs) {
      String title = input.title().strip();
      if (!titles.add(title.toLowerCase(Locale.ROOT))) throw conflict("模板中的任务名称不能重复");
      if (!access.assignable(p, input.assigneeId())) throw conflict("请先将所有执行人加入项目");
      var account = access.accounts.findById(input.assigneeId()).orElseThrow(WorkflowService::missing);
      Task t = new Task();
      t.projectId = id;
      t.title = title;
      t.assigneeId = account.id;
      t.assignee = account.displayName;
      t.dueDate = input.dueDate();
      t.category = input.category();
      result.add(t);
    }
    tasks.saveAllAndFlush(result);
    pipeline.refresh(p);
    pipeline.event(id, "初始化制作任务", "从模板建立" + result.size() + "项任务");
    return result;
  }
  @Transactional
  public Task createTask(String id, TaskInput input) {
    Project p = access.lock(id);
    access.requireManager(p);
    pipeline.requireMutable(p);
    if (!access.assignable(p, input.assigneeId())) throw conflict("请先将执行人加入项目");
    var account = access.accounts.findById(input.assigneeId()).orElseThrow(WorkflowService::missing);
    Task t = new Task();
    t.projectId = id;
    t.title = input.title().strip();
    t.assigneeId = account.id;
    t.assignee = account.displayName;
    t.dueDate = input.dueDate();
    t.category = input.category();
    tasks.saveAndFlush(t);
    pipeline.refresh(p);
    pipeline.event(id, "新增任务", t.title);
    return t;
  }
  @Transactional
  public Task editTask(String id, String taskId, TaskInput input) {
    Project p = access.lock(id);
    access.requireManager(p);
    pipeline.requireMutable(p);
    Task t = tasks.findById(taskId).orElseThrow(WorkflowService::missing);
    if (!id.equals(t.projectId)) throw missing();
    if (!access.assignable(p, input.assigneeId())) throw conflict("请先将执行人加入项目");
    var user = access.accounts.findById(input.assigneeId()).orElseThrow(WorkflowService::missing);
    t.title = input.title().strip();
    t.assigneeId = user.id;
    t.assignee = user.displayName;
    t.dueDate = input.dueDate();
    t.category = input.category();
    tasks.save(t);
    pipeline.event(id, "编辑任务", t.title);
    return t;
  }
  @Transactional
  public Task updateTask(String id, String taskId, StatusInput input) {
    Project p = access.lock(id);
    pipeline.requireMutable(p);
    Task t = tasks.findById(taskId).orElseThrow(WorkflowService::missing);
    if (!id.equals(t.projectId)) throw missing();
    if (!access.manages(p) && !auth.current().id.equals(t.assigneeId))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "只能更新分配给自己的任务");
    TaskStatus c = t.status, n = input.status();
    boolean allowed = c == n || (c == TaskStatus.TODO && n == TaskStatus.IN_PROGRESS) || (c == TaskStatus.IN_PROGRESS && (n == TaskStatus.TODO || n == TaskStatus.DONE)) || (c == TaskStatus.DONE && n == TaskStatus.IN_PROGRESS);
    if (!allowed) throw conflict("请先开始任务，再标记完成");
    if (c == TaskStatus.DONE && n != TaskStatus.DONE && (t.assigneeId == null || !access.assignable(p, t.assigneeId)))
      throw conflict("原执行人已不在项目内，请先编辑任务并选择新的执行人");
    t.status = n;
    tasks.saveAndFlush(t);
    pipeline.refresh(p);
    if (c != n) pipeline.event(id, "更新任务", t.title + " → " + n);
    return t;
  }
  @Transactional
  public void deleteTask(String id, String taskId) {
    Project p = access.lock(id);
    access.requireManager(p);
    pipeline.requireMutable(p);
    Task t = tasks.findById(taskId).orElseThrow(WorkflowService::missing);
    if (!id.equals(t.projectId)) throw missing();
    tasks.delete(t);
    tasks.flush();
    pipeline.refresh(p);
    pipeline.event(id, "删除任务", t.title);
  }
}
