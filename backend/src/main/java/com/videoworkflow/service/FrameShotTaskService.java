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
 * 镜头×工种分工（2026-12-27 Julian 验收 Kitsu 矩阵，权限三档后端强制）：
 * 所有者分派+批准；管理员分派+退回不批准；成员不分派，只能推进自己任务
 * （制作中/提交待批准）与评论，他人格子只读。受限角色后端尚未接通，不在此伪装。
 * 只写 frame_shot_tasks，不改共享文档、不递增工作空间 revision。
 */
@Service
@Transactional
public class FrameShotTaskService {
  static final Set<String> TYPES = Set.of("script", "board", "voice", "preview");
  static final Set<String> STATUSES = Set.of("unassigned", "doing", "review", "retake", "done");

  private final SpaceAccess access;
  private final AuthService auth;
  private final WorkspaceMembers members;
  private final FrameShotTaskRepository tasks;
  private final ObjectMapper json;

  FrameShotTaskService(SpaceAccess access, AuthService auth, WorkspaceMembers members,
      FrameShotTaskRepository tasks, ObjectMapper json) {
    this.access = access;
    this.auth = auth;
    this.members = members;
    this.tasks = tasks;
    this.json = json;
  }

  public record Cell(String docId, String shotId, String taskType) {}
  public record Input(String docId, String shotId, String taskType,
      List<String> assignees, String status, String due, String comment) {}
  public record Batch(List<Cell> cells, List<String> assignees) {}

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

  public Map<String,Object> upsert(Input in) {
    if (in == null) throw new ResponseStatusException(BAD_REQUEST, "请指定任务");
    var space = teamSpace();
    String role = role(space);
    String actor = auth.current().id;
    boolean manager = "OWNER".equals(role) || "ADMIN".equals(role);
    var t = cell(space, in.docId(), in.shotId() == null ? "" : in.shotId(), in.taskType());
    List<String> current = t.assignees.isBlank() ? List.of() : List.of(t.assignees.split(","));
    boolean mine = current.contains(actor);
    String status = in.status() == null ? t.status : in.status();
    if (!STATUSES.contains(status))
      throw new ResponseStatusException(BAD_REQUEST, "状态不正确");
    String due = in.due() == null ? t.due : in.due();
    if (!due.isEmpty() && !due.matches("\\d{4}-\\d{2}-\\d{2}"))
      throw new ResponseStatusException(BAD_REQUEST, "截止日期格式不正确");
    List<String> next = in.assignees() == null ? current : cleanAssignees(space, in.assignees());

    if (manager) {
      // 批准只有所有者；管理员可分派与退回。
      if ("done".equals(status) && !"OWNER".equals(role))
        throw new ResponseStatusException(FORBIDDEN, "只有所有者能批准");
      if ("retake".equals(status) && !"retake".equals(t.status)
          && (in.comment() == null || in.comment().isBlank()))
        throw new ResponseStatusException(BAD_REQUEST, "退回必须写意见");
    } else {
      // 成员：不分派、不改截止、不批准不退回；只能推进自己任务并评论。
      if (!next.equals(current) || !due.equals(t.due))
        throw new ResponseStatusException(FORBIDDEN, "分派只有所有者和管理员能做");
      if (!mine)
        throw new ResponseStatusException(FORBIDDEN, "只能推进分派给自己的任务");
      if (!Set.of("doing", "review").contains(status) && !status.equals(t.status))
        throw new ResponseStatusException(FORBIDDEN, "成员只能改制作中或提交待批准");
    }
    t.assignees = String.join(",", next);
    // 指派后自动制作中；取消光负责人回待分派（已完成/退回不自动改）。
    if (manager && in.assignees() != null) {
      if (!next.isEmpty() && "unassigned".equals(status)) status = "doing";
      if (next.isEmpty() && "doing".equals(status)) status = "unassigned";
    }
    t.status = status;
    t.due = due;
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
    List<String> next = cleanAssignees(space, in.assignees());
    List<Map<String,Object>> out = new ArrayList<>();
    for (var c : in.cells()) {
      var t = cell(space, c.docId(), c.shotId() == null ? "" : c.shotId(), c.taskType());
      t.assignees = String.join(",", next);
      if (!next.isEmpty() && "unassigned".equals(t.status)) t.status = "doing";
      if (next.isEmpty() && "doing".equals(t.status)) t.status = "unassigned";
      out.add(view(tasks.save(t)));
    }
    return Map.of("tasks", out);
  }
}
