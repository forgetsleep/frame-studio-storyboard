package com.videoworkflow.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/**
 * 小团队文档级分工（2026-12-27 Julian 授权大胆删除镜头级界面，后端镜头任务表保留不删数据）：
 * 一个文档一位负责人 + 一位审阅人，字段沿用现有 assignment{owner,reviewer,due} 与 doc.status
 * （草稿=待开始、制作中、审阅中=待审阅、要求修改=已打回、已完成），不新建表、不改数据结构。
 * 权限三档后端强制：所有者/管理员分派，成员只能推进自己负责的文档，
 * 管理员可打回不可通过，通过只有所有者；打回意见必填并记入文档评论。
 * 通知进现有 frame_notifications 通道（被分派/待审阅/被打回/已通过）。
 */
@Service
@Transactional
public class FrameDocTaskService {
  private final SpaceAccess access;
  private final AuthService auth;
  private final WorkspaceMembers members;
  private final FrameItemRepository items;
  private final FrameNotifications notices;
  private final ReviewCommentRepository comments;
  private final ObjectMapper json;

  FrameDocTaskService(SpaceAccess access, AuthService auth, WorkspaceMembers members,
      FrameItemRepository items, FrameNotifications notices,
      ReviewCommentRepository comments, ObjectMapper json) {
    this.access = access;
    this.auth = auth;
    this.members = members;
    this.items = items;
    this.notices = notices;
    this.comments = comments;
    this.json = json;
  }

  public record Input(String docId, String owner, String reviewer, String due,
      String action, String comment, String title) {}

  private ObjectNode parse(String raw) {
    try {
      return (ObjectNode) json.readTree(raw);
    } catch (java.io.IOException e) {
      throw new IllegalStateException("无法读取文档", e);
    }
  }

  private Set<String> rosterIds(FrameWorkspace space) {
    Set<String> ids = new HashSet<>();
    ids.add(space.proprietor().id);
    for (var row : members.findByWorkspaceOrderByCreatedAt(space)) ids.add(row.account.id);
    return ids;
  }

  private List<String> managers(FrameWorkspace space) {
    List<String> out = new ArrayList<>();
    out.add(space.proprietor().id);
    for (var row : members.findByWorkspaceOrderByCreatedAt(space))
      if ("ADMIN".equals(row.permission) && !out.contains(row.account.id)) out.add(row.account.id);
    return out;
  }

  private void notify(FrameWorkspace space, Collection<String> targets, String actor,
      String kind, String reason, String title, String preview, String docId) {
    for (String id : new LinkedHashSet<>(targets)) {
      if (id == null || id.isBlank() || id.equals(actor)) continue;
      var member = access.member(space, id);
      if (member == null) continue;
      var row = new FrameNotification();
      row.membershipId = member.id;
      row.documentKey = docId;
      row.commentId = "";
      row.reason = reason;
      row.kind = kind;
      row.actor = auth.current().displayName;
      String t = title == null ? "" : title.strip();
      row.title = t.length() > 255 ? t.substring(0, 255) : t;
      String p = preview == null ? "" : preview.strip();
      row.preview = p.length() > 512 ? p.substring(0, 512) : p;
      row.shotId = "";
      row.taskType = "";
      notices.save(row);
    }
  }

  public Map<String,Object> upsert(Input in) {
    if (in == null || in.docId() == null || in.docId().isBlank() || in.docId().length() > 64)
      throw new ResponseStatusException(BAD_REQUEST, "请指定文档");
    var space = access.current();
    if (space == null || !space.team())
      throw new ResponseStatusException(FORBIDDEN, "文档分工只在团队空间可用");
    String role = access.role(space);
    if (role == null) throw new ResponseStatusException(FORBIDDEN, "无权访问此工作空间");
    String actor = auth.current().id;
    boolean manager = "OWNER".equals(role) || "ADMIN".equals(role);
    var doc = items.load(FrameDocument.class, space).get(in.docId());
    if (doc == null) throw new ResponseStatusException(NOT_FOUND, "文档不存在");
    var data = parse(doc.content);
    var cur = data.path("assignment");
    String curOwner = cur.path("owner").asText("");
    String curReviewer = cur.path("reviewer").asText("");
    String curDue = cur.path("due").asText("");
    String owner = in.owner() == null ? curOwner : in.owner().strip();
    String reviewer = in.reviewer() == null ? curReviewer : in.reviewer().strip();
    String due = in.due() == null ? curDue : in.due().strip();
    var roster = rosterIds(space);
    for (String id : List.of(owner, reviewer))
      if (!id.isEmpty() && !roster.contains(id))
        throw new ResponseStatusException(BAD_REQUEST, "请选择当前团队的成员");
    if (!due.isEmpty()) {
      try { java.time.LocalDate.parse(due); }
      catch (java.time.DateTimeException e) {
        throw new ResponseStatusException(BAD_REQUEST, "截止日期无效");
      }
    }
    boolean assignChanged = !owner.equals(curOwner) || !reviewer.equals(curReviewer)
        || !due.equals(curDue);
    if ((!owner.equals(curOwner) || !reviewer.equals(curReviewer))
        && !owner.isEmpty() && owner.equals(reviewer))
      throw new ResponseStatusException(BAD_REQUEST, "负责人与审阅人不能是同一人，请换一位审阅人");
    boolean selfReview = !curOwner.isEmpty() && curOwner.equals(curReviewer);
    if (assignChanged && !manager)
      throw new ResponseStatusException(FORBIDDEN, "分派只有所有者和管理员能做");
    String status = data.path("status").asText("草稿");
    String title = in.title() == null || in.title().isBlank() ? doc.name : in.title().strip();
    String action = in.action() == null ? "" : in.action().strip();
    switch (action) {
      case "" -> { }
      case "edit" -> {
        if (selfReview)
          throw new ResponseStatusException(BAD_REQUEST, "自审状态：负责人与审阅人同一人，请改审阅人后再推进");
        if (!actor.equals(curOwner))
          throw new ResponseStatusException(FORBIDDEN, "只有负责人能开始制作");
        if (!Set.of("草稿", "要求修改", "").contains(status))
          throw new ResponseStatusException(BAD_REQUEST, "当前状态不能开始制作");
        status = "制作中";
      }
      case "submit" -> {
        if (selfReview)
          throw new ResponseStatusException(BAD_REQUEST, "自审状态：负责人与审阅人同一人，请改审阅人后再推进");
        if (!actor.equals(curOwner))
          throw new ResponseStatusException(FORBIDDEN, "只有负责人能提交审阅");
        if (!"制作中".equals(status))
          throw new ResponseStatusException(BAD_REQUEST, "制作中才能提交审阅");
        status = "审阅中";
        var targets = new ArrayList<>(managers(space));
        if (!reviewer.isEmpty() && !targets.contains(reviewer)) targets.add(reviewer);
        notify(space, targets, actor, "review", "待审阅", title, "提交待审阅", doc.clientId);
      }
      case "approve" -> {
        if (actor.equals(curOwner))
          throw new ResponseStatusException(FORBIDDEN, "负责人不能通过自己的提交，请审阅人或所有者决策");
        if (!"OWNER".equals(role))
          throw new ResponseStatusException(FORBIDDEN, "只有所有者能通过");
        if (!"审阅中".equals(status))
          throw new ResponseStatusException(BAD_REQUEST, "待审阅才能通过");
        status = "已完成";
        notify(space, List.of(curOwner), actor, "approve", "已通过", title, "已通过", doc.clientId);
      }
      case "retake" -> {
        if (actor.equals(curOwner))
          throw new ResponseStatusException(FORBIDDEN, "负责人不能打回自己的提交，请审阅人或所有者决策");
        if ("审阅中".equals(status)) {
          if (!actor.equals(curReviewer) && !"OWNER".equals(role))
            throw new ResponseStatusException(FORBIDDEN, "只有审阅人或所有者能打回");
        } else if ("已完成".equals(status)) {
          if (!"OWNER".equals(role))
            throw new ResponseStatusException(FORBIDDEN, "只有所有者能打回重做");
        } else {
          throw new ResponseStatusException(BAD_REQUEST, "待审阅或已完成才能打回");
        }
        if (in.comment() == null || in.comment().isBlank())
          throw new ResponseStatusException(BAD_REQUEST, "打回必须写意见");
        if (in.comment().strip().length() > 2000)
          throw new ResponseStatusException(BAD_REQUEST, "打回意见太长");
        status = "要求修改";
        var c = new ReviewComment();
        c.boardKey = space.id + "/" + doc.clientId;
        c.shotId = "";
        c.authorId = actor;
        c.name = auth.current().displayName;
        var membership = access.member(space, actor);
        c.job = membership == null ? "" : membership.job;
        c.team = true;
        c.message = in.comment().strip();
        c.sent = System.currentTimeMillis();
        c.version = data.path("version").asInt(1);
        comments.save(c);
        notify(space, List.of(curOwner), actor, "retake", "被打回", title,
            in.comment().strip(), doc.clientId);
      }
      default -> throw new ResponseStatusException(BAD_REQUEST, "动作不正确");
    }
    if (assignChanged) {
      var assignment = data.withObject("/assignment");
      assignment.put("owner", owner).put("reviewer", reviewer).put("due", due);
      if (!owner.isEmpty() && !owner.equals(curOwner))
        notify(space, List.of(owner), actor, "assign", "被分派", title,
            "你被分派为负责人，待开始", doc.clientId);
      if (!reviewer.isEmpty() && !reviewer.equals(curReviewer))
        notify(space, List.of(reviewer), actor, "assign", "被分派", title,
            "你被分派为审阅人", doc.clientId);
    }
    data.put("status", status);
    data.putArray("comments");
    doc.update(data.toString(), doc.sortIndex);
    space.revision++;
    Map<String,Object> out = new LinkedHashMap<>();
    out.put("docId", doc.clientId);
    out.put("status", status);
    out.put("assignment", Map.of("owner", owner, "reviewer", reviewer, "due", due));
    out.put("revision", space.revision);
    out.put("role", role);
    return out;
  }
}
