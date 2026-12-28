package com.videoworkflow.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.dto.FrameState;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.FrameItemRepository;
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
  private final ObjectMapper json;

  FrameProjectPolicy(SpaceAccess access, AuthService auth, FrameItemRepository items, ObjectMapper json) {
    this.access = access;
    this.auth = auth;
    this.items = items;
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

  // Check all edits against the original assignments before applying any change from a bulk PUT.
  public void check(FrameWorkspace space, FrameState input, Map<String,FrameProject> projects,
      Map<String,FrameDocument> docs, Map<String,FrameShot> shots) {
    if (!space.team()) return;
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
        if (!editable.contains(id))
          permit(original.path("entities").equals(data.path("entities")), "无权编辑项目资产库");
        permit(Objects.equals(data.path("leaderId").asText(""), Objects.toString(prior.leaderId,""))
            && ids(data.path("participantIds")).equals(prior.participants)
            && approvers(data).equals(approvers(original)), "仅项目负责人或管理员可分配权限");
        for (String key : List.of("name","parent","archived","brief","coverAssetId"))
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
    if (admin) return;
    Map<String,ObjectNode> originals = new HashMap<>();
    for (var doc : docs.values()) {
      var data = parse(doc.content);
      data.putArray("shots");
      originals.put(doc.clientId, data);
    }
    for (var shot : shots.values())
      originals.get(shot.document.clientId).withArray("shots").add(parse(shot.content));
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

  private ObjectNode body(ObjectNode doc) {
    var value = doc.deepCopy();
    value.remove(List.of("time","comments","status","selected"));
    value.path("shots").forEach(s -> { if (s instanceof ObjectNode row) row.remove("comments"); });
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
    space.revision++;
  }
}
