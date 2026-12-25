package com.videoworkflow.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.dto.FrameState;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional
public class FrameService {
  private final FrameProjectPolicy policy;
  private final DiscussionService discussion;
  private final FrameReviewService review;
  private final FrameImageService images;
  private final FrameAssetService assets;
  private final SpaceAccess access;
  private final AuthService auth;
  private final FrameWorkspaceRepository spaces;
  private final FrameItemRepository items;
  private final ObjectMapper json;

  public FrameService(FrameProjectPolicy policy, DiscussionService discussion,FrameReviewService review, FrameImageService images,
      FrameAssetService assets, SpaceAccess access, AuthService auth, FrameWorkspaceRepository spaces,
      FrameItemRepository items, ObjectMapper json) {
    this.policy = policy;
    this.discussion=discussion;
    this.review = review;
    this.images = images;
    this.assets = assets;
    this.access = access;
    this.auth = auth;
    this.spaces = spaces;
    this.items = items;
    this.json = json;
  }

  public FrameWorkspace current() {
    var space = access.current();
    if (space == null)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "未找到个人工作空间");
    return space;
  }

  String actorId() {
    return auth.current().id;
  }

  private ObjectNode projectView(FrameProject row) {
    var result = parse(row.content);
    result.remove("favorite"); // 星标已个人级（/api/frame/stars），共享数据不再下发旧标记
    result.set("participantIds", json.valueToTree(row.participants));
    return result.put("creatorId", row.creatorId).put("leaderId", row.leaderId)
        .put("createdAt", row.createdAt.toString())
        .put("updatedAt", Objects.toString(row.updatedAt, row.createdAt.toString()));
  }

  private ObjectNode parse(String value) {
    try {
      return (ObjectNode) json.readTree(value);
    } catch (java.io.IOException e) {
      throw new IllegalStateException("无法读取工作空间数据", e);
    }
  }

  public FrameState read() {
    var space = current();
    var projects = items.load(FrameProject.class, space).values().stream()
        .map(this::projectView).toList();
    Map<String,ObjectNode> docs = new LinkedHashMap<>();
    for (var doc : items.load(FrameDocument.class, space).values()) {
      discussion.migrate(doc,doc.clientId,"");
      var data = parse(doc.content);
      data.putArray("shots");
      docs.put(doc.id, data);
    }
    for (var shot : items.load(FrameShot.class, space).values()) {
      // 孤立镜头（所属文档已不存在）跳过下发，不让整空间读取 500；行保留待人工清理。
      var owner = docs.get(shot.document.id);
      if (owner == null) continue;
      discussion.migrate(shot,shot.document.clientId,shot.clientId);
      owner.withArray("shots").add(parse(shot.content));
    }
    docs.values().forEach(d->discussion.project(space,d));
    var preferences = parse(space.preferences);
    var catalog = assets.catalog(space);
    if (!catalog.isEmpty()) {
      var index = preferences.withObject("/catalog");
      catalog.fields().forEachRemaining(entry -> {
        index.set(entry.getKey(),entry.getValue());
        preferences.withArray("assets").add(entry.getKey());
      });
    }
    return new FrameState(space.id, space.revision, projects,
        new ArrayList<>(docs.values()), preferences);
  }

  private void require(boolean valid, String message) {
    if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }

  private String name(ObjectNode node) {
    String name = node.path("name").asText("");
    require(!name.isBlank() && name.length() <= 255, "名称需要 1 至 255 个字符");
    return name;
  }

  private <T extends FrameItem> T bind(FrameWorkspace space, ObjectNode data, int position,
      Map<String,T> remaining, Map<String,T> active, Supplier<T> factory) {
    String id = data.path("id").asText("");
    require(id.matches("[a-zA-Z0-9_-]{1,64}") && !active.containsKey(id), "标识无效或重复");
    T row = remaining.remove(id);
    if (row == null) {
      row = factory.get();
      row.workspace = space;
      row.clientId = id;
    }
    row.update(data.toString(), position);
    active.put(id, row);
    return row;
  }

  private Map<String,FrameProject> projects(FrameWorkspace space, FrameState state,
      Map<String,FrameProject> removed) {
    Map<String,FrameProject> active = new LinkedHashMap<>();
    String actor = actorId();
    boolean limited = "MEMBER".equals(access.role(space));
    for (var data : state.projects()) {
      var prior = removed.get(data.path("id").asText());
      String leader = data.path("leaderId").asText("");
      var participants = data.remove("participantIds");
      data.remove(List.of("leaderId", "creatorId", "createdAt", "updatedAt", "workspaceId"));
      if (prior == null) {
        if (leader.isBlank()) leader = actor;
        require(actor.equals(leader) || (!limited && access.member(space, leader) != null),
            "请选择有权指派的本空间成员");
      } else if (space.team() && (!limited || actor.equals(prior.leaderId))) {
        policy.assign(prior, leader, participants, data);
      }
      var row = bind(space, data, active.size(), removed, active, FrameProject::new);
      if (prior == null) {
        row.creatorId = actor;
        row.leaderId = leader;
        row.participants.add(actor);
        row.participants.add(leader);
        if (participants != null) {
          require(participants.isArray(), "项目成员格式不正确");
          for (var participant : participants) {
            String id = participant.asText();
            require(actor.equals(id) || (!limited && access.member(space, id) != null),
                "只能选择本团队成员");
            row.participants.add(id);
          }
        }
      }
      row.name = name(data);
      // favorite 为旧共享标记，保留原值供个人星标迁移读取，整空间保存不再改写。
      row.coverAssetId = data.path("coverAssetId").asText(null);
      if (!data.path("archived").asBoolean()) row.archivedAt = null;
      else if (row.archivedAt == null) row.archivedAt = LocalDateTime.now();
      items.insert(row);
    }

    // 先登记全部节点，再解析父级，允许子项目排在父项之前。
    for (var data : state.projects()) {
      var row = active.get(data.get("id").asText());
      String parent = data.path("parent").asText("");
      row.parent = active.get(parent);
      require(parent.isEmpty() || row.parent != null, "父项目不存在");
    }
    Set<FrameProject> checked = new HashSet<>();
    for (var row : active.values()) {
      Set<FrameProject> chain = new HashSet<>();
      while (row != null && !checked.contains(row)) {
        require(chain.add(row), "项目不能移动到自身或下级");
        row = row.parent;
      }
      checked.addAll(chain);
    }
    return active;
  }

  void versionEvent(FrameWorkspace space,String doc,boolean restore){discussion.log(space,doc,"",restore?"恢复版本":"创建版本");}

  public long save(FrameState state) { return save(state,false); }

  long saveVersion(FrameState state) { return save(state,true); }

  private long save(FrameState state,boolean versionCommand) {
    // 按会话拥有者锁定空间，并校验空间 ID，防止另一标签页切换账号后跨账户提交。
    var space = current();
    if (!space.id.equals(state.workspaceId()))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "工作空间不匹配，请重新登录");
    if (space.revision != state.revision())
      throw new ResponseStatusException(HttpStatus.CONFLICT, "其他页面已更新，请备份修改后刷新");
    state.projects().forEach(data -> data.remove("favorite"));
    assets.validate(json.valueToTree(state),space,false);
    var previous = parse(space.preferences);
    for (String key : List.of("scenes","sources")) {
      var mapping = previous.path(key);
      if (mapping.isObject()) mapping.fields().forEachRemaining(entry -> {
        var index = state.preferences().withObject("/"+key);
        require(!index.has(entry.getKey()) || index.get(entry.getKey()).equals(entry.getValue()),
            "历史画布不能修改，请保存新修订");
        index.set(entry.getKey(),entry.getValue());
      });
    }
    String author = actorId();
    var oldProjects = items.load(FrameProject.class, space);
    var oldDocs = items.load(FrameDocument.class, space);
    var oldShots = items.load(FrameShot.class, space);
    oldDocs.values().forEach(d->discussion.migrate(d,d.clientId,""));
    oldShots.values().forEach(s->discussion.migrate(s,s.document.clientId,s.clientId));
    policy.check(space, state, oldProjects, oldDocs, oldShots);
    var projects = projects(space, state, oldProjects);
    Map<String,FrameDocument> docs = new HashMap<>();
    Map<String,FrameShot> shots = new HashMap<>();
    for (var data : state.docs()) {
      String docId=data.path("id").asText();
      boolean board="分镜".equals(data.path("type").asText());
      if(!oldDocs.containsKey(docId)){
        review.comments(data,author);
        discussion.importNotes(space,docId,"",data);
        if(board) discussion.log(space,docId,"","创建分镜");
      } else {
        data.putArray("comments");
        var before=parse(oldDocs.get(docId).content);
        if(board && !before.path("status").equals(data.path("status"))) {
          String status=data.path("status").asText();
          discussion.log(space,docId,"","审阅状态变更为 "+status.substring(0,Math.min(50,status.length())));
        }
      }
      review.timeline(data);
      var previousDoc = oldDocs.get(data.path("id").asText());
      if (!versionCommand && previousDoc!=null)
        require(parse(previousDoc.content).path("version").asInt(1)==data.path("version").asInt(1),
            "请通过历史版本接口保存版本");
      var children = data.remove("shots");
      require(children != null && children.isArray(), "缺少镜头列表");
      var doc = bind(space, data, docs.size(), oldDocs, docs, FrameDocument::new);
      doc.project = projects.get(data.path("parent").asText());
      require(doc.project != null, "文档所属项目不存在");
      doc.kind = data.path("type").asText();
      doc.name = name(data);
      require(Set.of("脚本","分镜").contains(doc.kind), "未知文档类型");
      items.insert(doc);
      int position = 0;
      for (var child : children) {
        require(child.isObject(), "镜头格式不正确");
        String shotId=child.path("id").asText();
        if(!versionCommand && previousDoc==null && !oldShots.containsKey(shotId)){
          review.comments(child,author);
          discussion.importNotes(space,docId,shotId,(ObjectNode)child);
        }else ((ObjectNode)child).putArray("comments");
        var prior = oldShots.get(child.path("id").asText());
        images.reconcile(prior==null ? json.createObjectNode() : parse(prior.content),
            (ObjectNode)child,state.preferences(),author,versionCommand);
        if(board){
          if(prior==null) discussion.log(space,docId,shotId,"新增镜头");
          else {
            var before=parse(prior.content);
            before.putArray("comments");
            if(prior.sortIndex!=position)discussion.log(space,docId,shotId,"调整镜头顺序");
            if(!before.path("images").equals(child.path("images")) || !before.path("rev").equals(child.path("rev")))
              discussion.log(space,docId,shotId,"替换画面");
            else if(!before.equals(child)) discussion.log(space,docId,shotId,"更新镜头内容");
          }
        }
        var shot = bind(space, (ObjectNode) child, position++, oldShots, shots, FrameShot::new);
        shot.document = doc;
        shot.duration = child.path("sec").asDouble();
        require(shot.duration > 0 && Double.isFinite(shot.duration), "镜头时长无效");
        items.insert(shot);
      }
    }
    // 先解除已删除项目之间的父子关系，再自底向上删除，整批变更共用一次事务。
    oldProjects.values().forEach(p -> p.parent = null);
    oldShots.values().forEach(s->discussion.log(space,s.document.clientId,s.clientId,"删除镜头"));
    items.remove(oldShots.values());
    items.remove(oldDocs.values());
    items.remove(oldProjects.values());
    assets.extract(space,state.preferences());
    space.preferences = state.preferences().toString();
    return ++space.revision;
  }
}
