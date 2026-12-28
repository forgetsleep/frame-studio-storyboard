package com.videoworkflow.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/**
 * 团队分工工作流（2026-12-27 Julian 验收原型 team-workflow）：
 * 状态是流程结果，没人手动拨：待分派→待开始（分派）→制作中（负责人编辑）
 * →待审阅（提交，锚当前里程碑版本，不自动建版）→已完成（所有者通过）
 * /已打回（所有者或管理员，意见必填锚版本）→修改自动制作中再提交。
 * 已完成所有者可打回重做留记录。权限三档后端强制；受限角色未接通不伪装。
 * 通知进现有 frame_notifications 通道（被分派/待审阅/被打回/已通过）。
 */
@Service
@Transactional
public class FrameShotTaskService {
  static final Set<String> TYPES = Set.of("script", "board", "voice", "preview");
  static final Set<String> STATUSES = Set.of("unassigned", "todo", "doing", "review", "retake", "done");

  private final SpaceAccess access;
  private final AuthService auth;
  private final WorkspaceMembers members;
  private final FrameShotTaskRepository tasks;
  private final FrameNotifications notices;
  private final ObjectMapper json;

  FrameShotTaskService(SpaceAccess access, AuthService auth, WorkspaceMembers members,
      FrameShotTaskRepository tasks, FrameNotifications notices, ObjectMapper json) {
    this.access = access;
    this.auth = auth;
    this.members = members;
    this.tasks = tasks;
    this.notices = notices;
    this.json = json;
  }

  public record Cell(String docId, String shotId, String taskType) {}
  public record Input(String docId, String shotId, String taskType,
      List<String> assignees, String status, String due, String comment,
      String action, String version, String title) {}
  public record Batch(List<Cell> cells, List<String> assignees, String due) {}

  private FrameWorkspace teamSpace() {
    var space = access.current();
    if (space == null || !space.team())
      throw new ResponseStatusException(FORBIDDEN, "镜头分工只在团队空间可用");
    return space;
  }

  private String role(FrameWorkspace space) {
    String role = access.role(space);
    if (role == null) throw new ResponseStatusException(FORBIDDEN, "无权访问此工作空间");
    return role;
  }

  private Set<String> rosterIds(FrameWorkspace space) {
    Set<String> ids = new HashSet<>();
    ids.add(space.proprietor().id);
    for (var row : members.findByWorkspaceOrderByCreatedAt(space)) ids.add(row.account.id);
    return ids;
  }

  private Map<String,Object> view(FrameShotTask t) {
    Map<String,Object> out = new LinkedHashMap<>();
    out.put("docId", t.docId);
    out.put("shotId", t.shotId);
    out.put("taskType", t.taskType);
    out.put("assignees", t.assignees.isBlank() ? List.of() : List.of(t.assignees.split(",")));
    out.put("status", t.status);
    out.put("due", t.due);
    try {
      out.put("comments", json.readTree(t.comments));
    } catch (Exception e) {
      out.put("comments", List.of());
    }
    try {
      out.put("history", json.readTree(t.history == null || t.history.isBlank() ? "[]" : t.history));
    } catch (Exception e) {
      out.put("history", List.of());
    }
    return out;
  }

  public Map<String,Object> list() {
    var space = teamSpace();
    String role = role(space);
    List<Map<String,Object>> out = new ArrayList<>();
    for (var t : tasks.findByWorkspaceOrderByCreatedAt(space)) out.add(view(t));
    return Map.of("role", role, "tasks", out);
  }

  private FrameShotTask cell(FrameWorkspace space, String docId, String shotId, String type) {
    if (docId == null || docId.isBlank() || docId.length() > 64
        || shotId == null || shotId.length() > 64 || !TYPES.contains(type))
      throw new ResponseStatusException(BAD_REQUEST, "任务格子参数不正确");
    var t = tasks.findByWorkspaceAndDocIdAndShotIdAndTaskType(space, docId, shotId, type);
    if (t == null) {
      t = new FrameShotTask();
      t.workspace = space;
      t.docId = docId;
      t.shotId = shotId;
      t.taskType = type;
    }
    return t;
  }

  private List<String> cleanAssignees(FrameWorkspace space, List<String> assignees) {
    if (assignees == null) return List.of();
    var roster = rosterIds(space);
    List<String> out = new ArrayList<>();
    for (String id : assignees) {
      if (id == null || id.isBlank()) continue;
      if (!roster.contains(id))
        throw new ResponseStatusException(BAD_REQUEST, "负责人必须是团队成员");
      if (!out.contains(id)) out.add(id);
    }
    return out;
  }

  private void appendComment(FrameShotTask t, String author, String text) {
    if (text == null || text.isBlank()) return;
    if (text.length() > 2000)
      throw new ResponseStatusException(BAD_REQUEST, "评论太长");
    try {
      ArrayNode arr = t.comments == null || t.comments.isBlank()
          ? json.createArrayNode() : (ArrayNode) json.readTree(t.comments);
      arr.addObject().put("author", author).put("text", text.strip())
          .put("at", Instant.now().toString());
      t.comments = arr.toString();
    } catch (ResponseStatusException e) {
      throw e;
    } catch (Exception e) {
      throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "评论保存失败");
    }
  }

  private void addHistory(FrameShotTask t, String kind, String actor, String version, String text) {
    try {
      ArrayNode arr = t.history == null || t.history.isBlank()
          ? json.createArrayNode() : (ArrayNode) json.readTree(t.history);
      var node = arr.addObject().put("kind", kind).put("by", actor)
          .put("at", Instant.now().toString());
      if (version != null && !version.isBlank()) node.put("version", version.strip());
      if (text != null && !text.isBlank()) node.put("text", text.strip());
      t.history = arr.toString();
    } catch (Exception e) {
      throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "提交历史保存失败");
    }
  }

  private String lastVersion(FrameShotTask t) {
    try {
      var arr = json.readTree(t.history == null || t.history.isBlank() ? "[]" : t.history);
      for (int i = arr.size() - 1; i >= 0; i--)
        if ("submit".equals(arr.get(i).path("kind").asText()))
          return arr.get(i).path("version").asText("");
    } catch (Exception ignored) { }
    return "";
  }

  /** 通知进现有通道：kind 非空的任务通知由 FrameInbox.feed 直接透出。 */
  private void notify(FrameWorkspace space, Collection<String> targets, String actor,
      String kind, String reason, String title, String preview, FrameShotTask t) {
    for (String id : new LinkedHashSet<>(targets)) {
      if (id == null || id.equals(actor)) continue;
      var member = access.member(space, id);
      if (member == null) continue;
      var row = new FrameNotification();
      row.membershipId = member.id;
      row.documentKey = t.docId;
      row.commentId = "";
      row.reason = reason;
      row.kind = kind;
      row.actor = auth.current().displayName;
      row.title = title == null ? "" : title;
      row.preview = preview == null ? "" : preview;
      row.shotId = t.shotId;
      row.taskType = t.taskType;
      notices.save(row);
    }
  }

  private List<String> managers(FrameWorkspace space) {
    List<String> out = new ArrayList<>();
    out.add(space.proprietor().id);
    for (var row : members.findByWorkspaceOrderByCreatedAt(space))
      if ("ADMIN".equals(row.permission) && !out.contains(row.account.id)) out.add(row.account.id);
    return out;
  }

  public Map<String,Object> upsert(Input in) {
    if (in == null) throw new ResponseStatusException(BAD_REQUEST, "请指定任务");
    var space = teamSpace();
    String role = role(space);
    String actor = auth.current().id;
    boolean manager = "OWNER".equals(role) || "ADMIN".equals(role);
    var t = cell(space, in.docId(), in.shotId() == null ? "" : in.shotId(), in.taskType());
    List<String> current = t.assignees.isBlank() ? List.of() : List.of(t.assignees.split(","));
    boolean mine = current.contains(actor);
    String due = in.due() == null ? t.due : in.due();
    if (!due.isEmpty() && !due.matches("\\d{4}-\\d{2}-\\d{2}"))
      throw new ResponseStatusException(BAD_REQUEST, "截止日期格式不正确");
    List<String> next = in.assignees() == null ? current : cleanAssignees(space, in.assignees());
    boolean assignChanged = !next.equals(current);
    boolean dueChanged = !due.equals(t.due);
    String title = in.title() == null || in.title().isBlank() ? t.taskType : in.title().strip();
    String version = in.version() == null ? "" : in.version().strip();
    if (version.length() > 64) throw new ResponseStatusException(BAD_REQUEST, "版本标注太长");

    // 动作：前端传 action；旧客户端只传 status 时按目标状态推导动作。
    String action = in.action() == null ? "" : in.action().strip();
    if (action.isEmpty() && in.status() != null && !in.status().equals(t.status)) {
      action = switch (in.status()) {
        case "doing" -> "edit";
        case "review" -> "submit";
        case "done" -> "approve";
        case "retake" -> "done".equals(t.status) ? "reopen" : "retake";
        default -> "";
      };
    }

    if (!manager && (assignChanged || dueChanged))
      throw new ResponseStatusException(FORBIDDEN, "分派只有所有者和管理员能做");
    if (!manager && !mine && (!action.isEmpty() || (in.comment() != null && !in.comment().isBlank())))
      throw new ResponseStatusException(FORBIDDEN, "只能推进分派给自己的任务");

    List<String> newlyAssigned = next.stream().filter(id -> !current.contains(id)).toList();
    if (assignChanged) {
      t.assignees = String.join(",", next);
      if (!next.isEmpty() && "unassigned".equals(t.status)) t.status = "todo";
      if (next.isEmpty() && Set.of("todo", "doing").contains(t.status)) t.status = "unassigned";
      addHistory(t, "assign", actor, "", String.join(",", next));
      notify(space, newlyAssigned, actor, "assign", "被分派", title, "你被分派了新任务，待开始", t);
    }
    t.due = due;

    switch (action) {
      case "" -> { }
      case "edit" -> {
        if (!mine) throw new ResponseStatusException(FORBIDDEN, "只有负责人能开始编辑");
        if (!Set.of("todo", "retake").contains(t.status))
          throw new ResponseStatusException(BAD_REQUEST, "当前状态不能开始编辑");
        t.status = "doing";
        addHistory(t, "edit", actor, lastVersion(t), "");
      }
      case "submit" -> {
        if (!mine) throw new ResponseStatusException(FORBIDDEN, "只有负责人能提交审阅");
        if (!"doing".equals(t.status))
          throw new ResponseStatusException(BAD_REQUEST, "制作中才能提交审阅");
        t.status = "review";
        // 提交不自动建版：只锚当前里程碑版本标注（Julian 原裁决）。
        addHistory(t, "submit", actor, version, "");
        notify(space, managers(space), actor, "review", "待审阅", title,
            "提交待审阅" + (version.isEmpty() ? "" : "（锚 " + version + "）"), t);
      }
      case "approve" -> {
        if (!"OWNER".equals(role))
          throw new ResponseStatusException(FORBIDDEN, "只有所有者能通过");
        if (!"review".equals(t.status))
          throw new ResponseStatusException(BAD_REQUEST, "待审阅才能通过");
        t.status = "done";
        addHistory(t, "approve", actor, lastVersion(t), "");
        notify(space, next, actor, "approve", "已通过", title, "已通过", t);
      }
      case "retake" -> {
        if (!manager) throw new ResponseStatusException(FORBIDDEN, "只有所有者和管理员能打回");
        if (!"review".equals(t.status))
          throw new ResponseStatusException(BAD_REQUEST, "待审阅才能打回");
        if (in.comment() == null || in.comment().isBlank())
          throw new ResponseStatusException(BAD_REQUEST, "打回必须写意见");
        t.status = "retake";
        addHistory(t, "retake", actor, lastVersion(t), in.comment());
        notify(space, next, actor, "retake", "被打回", title, in.comment().strip(), t);
      }
      case "reopen" -> {
        if (!"OWNER".equals(role))
          throw new ResponseStatusException(FORBIDDEN, "只有所有者能打回重做");
        if (!"done".equals(t.status))
          throw new ResponseStatusException(BAD_REQUEST, "已完成才能打回重做");
        if (in.comment() == null || in.comment().isBlank())
          throw new ResponseStatusException(BAD_REQUEST, "打回重做必须写意见");
        t.status = "retake";
        addHistory(t, "reopen", actor, lastVersion(t), in.comment());
        notify(space, next, actor, "retake", "被打回", title, in.comment().strip(), t);
      }
      default -> throw new ResponseStatusException(BAD_REQUEST, "动作不正确");
    }
    if (in.status() != null && !STATUSES.contains(in.status()))
      throw new ResponseStatusException(BAD_REQUEST, "状态不正确");
    appendComment(t, actor, in.comment());
    return view(tasks.save(t));
  }

  public Map<String,Object> batch(Batch in) {
    if (in == null || in.cells() == null || in.cells().isEmpty() || in.cells().size() > 200)
      throw new ResponseStatusException(BAD_REQUEST, "请指定要批量分派的格子");
    var space = teamSpace();
    String role = role(space);
    if (!"OWNER".equals(role) && !"ADMIN".equals(role))
      throw new ResponseStatusException(FORBIDDEN, "分派只有所有者和管理员能做");
    if (in.due() != null && !in.due().isEmpty() && !in.due().matches("\\d{4}-\\d{2}-\\d{2}"))
      throw new ResponseStatusException(BAD_REQUEST, "截止日期格式不正确");
    String actor = auth.current().id;
    List<String> next = cleanAssignees(space, in.assignees());
    List<Map<String,Object>> out = new ArrayList<>();
    for (var c : in.cells()) {
      var t = cell(space, c.docId(), c.shotId() == null ? "" : c.shotId(), c.taskType());
      List<String> current = t.assignees.isBlank() ? List.of() : List.of(t.assignees.split(","));
      List<String> merged = new ArrayList<>(current);
      for (String id : next) if (!merged.contains(id)) merged.add(id);
      t.assignees = String.join(",", merged);
      if (in.due() != null) t.due = in.due();
      if (!merged.isEmpty() && "unassigned".equals(t.status)) t.status = "todo";
      addHistory(t, "assign", actor, "", String.join(",", merged));
      notify(space, next.stream().filter(id -> !current.contains(id)).toList(), actor,
          "assign", "被分派", t.taskType, "你被分派了新任务，待开始", t);
      out.add(view(tasks.save(t)));
    }
    return Map.of("tasks", out);
  }

}
