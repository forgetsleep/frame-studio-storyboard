package com.videoworkflow.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.dto.FrameState;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.FrameItemRepository;
import com.videoworkflow.repository.FrameStarRepository;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/** Team projects are visible to teammates. Editing, approval and management are separate. */
@Service
public class FrameProjectPolicy {
  private final SpaceAccess access;
  private final AuthService auth;
  private final FrameItemRepository items;
  private final FrameStarRepository stars;
  private final ObjectMapper json;

  FrameProjectPolicy(SpaceAccess access, AuthService auth, FrameItemRepository items,
      FrameStarRepository stars, ObjectMapper json) {
    this.access = access;
    this.auth = auth;
    this.items = items;
    this.stars = stars;
    this.json = json;
  }

  private ObjectNode parse(String raw) {
    try {
      return (ObjectNode) json.readTree(raw);
    } catch (java.io.IOException e) {
      throw new IllegalStateException("无法读取项目", e);
    }
  }

  private void permit(boolean ok, String message) {
    if (!ok) throw new ResponseStatusException(FORBIDDEN, message);
  }

  private Set<String> ids(JsonNode node) {
    if (node == null || !node.isArray()) throw new ResponseStatusException(BAD_REQUEST, "请选择有效的项目成员");
    Set<String> result = new LinkedHashSet<>();
    node.forEach(n -> result.add(n.asText()));
    return result;
  }

  private Set<String> approvers(ObjectNode data) {
    return data.has("approverIds") ? ids(data.get("approverIds")) : Set.of();
  }

  // 自身或任一祖先项目已归档的项目 id。归档具有继承性：子项目随父项目只读。
  private Set<String> archivedProjects(Map<String,FrameProject> projects) {
    Set<String> result = new HashSet<>();
    for (var p : projects.values()) {
      var row = p;
      while (row != null) {
        if (parse(row.content).path("archived").asBoolean()) { result.add(p.clientId); break; }
        row = row.parent;
      }
    }
    return result;
  }

  // Check all edits against the original assignments before applying any change from a bulk PUT.
  public void check(FrameWorkspace space, FrameState input, Map<String,FrameProject> projects,
      Map<String,FrameDocument> docs, Map<String,FrameShot> shots) {
    for (var project : input.projects()) {
      var seconds = project.path("seconds");
      if (!seconds.isMissingNode() && (!seconds.isIntegralNumber() || !seconds.canConvertToInt()
          || seconds.intValue() < 1 || seconds.intValue() > 600))
        throw new ResponseStatusException(BAD_REQUEST, "项目时长须为 1 至 600 秒的整数");
      var due = project.path("deadline");
      if (!due.isMissingNode()) {
        if (!due.isTextual()) throw new ResponseStatusException(BAD_REQUEST, "项目截止日期无效");
        if (!due.asText().isEmpty()) {
          try { java.time.LocalDate.parse(due.asText()); }
          catch (java.time.DateTimeException e) { throw new ResponseStatusException(BAD_REQUEST, "项目截止日期无效"); }
        }
      }
    }
    if (!space.team()) {
      // 11.1-R：归档只读对个人空间同样生效（此前仅团队空间校验，直连 API 可改归档内容）。
      // 已完成保护仍仅团队空间：个人空间无审批负担，负责人可直接编辑。
      checkArchived(input, projects, docs, shots, projects.keySet());
      return;
    }
    String actor = auth.current().id;
    boolean admin = !"MEMBER".equals(access.role(space));
    Set<String> managed = new HashSet<>(), editable = new HashSet<>(), approval = new HashSet<>();
    for (var p : projects.values()) {
      if (admin || actor.equals(p.leaderId)) managed.add(p.clientId);
      if (managed.contains(p.clientId) || p.participants.contains(actor)) editable.add(p.clientId);
      if (managed.contains(p.clientId) || approvers(parse(p.content)).contains(actor)) approval.add(p.clientId);
    }
    Set<String> missing = new HashSet<>(projects.keySet());
    for (var data : input.projects()) {
      String id = data.path("id").asText();
      missing.remove(id);
      var prior = projects.get(id);
      if (prior == null) {
        managed.add(id);
        editable.add(id);
        approval.add(id);
        if (!approvers(data).isEmpty()) throw new ResponseStatusException(BAD_REQUEST, "请在创建后分配审批人员");
      } else if (!managed.contains(id)) {
        var original = parse(prior.content);
        permit(Objects.equals(data.path("leaderId").asText(""), Objects.toString(prior.leaderId,""))
            && ids(data.path("participantIds")).equals(prior.participants)
            && approvers(data).equals(approvers(original)), "仅项目负责人或管理员可分配权限");
        for (String key : List.of("name","parent","archived","brief","coverAssetId","platform","seconds","deadline","coverPreset"))
          permit(original.path(key).equals(data.path(key)), "无权管理该项目");
      }
    }
    permit(managed.containsAll(missing), "只能删除有管理权限的项目及子项目");
    for (var data : input.projects()) {
      var existing = projects.get(data.path("id").asText());
      String parent = data.path("parent").asText("");
      if (!parent.isEmpty() && (existing == null || existing.parent == null || !parent.equals(existing.parent.clientId)))
        permit(editable.contains(parent), "无法在只读项目下创建或移入子项目");
    }
    for (var data : input.docs()) {
      var prior = docs.get(data.path("id").asText());
      var assignment = data.path("assignment");
      var old = prior == null ? null : parse(prior.content).path("assignment");
      if ((old == null && assignment.isMissingNode()) || assignment.equals(old)) continue;
      // 小团队三档：分派只有所有者/管理员（新建文档自派给自己除外）。
      permit(admin || (prior == null && actor.equals(assignment.path("owner").asText())
          && assignment.path("reviewer").asText("").isEmpty()), "分派只有所有者和管理员能做");
      if (assignment.isMissingNode()) continue;
      if (!assignment.isObject() || assignment.size()!=3 || !assignment.path("due").isTextual())
        throw new ResponseStatusException(BAD_REQUEST,"任务分工格式不正确");
      for (var key : List.of("owner","reviewer")) {
        var member = assignment.path(key);
        if (!member.isTextual() || (!member.asText().isEmpty() && access.member(space, member.asText())==null))
          throw new ResponseStatusException(BAD_REQUEST,"请选择当前团队的成员");
      }
      var date = assignment.path("due").asText();
      if (!date.isEmpty()) {
        try { java.time.LocalDate.parse(date); }
        catch (java.time.DateTimeException e) { throw new ResponseStatusException(BAD_REQUEST,"截止日期无效"); }
      }
    }
    // 归档项目与已完成文档的保护对所有人（含空间管理员/项目负责人）生效：
    // 只读内容只能先恢复归档，或先由审批人把已完成文档转回制作中，再编辑。
    Map<String,ObjectNode> originals = originals(docs, shots);
    checkArchived(input, projects, docs, shots, managed);
    Set<String> archived = archivedProjects(projects);
    for (var data : input.docs()) {
      String id = data.path("id").asText(), target = data.path("parent").asText();
      var before = originals.get(id);
      if (before == null || archived.contains(target) || archived.contains(before.path("parent").asText()))
        continue;
      if ("已完成".equals(before.path("status").asText())) {
        if (!"已完成".equals(data.path("status").asText()))
          permit(admin, "已完成文档须由所有者或管理员打回");
        else
          permit(body(before).equals(body(data)), "已完成文档为只读，请先转回制作中再编辑");
      }
    }
    for (var data : input.docs()) {
      var before = originals.get(data.path("id").asText());
      Map<String,String> oldStates = new HashMap<>();
      if (before != null) before.path("shots").forEach(shot ->
          oldStates.put(shot.path("id").asText(), shot.path("status").asText("")));
      for (var shot : data.path("shots")) {
        String state = shot.path("status").asText("");
        String old = oldStates.getOrDefault(shot.path("id").asText(), "");
        if (state.equals(old)) continue;
        if (!Set.of("","草稿","制作中","审阅中","已完成").contains(state))
          throw new ResponseStatusException(BAD_REQUEST,"镜头状态无效");
        String parent = data.path("parent").asText();
        boolean approvalChange = "已完成".equals(state) || "已完成".equals(old);
        permit(approvalChange ? approval.contains(parent) : editable.contains(parent),
            "请由有权限的编辑或审批人设置镜头状态");
      }
    }
    // 小团队三档（整空间保存同样强制，防绕过 doc-tasks 接口）：
    // 通过（→已完成）只有所有者，管理员可打回（→要求修改）不可通过；
    // 成员只能推进自己负责的文档（未分派文档仍按项目编辑权限）。
    boolean spaceOwner = "OWNER".equals(access.role(space));
    for (var data : input.docs()) {
      var before = originals.get(data.path("id").asText());
      String next = data.path("status").asText("草稿");
      if (before != null && before.path("status").asText("草稿").equals(next)) continue;
      if ("已完成".equals(next)) permit(spaceOwner, "只有所有者能通过");
      else if ("要求修改".equals(next)) permit(admin, "只有所有者和管理员能打回");
      else if (!admin && before != null) {
        String docOwner = before.path("assignment").path("owner").asText("");
        permit(docOwner.isEmpty() || docOwner.equals(actor), "只能推进分派给自己的文档");
      }
    }
    if (admin) return;
    for (var data : input.docs()) {
      String id = data.path("id").asText(), target = data.path("parent").asText();
      var before = originals.remove(id);
      if (before == null) {
        permit(editable.contains(target), "此项目只允许审阅");
      } else {
        String from = before.path("parent").asText();
        if (!from.equals(target)) permit(managed.contains(from) && editable.contains(target), "无权转移文档");
        if (editable.contains(from) && !approval.contains(from)
            && "已完成".equals(data.path("status").asText()) && !body(before).equals(body(data)))
          throw new ResponseStatusException(FORBIDDEN, "请先将已完成文档转回制作中");
        if (!editable.contains(from))
          permit(body(before).equals(body(data)), "未获编辑权限，无法修改脚本、镜头或版本");
      }
      if (before == null || !before.path("status").equals(data.path("status"))) {
        String next = data.path("status").asText("草稿");
        if (Set.of("已完成","要求修改").contains(next))
          permit(approval.contains(target), "请由审批人或负责人确认审阅结果");
        else permit(editable.contains(target) && Set.of("草稿","制作中","审阅中").contains(next),
            "无权更改制作状态");
      }
    }
    for (var old : originals.values())
      permit(managed.contains(old.path("parent").asText()), "仅项目负责人或管理员可删除文档");
  }


  private Map<String,ObjectNode> originals(Map<String,FrameDocument> docs, Map<String,FrameShot> shots) {
    Map<String,ObjectNode> originals = new HashMap<>();
    for (var doc : docs.values()) {
      var data = parse(doc.content);
      data.putArray("shots");
      originals.put(doc.clientId, data);
    }
    for (var shot : shots.values()) {
      var owner = originals.get(shot.document.clientId);
      if (owner != null) owner.withArray("shots").add(parse(shot.content)); // 孤立镜头跳过，不 500
    }
    return originals;
  }

  /** 归档（含祖先继承）只读：允许归档开关本身；有管理权限者可整项删除已归档项目及其文档，其余变更一律拒绝。 */
  private void checkArchived(FrameState input, Map<String,FrameProject> projects,
      Map<String,FrameDocument> docs, Map<String,FrameShot> shots, Set<String> deletable) {
    Map<String,ObjectNode> originals = originals(docs, shots);
    Set<String> archived = archivedProjects(projects);
    if (archived.isEmpty()) return;
    Set<String> missing = new HashSet<>(projects.keySet());
    for (var data : input.projects()) {
      String id = data.path("id").asText();
      missing.remove(id);
      var prior = projects.get(id);
      if (prior == null || !archived.contains(id)) continue;
      var original = parse(prior.content);
      boolean onlyArchiveToggle =
          Objects.equals(data.path("leaderId").asText(""), Objects.toString(prior.leaderId, ""))
          && ids(data.path("participantIds")).equals(prior.participants)
          && approvers(data).equals(approvers(original))
          && List.of("name","parent","brief","coverAssetId","platform","seconds","deadline","coverPreset")
              .stream().allMatch(key -> original.path(key).equals(data.path(key)));
      permit(onlyArchiveToggle, "已归档项目为只读，请先恢复归档");
    }
    for (String id : missing)
      permit(!archived.contains(id) || deletable.contains(id), "已归档项目为只读，无法删除");
    Set<String> inputDocIds = new HashSet<>();
    for (var data : input.docs()) inputDocIds.add(data.path("id").asText());
    for (var data : input.docs()) {
      String id = data.path("id").asText(), target = data.path("parent").asText();
      var before = originals.get(id);
      if (before == null) {
        permit(!archived.contains(target), "已归档项目为只读，无法新建文档");
        continue;
      }
      if (archived.contains(target) || archived.contains(before.path("parent").asText()))
        permit(body(before).equals(body(data))
            && before.path("status").equals(data.path("status")), "已归档项目为只读，请先恢复归档");
    }
    for (var old : originals.values())
      if (!inputDocIds.contains(old.path("id").asText())) {
        String parent = old.path("parent").asText();
        // 文档随已归档项目整项删除时一并放行；单独删归档文档仍拒绝。
        permit(!archived.contains(parent) || (missing.contains(parent) && deletable.contains(parent)),
            "已归档项目为只读，无法删除文档");
      }
  }

  private ObjectNode body(ObjectNode doc) {
    var value = doc.deepCopy();
    value.remove(List.of("time","comments","status","selected"));
    value.path("shots").forEach(s -> { if (s instanceof ObjectNode row) row.remove(List.of("comments","status")); });
    return value;
  }

  public void assign(FrameProject row, String leader, JsonNode participants, ObjectNode data) {
    var editors = ids(participants);
    if (Objects.equals(leader, row.leaderId) && editors.equals(row.participants)
        && approvers(data).equals(approvers(parse(row.content)))) return;
    var reviewers = approvers(data);
    editors.add(leader);
    var everyone = new HashSet<>(editors);
    everyone.addAll(reviewers);
    if (leader.isBlank() || everyone.stream().anyMatch(id -> access.member(row.workspace,id) == null))
      throw new ResponseStatusException(BAD_REQUEST,"只能指派当前团队内的成员");
    row.leaderId = leader;
    row.participants.clear();
    row.participants.addAll(editors);
  }

  public void removeMember(FrameWorkspace space, String account) {
    stars.deleteByWorkspaceAndAccountId(space, account);
    for (var p : items.load(FrameProject.class, space).values()) {
      p.participants.remove(account);
      if (account.equals(p.leaderId)) {
        p.leaderId = space.proprietor().id;
        p.participants.add(p.leaderId);
      }
      var data = parse(p.content);
      if (data.has("approverIds")) {
        var remaining = new LinkedHashSet<>(approvers(data));
        if (remaining.remove(account)) {
          data.set("approverIds", json.valueToTree(remaining));
          p.update(data.toString(), p.sortIndex);
        }
      }
    }
    for (var doc : items.load(FrameDocument.class, space).values()) {
      var data = parse(doc.content);
      if (data.get("assignment") instanceof ObjectNode assignment) {
        for (String field : List.of("owner","reviewer"))
          if (account.equals(assignment.path(field).asText())) assignment.put(field,"");
        doc.update(data.toString(),doc.sortIndex);
      }
    }
    space.revision++;
  }
}
