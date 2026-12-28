package com.videoworkflow.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.videoworkflow.dto.FrameState;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.util.*;
import java.util.function.Consumer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional
public class FrameVersionService {
  private final AuthService auth;
  private final FrameService frames;
  private final FrameAssetService assets;
  private final FrameVersionRepository history;
  private final ObjectMapper json;
  private final SpaceAccess access;
  private final FrameVersionCheckpointRepository checkpoints;
  private final FrameNotifications notices;

  public FrameVersionService(AuthService auth, FrameService frames,FrameAssetService assets,
      FrameVersionRepository history,ObjectMapper json,SpaceAccess access,
      FrameVersionCheckpointRepository checkpoints, FrameNotifications notices) {
    this.auth = auth;
    this.frames = frames;
    this.assets = assets;
    this.history = history;
    this.json = json;
    this.access = access;
    this.checkpoints = checkpoints;
    this.notices = notices;
  }

  /**
   * 极简轮次版通知（2026-12-27 修正版）：提交新版通知所有者，退回/批准通知建版人，
   * 走现有 frame_notifications 通道；自己触发不通知自己。退回同时 syncDocStatus
   * 置要求修改，文档级分工待办据此出现（意见即待办内容）。
   */
  private void notifyVersion(FrameWorkspace space, String targetId, String kind,
      String reason, String title, String preview, String docId) {
    var actor = auth.current();
    if (targetId == null || targetId.isBlank() || targetId.equals(actor.id)) return;
    var member = access.member(space, targetId);
    if (member == null) return;
    var row = new FrameNotification();
    row.membershipId = member.id;
    row.documentKey = docId;
    row.commentId = "";
    row.reason = reason;
    row.kind = kind;
    row.actor = actor.displayName;
    row.title = title.length() > 255 ? title.substring(0, 255) : title;
    row.preview = preview.length() > 512 ? preview.substring(0, 512) : preview;
    row.shotId = "";
    row.taskType = "";
    notices.save(row);
  }

  public record Command(String workspaceId, Long revision, String note, Integer restore, String name,
      Boolean personal) {}
  public record Result(long revision,ObjectNode data) {}

  private ObjectNode parse(FrameVersion row) {
    try { return (ObjectNode)json.readTree(row.snapshot); }
    catch (java.io.IOException e) { throw new IllegalStateException(e); }
  }

  private ObjectNode doc(FrameState state,String id) {
    return state.docs().stream().filter(d -> d.path("id").asText().equals(id))
        .findFirst().orElseThrow(() -> new ResponseStatusException(NOT_FOUND,"文档不存在"));
  }

  public List<ObjectNode> list(String id) {
    var space = frames.current();
    return history.findByWorkspaceAndDocIdOrderByVersionNoDesc(space,id)
        .stream().map(this::parse).toList();
  }

  private String clean(String text, int max) {
    String value = Objects.toString(text, "").strip();
    if (value.length() > max) throw new ResponseStatusException(BAD_REQUEST, "版本名称或说明过长");
    return value;
  }

  private record RestoreInfo(int source, int backup) {}

  private void snapshot(FrameWorkspace space, ObjectNode doc, String name, String note, boolean imported) {
    snapshot(space, doc, name, note, imported, null);
  }

  private void snapshot(FrameWorkspace space, ObjectNode doc, String name, String note,
      boolean imported, RestoreInfo restore) {
    var row = new FrameVersion();
    row.workspace = space;
    row.docId = doc.path("id").asText();
    row.versionNo = doc.path("version").asInt(1);
    var creator = auth.current();
    String label = clean(name, 80);
    var value = json.createObjectNode()
        .put("name", label.isBlank() ? "版本 " + row.versionNo : label)
        .put("note", clean(note, 1000))
        .put("at", System.currentTimeMillis())
        .put("authorId", creator.id)
        .put("authorName", creator.displayName)
        .put("imported", imported);
    if (restore != null) {
      value.put("restoredFrom", restore.source()).put("backupVersion", restore.backup());
    }
    var copy=doc.deepCopy();
    // 快照数据自带版本号：旧文档可能没有 version 字段，缺失时恢复校验会误判。
    copy.put("version", row.versionNo);
    if(!imported) {
      copy.putArray("comments");
      copy.path("shots").forEach(s->((ObjectNode)s).putArray("comments"));
    }
    value.set("data",copy);
    row.snapshot = value.toString();
    history.save(row);
  }

  public record ImportDraft(@jakarta.validation.Valid FrameState state,List<ObjectNode> history) {}

  public Map<String,Long> importDraft(ImportDraft input) {
    var existing = frames.read();
    var space = frames.current();
    for (var snapshot : input.history()) {
      if (!(snapshot.get("data") instanceof ObjectNode data))
        throw new ResponseStatusException(BAD_REQUEST,"历史数据格式不正确");
      String id = data.path("id").asText();
      var draft = doc(input.state(),id);
      if (existing.docs().stream().anyMatch(item -> item.path("id").asText().equals(id))
          || data.path("version").asInt() < 1
          || data.path("version").asInt()>=draft.path("version").asInt()
          || !data.path("parent").equals(draft.path("parent"))
          || !data.path("type").equals(draft.path("type"))
          || !data.path("shots").isArray())
        throw new ResponseStatusException(BAD_REQUEST,"只能为导入的新文档附带历史");
      assets.validate(data,space,true);
      snapshot(space, data, snapshot.path("name").asText(""), snapshot.path("note").asText(""), true);
    }
    return Map.of("revision",frames.save(input.state()));
  }

  // 个人版内容指纹：忽略版本号、状态、时间、评论与界面状态，只比内容本身。
  // 相同内容只留一份快照，避免回退/建版产生重复版本占号。
  private String canonical(JsonNode doc) {
    var copy = doc.deepCopy();
    if (copy instanceof ObjectNode node) {
      for (String key : List.of("version", "versionName", "basedOn", "status", "time",
          "comments", "assignment", "selected", "order", "hidden")) node.remove(key);
      for (var shot : node.path("shots"))
        if (shot instanceof ObjectNode s) s.remove("comments");
    }
    return copy.toString();
  }

  private boolean knownContent(FrameWorkspace space, String id, String fingerprint) {
    return history.findByWorkspaceAndDocIdOrderByVersionNoDesc(space, id).stream()
        .anyMatch(row -> fingerprint.equals(canonical(parse(row).path("data"))));
  }

  public Result commit(String id,Command input) {
    var space = frames.current();
    if (!space.id.equals(input.workspaceId())) throw new ResponseStatusException(FORBIDDEN,"空间不匹配");
    if (!Objects.equals(space.revision,input.revision())) throw new ResponseStatusException(CONFLICT,"版本冲突，请刷新");
    var state = frames.read();
    var current = doc(state,id);
    int next = current.path("version").asInt(1)+1;
    boolean personal = Boolean.TRUE.equals(input.personal());
    if (input.restore() == null) {
      if (personal && knownContent(space, id, canonical(current))) {
        // 内容与已有版本相同：不重复建版，只把名字给当前稿。
        String label = clean(input.name(), 80);
        if (!label.isBlank()) current.put("versionName", label);
        long revision = frames.saveVersion(state);
        return new Result(revision, doc(frames.read(), id));
      }
      // 个人版名字给新稿：被定格的旧版保留它自己的名字。
      snapshot(space, current,
          personal ? current.path("versionName").asText("") : input.name(),
          input.note(), false);
      if (personal) {
        current.put("versionName", clean(input.name(), 80));
        current.remove("basedOn");
      }
    } else {
      int backup = next - 1;
      int source = input.restore();
      if (source <= 0 || source >= backup) {
        throw new ResponseStatusException(BAD_REQUEST, "只能恢复早于当前稿的版本");
      }
      var chosen = history.findByWorkspaceAndDocIdAndVersionNo(space, id, source)
          .map(this::parse)
          .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "历史版本不存在"));
      if (!(chosen.get("data") instanceof ObjectNode restored)
          || !id.equals(restored.path("id").asText())
          || restored.path("version").asInt(source) != source
          || !current.path("type").equals(restored.path("type"))) {
        throw new ResponseStatusException(CONFLICT, "历史内容与当前文档不匹配");
      }
      assets.validate(restored,space,true);
      for (var shot : restored.path("shots")) {
        for (var image : shot.path("images")) {
          for (String field : List.of("scenes","sources")) {
            var links = state.preferences().path(field).path(image.asText());
            assets.validate(links,space,true);
          }
        }
      }
      if (personal && canonical(restored).equals(canonical(current))) {
        // 内容与当前相同：已经在这一版上，不产生任何新版本。
        return new Result(space.revision, current);
      }
      // 恢复稿和恢复前稿分别保留各自的修订序列，不把将来的修订写回旧快照。
      // 个人版：当前内容已在历史里就不重复备份；恢复稿直接成为新工作稿，
      // 不再连建「恢复自 vN」快照，一次回退至多多一份版本。
      if (!personal || !knownContent(space, id, canonical(current)))
        snapshot(space, current, "恢复前自动保存", "恢复 v" + source + " 前的当前稿", false);
      restored.remove("assignment");
      if (current.has("assignment")) restored.set("assignment",current.get("assignment"));
      restored.set("parent",current.get("parent"));
      if (personal) {
        restored.put("status","草稿").put("version",next)
            .put("versionName", "基于 v" + source).put("basedOn", source);
        state.docs().set(state.docs().indexOf(current),restored);
        current = restored;
        frames.versionEvent(space,id,true);
        long revision=frames.saveVersion(state);
        return new Result(revision,doc(frames.read(),id));
      }
      restored.put("status","草稿").put("version",next++);
      state.docs().set(state.docs().indexOf(current),restored);
      current = restored;
      snapshot(space, current, "恢复自 v" + source, "恢复前的内容保留在 v" + backup,
          false, new RestoreInfo(source, backup));
    }
    current.put("version",next);
    frames.versionEvent(space,id,input.restore()!=null);
    long revision=frames.saveVersion(state);
    return new Result(revision,doc(frames.read(),id));
  }

  // ---------- 团队版 Figma 式版本历史（2026-12-27 Julian 定版） ----------
  // 里程碑 = frame_versions 手动建版（snapshot JSON 带 kind/status/description/
  // locked/approvedBy/approvedAt 元数据，旧行缺省按 data.status 映射）；
  // 检查点 = frame_version_checkpoints 自动快照（有改动至多 15 分钟一个）。
  // 权限：批准只有所有者（Julian 裁决，覆盖项目 approver）；恢复/改信息/
  // 退回/删信息所有者+管理员；建里程碑/检查点/提交审阅/复制任意团队成员。
  // 个人空间一律 403，个人版仍走上面的 commit/list。

  public record CheckpointInput(String summary, Boolean force) {}
  public record MilestoneInput(String title, String description) {}
  public record ReturnInput(String opinion) {}
  public record NodeRef(String kind, String ref) {}

  private static final long CHECKPOINT_INTERVAL_MS = 15 * 60_000L;

  private FrameWorkspace teamSpace() {
    var space = frames.current();
    if (!space.team())
      throw new ResponseStatusException(FORBIDDEN, "版本历史只在团队空间可用");
    role(space);
    return space;
  }

  private String role(FrameWorkspace space) {
    String role = access.role(space);
    if (role == null) throw new ResponseStatusException(FORBIDDEN, "无权访问此工作空间");
    return role;
  }

  private void requireManager(String role) {
    if (!"OWNER".equals(role) && !"ADMIN".equals(role))
      throw new ResponseStatusException(FORBIDDEN, "只有所有者和管理员能做");
  }

  private ObjectNode parseText(String text) {
    try { return (ObjectNode) json.readTree(text); }
    catch (java.io.IOException e) { throw new IllegalStateException(e); }
  }

  /** 文档状态 → 里程碑状态。 */
  private String mapStatus(String docStatus) {
    return switch (Objects.toString(docStatus, "")) {
      case "审阅中" -> "待审阅";
      case "已完成" -> "已批准";
      case "要求修改" -> "已退回";
      default -> "制作中";
    };
  }

  private ObjectNode milestoneNode(FrameVersion row) {
    var snap = parse(row);
    String title = snap.path("title").asText("");
    if (title.isBlank()) title = snap.path("name").asText("");
    String description = snap.hasNonNull("description")
        ? snap.path("description").asText("") : snap.path("note").asText("");
    String status = snap.path("status").asText("");
    if (status.isBlank()) status = mapStatus(snap.path("data").path("status").asText(""));
    var node = json.createObjectNode()
        .put("kind", "milestone")
        .put("ref", String.valueOf(row.versionNo))
        .put("versionNo", row.versionNo)
        .put("title", title)
        .put("description", description)
        .put("status", status)
        .put("at", snap.path("at").asLong(0))
        .put("authorId", snap.path("authorId").asText(""))
        .put("authorName", snap.path("authorName").asText(""))
        .put("summary", snap.path("summary").asText(""))
        .put("locked", snap.path("locked").asBoolean(false))
        .put("approvedBy", snap.path("approvedBy").asText(""))
        .put("approvedByName", snap.path("approvedByName").asText(""))
        .put("approvedAt", snap.path("approvedAt").asLong(0))
        .put("returnedBy", snap.path("returnedBy").asText(""))
        .put("returnedByName", snap.path("returnedByName").asText(""))
        .put("returnedAt", snap.path("returnedAt").asLong(0))
        .put("returnOpinion", snap.path("returnOpinion").asText(""));
    node.set("data", snap.path("data").isObject()
        ? snap.path("data").deepCopy() : json.createObjectNode());
    return node;
  }

  private ObjectNode checkpointNode(FrameVersionCheckpoint row) {
    var node = json.createObjectNode()
        .put("kind", "checkpoint")
        .put("ref", row.id)
        .putNull("versionNo")
        .put("title", "")
        .put("description", "")
        .put("status", "")
        .put("at", row.at)
        .put("authorId", row.authorId)
        .put("authorName", row.authorName)
        .put("summary", row.summary)
        .put("locked", false);
    node.set("data", parseText(row.snapshot));
    return node;
  }

  /** 里程碑 + 检查点合并，按 at 倒序；同毫秒里程碑在前（稳定排序）。 */
  private List<ObjectNode> timelineNodes(FrameWorkspace space, String id) {
    List<ObjectNode> nodes = new ArrayList<>();
    history.findByWorkspaceAndDocIdOrderByVersionNoDesc(space, id)
        .forEach(row -> nodes.add(milestoneNode(row)));
    checkpoints.findByWorkspaceAndDocIdOrderByAtDesc(space, id)
        .forEach(row -> nodes.add(checkpointNode(row)));
    nodes.sort(Comparator.comparingLong((ObjectNode n) -> n.path("at").asLong()).reversed());
    return nodes;
  }

  public ObjectNode timeline(String id) {
    var space = teamSpace();
    doc(frames.read(), id);
    var out = json.createObjectNode().put("role", role(space));
    var nodes = out.putArray("nodes");
    timelineNodes(space, id).forEach(nodes::add);
    return out;
  }

  /** 快照拷贝：评论清空，与里程碑一致（评论在当前 doc 单源保存）。 */
  private ObjectNode snapshotCopy(ObjectNode docData) {
    var copy = docData.deepCopy();
    copy.putArray("comments");
    for (var shot : copy.path("shots"))
      if (shot instanceof ObjectNode s) s.putArray("comments");
    return copy;
  }

  private FrameVersionCheckpoint saveCheckpoint(FrameWorkspace space, String id,
      ObjectNode docData, String summary) {
    var row = new FrameVersionCheckpoint();
    row.workspace = space;
    row.docId = id;
    row.summary = clean(summary, 500);
    var creator = auth.current();
    row.authorId = creator.id;
    row.authorName = creator.displayName;
    row.at = System.currentTimeMillis();
    row.snapshot = snapshotCopy(docData).toString();
    return checkpoints.save(row);
  }

  public ObjectNode createCheckpoint(String id, CheckpointInput input) {
    var space = teamSpace();
    var current = doc(frames.read(), id);
    boolean force = input != null && Boolean.TRUE.equals(input.force());
    var nodes = timelineNodes(space, id);
    var out = json.createObjectNode();
    // 与最新节点内容相同不重复存；距上个检查点不足 15 分钟且非 force 不存。
    if (!nodes.isEmpty()
        && canonical(current).equals(canonical(nodes.get(0).path("data"))))
      return out.put("created", false);
    if (!force) {
      long latest = nodes.stream()
          .filter(n -> "checkpoint".equals(n.path("kind").asText()))
          .mapToLong(n -> n.path("at").asLong()).max().orElse(0);
      if (latest > 0 && System.currentTimeMillis() - latest < CHECKPOINT_INTERVAL_MS)
        return out.put("created", false);
    }
    var row = saveCheckpoint(space, id, current,
        input == null ? "" : Objects.toString(input.summary(), ""));
    out.put("created", true);
    out.set("node", checkpointNode(row));
    return out;
  }

  private int maxMilestoneNo(FrameWorkspace space, String id) {
    return history.findByWorkspaceAndDocIdOrderByVersionNoDesc(space, id).stream()
        .mapToInt(row -> row.versionNo).max().orElse(0);
  }

  private FrameVersion writeMilestone(FrameWorkspace space, String id, int versionNo,
      ObjectNode docData, String title, String description, String status,
      String authorId, String authorName, long at) {
    var row = new FrameVersion();
    row.workspace = space;
    row.docId = id;
    row.versionNo = versionNo;
    String label = clean(title, 80);
    String note = clean(description, 1000);
    var copy = snapshotCopy(docData);
    copy.put("version", versionNo);
    copy.put("versionName", label);
    var value = json.createObjectNode()
        .put("kind", "milestone")
        .put("name", label.isBlank() ? "版本 " + versionNo : label)
        .put("title", label)
        .put("note", note)
        .put("description", note)
        .put("status", status)
        .put("summary", "")
        .put("locked", false)
        .put("at", at)
        .put("authorId", authorId)
        .put("authorName", authorName)
        .put("imported", false);
    value.set("data", copy);
    row.snapshot = value.toString();
    return history.save(row);
  }

  public ObjectNode createMilestone(String id, MilestoneInput input) {
    var space = teamSpace();
    var state = frames.read();
    var current = doc(state, id);
    String title = input == null ? "" : Objects.toString(input.title(), "");
    String description = input == null ? "" : Objects.toString(input.description(), "");
    int maxExisting = maxMilestoneNo(space, id);
    int no = Math.max(maxExisting, current.path("version").asInt(1));
    if (no <= maxExisting) no = maxExisting + 1;
    var creator = auth.current();
    var row = writeMilestone(space, id, no, current, title, description,
        mapStatus(current.path("status").asText("")),
        creator.id, creator.displayName, System.currentTimeMillis());
    current.put("version", no);
    current.put("versionName", clean(title, 80));
    current.remove("basedOn");
    frames.versionEvent(space, id, false);
    long revision = frames.saveVersion(state);
    var out = json.createObjectNode().put("revision", revision);
    out.set("data", doc(frames.read(), id));
    out.set("node", milestoneNode(row));
    return out;
  }

  private FrameVersion milestoneRow(FrameWorkspace space, String id, int no) {
    return history.findByWorkspaceAndDocIdAndVersionNo(space, id, no)
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "里程碑不存在"));
  }

  private FrameVersionCheckpoint checkpointRow(FrameWorkspace space, String id, String cid) {
    if (cid == null || cid.isBlank())
      throw new ResponseStatusException(BAD_REQUEST, "请指定检查点");
    return checkpoints.findByWorkspaceAndDocIdAndId(space, id, cid)
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "检查点不存在"));
  }

  private void updateMilestone(FrameVersion row, Consumer<ObjectNode> edit) {
    var snap = parse(row);
    snap.put("kind", "milestone");
    edit.accept(snap);
    row.snapshot = snap.toString();
    history.save(row);
  }

  /** 里程碑状态同步回当前 doc（仅当 doc 正停在该版本号上）。 */
  private void syncDocStatus(String id, int no, String docStatus) {
    var state = frames.read();
    var current = doc(state, id);
    if (current.path("version").asInt(1) == no
        && !docStatus.equals(current.path("status").asText(""))) {
      current.put("status", docStatus);
      frames.saveVersion(state);
    }
  }

  public ObjectNode patchMilestone(String id, int no, MilestoneInput input) {
    var space = teamSpace();
    requireManager(role(space));
    var row = milestoneRow(space, id, no);
    String title = clean(input == null ? "" : Objects.toString(input.title(), ""), 80);
    String description =
        clean(input == null ? "" : Objects.toString(input.description(), ""), 1000);
    updateMilestone(row, snap -> snap
        .put("title", title)
        .put("name", title.isBlank() ? "版本 " + no : title)
        .put("description", description)
        .put("note", description));
    return milestoneNode(row);
  }

  public ObjectNode approveMilestone(String id, int no) {
    var space = teamSpace();
    if (!"OWNER".equals(role(space)))
      throw new ResponseStatusException(FORBIDDEN, "只有所有者能批准");
    var row = milestoneRow(space, id, no);
    var actor = auth.current();
    updateMilestone(row, snap -> snap
        .put("status", "已批准")
        .put("locked", true)
        .put("approvedBy", actor.id)
        .put("approvedByName", actor.displayName)
        .put("approvedAt", System.currentTimeMillis())
        .put("returnedBy", "").put("returnedByName", "")
        .put("returnedAt", 0).put("returnOpinion", ""));
    syncDocStatus(id, no, "已完成");
    notifyVersion(space, parse(row).path("authorId").asText(""), "approve", "已通过",
        "v" + no + " 已批准", "所有者已批准并锁定 v" + no, id);
    return milestoneNode(row);
  }

  public ObjectNode returnMilestone(String id, int no, ReturnInput input) {
    var space = teamSpace();
    requireManager(role(space));
    String opinion = input == null ? "" : Objects.toString(input.opinion(), "").strip();
    if (opinion.isBlank())
      throw new ResponseStatusException(BAD_REQUEST, "退回必须写意见");
    if (opinion.length() > 1000)
      throw new ResponseStatusException(BAD_REQUEST, "退回意见过长");
    var row = milestoneRow(space, id, no);
    var actor = auth.current();
    updateMilestone(row, snap -> {
      String description = snap.hasNonNull("description")
          ? snap.path("description").asText("") : snap.path("note").asText("");
      String appended = (description.isBlank() ? "" : description + "\n")
          + "退回意见：" + opinion;
      snap.put("status", "已退回").put("locked", false)
          .put("description", appended).put("note", appended)
          .put("returnedBy", actor.id)
          .put("returnedByName", actor.displayName)
          .put("returnedAt", System.currentTimeMillis())
          .put("returnOpinion", opinion)
          .put("approvedBy", "").put("approvedByName", "")
          .put("approvedAt", 0);
    });
    syncDocStatus(id, no, "要求修改");
    notifyVersion(space, parse(row).path("authorId").asText(""), "retake", "被打回",
        "v" + no + " 被退回", opinion, id);
    return milestoneNode(row);
  }

  public ObjectNode submitMilestone(String id, int no) {
    var space = teamSpace();
    var row = milestoneRow(space, id, no);
    updateMilestone(row, snap -> snap.put("status", "待审阅").put("locked", false)
        .put("approvedBy", "").put("approvedByName", "").put("approvedAt", 0)
        .put("returnedBy", "").put("returnedByName", "")
        .put("returnedAt", 0).put("returnOpinion", ""));
    syncDocStatus(id, no, "审阅中");
    notifyVersion(space, space.proprietor().id, "review", "待审阅",
        "v" + no + " 待审阅",
        auth.current().displayName + " 提交了 v" + no + "，等你批准或退回", id);
    return milestoneNode(row);
  }

  /** 删除里程碑信息：内容转成检查点保留，只删标题/状态等信息。 */
  public ObjectNode deleteMilestoneInfo(String id, int no) {
    var space = teamSpace();
    requireManager(role(space));
    var row = milestoneRow(space, id, no);
    var snap = parse(row);
    if (!(snap.get("data") instanceof ObjectNode data))
      throw new ResponseStatusException(CONFLICT, "里程碑内容损坏");
    String title = snap.path("title").asText("");
    if (title.isBlank()) title = snap.path("name").asText("");
    var checkpoint = new FrameVersionCheckpoint();
    checkpoint.workspace = space;
    checkpoint.docId = id;
    checkpoint.summary = title.isBlank() ? "版本 " + no : title;
    checkpoint.authorId = snap.path("authorId").asText("");
    checkpoint.authorName = snap.path("authorName").asText("");
    checkpoint.at = snap.path("at").asLong(System.currentTimeMillis());
    checkpoint.snapshot = data.deepCopy().toString();
    checkpoints.save(checkpoint);
    history.delete(row);
    return checkpointNode(checkpoint);
  }

  private record NodeData(ObjectNode data, Integer milestoneNo) {}

  private int parseRef(String ref) {
    try {
      return Integer.parseInt(Objects.toString(ref, "").strip());
    } catch (NumberFormatException e) {
      throw new ResponseStatusException(BAD_REQUEST, "版本引用不正确");
    }
  }

  private NodeData nodeData(FrameWorkspace space, String id, NodeRef input) {
    if (input == null)
      throw new ResponseStatusException(BAD_REQUEST, "请指定版本节点");
    if ("milestone".equals(input.kind())) {
      int no = parseRef(input.ref());
      var snap = parse(milestoneRow(space, id, no));
      if (!(snap.get("data") instanceof ObjectNode data))
        throw new ResponseStatusException(CONFLICT, "里程碑内容损坏");
      return new NodeData(data, no);
    }
    if ("checkpoint".equals(input.kind()))
      return new NodeData(parseText(checkpointRow(space, id, input.ref()).snapshot), null);
    throw new ResponseStatusException(BAD_REQUEST, "版本节点类型不正确");
  }

  /** 与现有 restore 相同的资产校验：节点内容 + 镜头图片的场景/来源链接。 */
  private void validateNodeData(FrameWorkspace space, FrameState state,
      ObjectNode current, String id, ObjectNode data) {
    if (!id.equals(data.path("id").asText())
        || !current.path("type").equals(data.path("type")))
      throw new ResponseStatusException(CONFLICT, "历史内容与当前文档不匹配");
    assets.validate(data, space, true);
    for (var shot : data.path("shots"))
      for (var image : shot.path("images"))
        for (String field : List.of("scenes", "sources"))
          assets.validate(state.preferences().path(field).path(image.asText()), space, true);
  }

  public ObjectNode restoreNode(String id, NodeRef input) {
    var space = teamSpace();
    requireManager(role(space));
    var state = frames.read();
    var current = doc(state, id);
    var node = nodeData(space, id, input);
    validateNodeData(space, state, current, id, node.data());
    // 先 force 存恢复前检查点；当前内容与最新节点相同则跳过（已有一份）。
    var nodes = timelineNodes(space, id);
    if (nodes.isEmpty()
        || !canonical(current).equals(canonical(nodes.get(0).path("data"))))
      saveCheckpoint(space, id, current, "恢复前自动保存");
    var restored = node.data().deepCopy();
    // 评论/分工/所属项目以当前 doc 为准，不被旧快照覆盖。
    restored.putArray("comments");
    if (current.has("comments"))
      restored.set("comments", current.get("comments").deepCopy());
    restored.remove("assignment");
    if (current.has("assignment"))
      restored.set("assignment", current.get("assignment").deepCopy());
    restored.set("parent", current.get("parent").deepCopy());
    restored.put("status", "草稿");
    if (node.milestoneNo() != null) {
      restored.put("version", node.milestoneNo());
      restored.put("basedOn", node.milestoneNo());
    } else {
      restored.put("version", current.path("version").asInt(1));
      if (current.hasNonNull("versionName"))
        restored.put("versionName", current.path("versionName").asText(""));
      else restored.remove("versionName");
    }
    state.docs().set(state.docs().indexOf(current), restored);
    frames.versionEvent(space, id, true);
    long revision = frames.saveVersion(state);
    var out = json.createObjectNode().put("revision", revision);
    out.set("data", doc(frames.read(), id));
    return out;
  }

  public ObjectNode promoteCheckpoint(String id, String cid, MilestoneInput input) {
    var space = teamSpace();
    String role = role(space);
    var checkpoint = checkpointRow(space, id, cid);
    boolean manager = "OWNER".equals(role) || "ADMIN".equals(role);
    if (!manager && !auth.current().id.equals(checkpoint.authorId))
      throw new ResponseStatusException(FORBIDDEN, "只有所有者、管理员或检查点作者能提升为里程碑");
    var current = doc(frames.read(), id);
    var data = parseText(checkpoint.snapshot);
    if (!id.equals(data.path("id").asText()))
      throw new ResponseStatusException(CONFLICT, "检查点内容与当前文档不匹配");
    // 新号避开当前工作稿版本号，避免误认当前 doc 正停在该里程碑上。
    int no = Math.max(maxMilestoneNo(space, id), current.path("version").asInt(1)) + 1;
    String title = input == null ? "" : Objects.toString(input.title(), "");
    String description = input == null ? "" : Objects.toString(input.description(), "");
    var row = writeMilestone(space, id, no, data, title, description,
        mapStatus(data.path("status").asText("")),
        checkpoint.authorId, checkpoint.authorName, checkpoint.at);
    checkpoints.delete(checkpoint);
    return milestoneNode(row);
  }

  public ObjectNode copyNode(String id, NodeRef input) {
    var space = teamSpace();
    var state = frames.read();
    var current = doc(state, id);
    var node = nodeData(space, id, input);
    validateNodeData(space, state, current, id, node.data());
    var copy = snapshotCopy(node.data());
    String newId = UUID.randomUUID().toString();
    copy.put("id", newId);
    String base = copy.path("name").asText("");
    if (base.isBlank()) base = current.path("name").asText("未命名");
    String name = base + " 副本";
    if (name.length() > 255) name = base.substring(0, 252) + " 副本";
    copy.put("name", name);
    copy.set("parent", current.get("parent").deepCopy());
    copy.put("version", 1);
    copy.put("status", "草稿");
    copy.remove("versionName");
    copy.remove("basedOn");
    copy.remove("assignment");
    copy.remove("selected");
    // 镜头 id 全空间唯一，副本换新 id（评论已清空，不带旧讨论串）。
    for (var shot : copy.path("shots"))
      if (shot instanceof ObjectNode s) s.put("id", UUID.randomUUID().toString());
    state.docs().add(copy);
    long revision = frames.saveVersion(state);
    var out = json.createObjectNode().put("revision", revision);
    out.set("data", doc(frames.read(), newId));
    return out;
  }

  public List<String> references(String id) {
    var state = frames.read();
    String key = "asset:"+id;
    if (!state.preferences().path("catalog").has(key))
      throw new ResponseStatusException(NOT_FOUND,"素材不存在");
    var names = new HashMap<String,String>();
    for (var project : state.projects()) names.put(project.path("id").asText(),project.path("name").asText());
    List<String> result = new ArrayList<>();
    for (var d : state.docs()) describe(d,key,"",names,result,state.preferences());
    for (var row : history.findByWorkspace(frames.current()))
      describe(parse(row).path("data"),key,"历史 v"+row.versionNo+" · ",names,result,state.preferences());
    return result;
  }

  private void describe(JsonNode doc,String key,String prefix,Map<String,String> names,
      List<String> result,ObjectNode preferences) {
    String title = prefix+names.getOrDefault(doc.path("parent").asText(),"已移除项目")
        +" / "+doc.path("name").asText();
    String marker = "\""+key+"\"";
    if (doc.path("tracks").toString().contains(marker)) result.add(title+" · 音轨");
    int number = 0;
    for (var shot : doc.path("shots")) {
      number++;
      boolean used = shot.toString().contains(marker);
      for (var image : shot.path("images"))
        used |= preferences.path("sources").path(image.asText()).toString().contains(marker);
      if (used) result.add(title+" · 镜头 "+number);
    }
  }
}
