package com.videoworkflow.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional
public class DiscussionService {
  private final FrameInbox inbox;
  private final ReviewCommentRepository comments;
  private final ReviewEventRepository events;
  private final ReviewGrantRepository grants;
  private final AccountRepository accounts;
  private final FrameWorkspaceRepository spaces;
  private final FrameItemRepository items;
  private final SpaceAccess access;
  private final AuthService auth;
  private final ObjectMapper json;
  private final FrameAssetService assets;
  private static final String OWNER="项目负责人";
  private static final Set<String> JOBS=Set.of("制片人","导演","编剧","分镜师","剪辑师","团队成员","客户","外部审阅者");

  DiscussionService(FrameInbox inbox, ReviewCommentRepository comments, ReviewEventRepository events,
      ReviewGrantRepository grants, AccountRepository accounts, FrameWorkspaceRepository spaces,
      FrameItemRepository items, SpaceAccess access, AuthService auth, ObjectMapper json, FrameAssetService assets) {
    this.comments=comments;
    this.events=events;
    this.grants=grants;
    this.accounts=accounts;
    this.spaces=spaces;
    this.items=items;
    this.inbox = inbox;
    this.access = access;
    this.auth=auth;
    this.json=json;
    this.assets=assets;
  }

  private ObjectNode parse(String raw) {
    try { return (ObjectNode)json.readTree(raw); }
    catch (java.io.IOException e) { throw new IllegalStateException(e); }
  }

  // 授权绑定文档实体，删除后即失效。讨论绑定逻辑 ID，版本回退不改变关联。
  private record Access(FrameWorkspace space, FrameDocument doc, Account actor, String job,
      List<ReviewGrant> members, Map<String,FrameShot> shots) {
    boolean owner() { return OWNER.equals(job); }
    boolean team() { return !"客户".equals(job) && !"外部审阅者".equals(job); }
    String key() { return space.id+"/"+doc.clientId; }
  }

  private Access access(String spaceId,String docId) {
    var actor=auth.current();
    var space=spaces.lockSpace(spaceId);
    if(space==null) throw new ResponseStatusException(NOT_FOUND);
    var doc=items.load(FrameDocument.class,space).get(docId);
    if(doc==null || !"分镜".equals(doc.kind)) throw new ResponseStatusException(NOT_FOUND);
    var members=grants.findByBoardKeyOrderByCreatedAt(doc.id);
    var internal = access.member(space, actor.id);
    String job = space.proprietor().id.equals(actor.id) ? OWNER :
        internal != null ? internal.job : members.stream()
        .filter(m -> !space.team() || Set.of("客户","外部审阅者").contains(m.job))
        .filter(m->actor.id.equals(m.accountId)).map(m->m.job).filter(JOBS::contains)
        .findFirst().orElseThrow(()->new ResponseStatusException(FORBIDDEN,"未获授权或分享已取消"));
    var shots=items.load(FrameShot.class,space);
    shots.values().removeIf(s->!s.document.id.equals(doc.id));
    migrate(doc,docId,"");
    shots.values().forEach(s->migrate(s,docId,s.clientId));
    return new Access(space,doc,actor,job,members,shots);
  }

  // 在工作空间写锁内消费旧 JSON。仅迁移数据库原值或新导入文档，忽略旧客户端回写的列表。
  public void migrate(FrameItem item,String docId,String shotId) {
    var node=parse(item.content);
    if(node.path("comments").isEmpty()) return;
    importNotes(item.workspace,docId,shotId,node);
    item.content=node.toString();
  }

  public void importNotes(FrameWorkspace space,String docId,String shotId,ObjectNode data) {
    Map<String,String> ids=new HashMap<>();
    List<ReviewComment> rows=new ArrayList<>();
    for(var old:data.path("comments")) {
      var c=new ReviewComment();
      c.boardKey=space.id+"/"+docId;
      c.shotId=shotId;
      c.team=true;
      c.plain=old.isTextual();
      c.message=c.plain?old.asText():old.path("text").asText();
      c.name="历史评论";
      c.job="未知作者";
      c.legacyId=old.path("id").asText(null);
      c.legacyParent=old.path("parent").asText(null);
      if(c.legacyId!=null) ids.put(c.legacyId,c.id);
      if(old.path("offset").isNumber()) c.cue=old.get("offset").asDouble();
      c.sent=old.path("createdAt").asLong();
      c.done=old.path("done").asBoolean();
      if(old.path("attachment").isTextual()) c.attachment=picture(old.get("attachment").asText());
      rows.add(c);
    }
    rows.forEach(c->c.parent=ids.get(c.legacyParent));
    comments.saveAll(rows);
    data.putArray("comments");
  }

  private ObjectNode view(ReviewComment c) {
    var n=json.createObjectNode().put("id",c.id).put("shotId",c.shotId).put("authorId",c.authorId)
        .put("name",c.name).put("job",c.job).put("text",c.message).put("parent",c.parent)
        .put("done",c.done).put("team",c.team).put("createdAt",c.sent).put("offset",c.cue);
    if(c.version!=null)n.put("version",c.version);
    if(c.attachment!=null)n.put("attachment",c.attachment);
    return n;
  }

  // 个人工作空间仅拥有者可读，保留旧备份格式。
  public void project(FrameWorkspace space,ObjectNode doc) {
    Map<String,ArrayNode> targets=new HashMap<>();
    targets.put("",doc.putArray("comments"));
    for(var shot:doc.path("shots")) targets.put(shot.path("id").asText(),((ObjectNode)shot).putArray("comments"));
    var rows=comments.findByBoardKeyOrderByCreatedAt(space.id+"/"+doc.path("id").asText());
    Map<String,String> aliases=new HashMap<>();
    for(var c:rows) if(c.legacyId!=null) aliases.put(c.id,c.legacyId);
    for(var c:rows) {
      var list=targets.get(c.shotId);
      if(list==null)continue;
      if(c.plain && !c.done) list.add(c.message);
      else list.add(view(c).put("id",aliases.getOrDefault(c.id,c.id))
          .put("parent",aliases.getOrDefault(c.parent,c.legacyParent!=null?c.legacyParent:c.parent)));
    }
  }

  public void log(FrameWorkspace space,String doc,String shot,String action) {
    var actor = auth.current();
    var member = access.member(space, actor.id);
    record(space.id+"/"+doc, shot, action, actor, member == null ? OWNER : member.job, null);
  }

  private void record(String key,String shot,String action,Account actor,String job,ReviewComment c) {
    var e=new ReviewEvent();
    e.boardKey=key;
    e.shotId=shot;
    e.actionName=action;
    e.name=actor.displayName;
    e.job=job;
    e.sent=System.currentTimeMillis();
    if(c!=null){ e.team=c.team; e.commentId=c.id; }
    events.save(e);
  }

  private List<ReviewComment> visible(Access a) {
    return comments.findByBoardKeyOrderByCreatedAt(a.key()).stream()
        .filter(c->(!c.team||a.team()) && (c.shotId.isEmpty()||a.shots.containsKey(c.shotId))).toList();
  }

  public ObjectNode feed(String space,String doc) {
    var a=access(space,doc);
    var result=json.createObjectNode().put("owner",a.owner()).put("internal",a.team()).put("job",a.job)
        .put("documentId",doc).put("revision",a.space.revision)
        .put("version",parse(a.doc.content).path("version").asInt(1));
    var list=result.putArray("comments");
    var ids=new HashSet<String>();
    var jobs = new HashMap<String,String>();
    var visible = visible(a);
    var authors = new HashMap<String,Account>();
    accounts.findAllById(visible.stream().map(c -> c.authorId).filter(Objects::nonNull).distinct().toList())
        .forEach(account -> authors.put(account.id, account));
    for (var c : visible) {
      var entry = view(c);
      var author = authors.get(c.authorId);
      if (author != null) {
        entry.put("name", author.displayName);
        if (author.avatar != null) entry.put("avatar", author.avatar);
      }
      if (a.space.team() && c.authorId != null) {
        var job = jobs.computeIfAbsent(c.authorId, id -> {
          var member = access.member(a.space, id);
          return member == null ? "" : member.job;
        });
        if (!job.isEmpty()) entry.put("job", job);
      }
      list.add(entry);
      ids.add(c.id);
    }
    var history=result.putArray("events");
    var rows=events.findByBoardKeyOrderByCreatedAt(a.key());
    Collections.reverse(rows);
    for(var e:rows) if((!e.team||a.team()) && (e.commentId==null||ids.contains(e.commentId)))
      history.addObject().put("id",e.id).put("shotId",e.shotId).put("commentId",e.commentId)
          .put("name",e.name).put("job",e.job).put("createdAt",e.sent).put("action",e.actionName);
    if(a.owner())result.set("members",json.valueToTree(a.members));
    return result;
  }

  public record Command(String action,String id,String shotId,String text,Boolean team,
      String parent,Double offset,String attachment,String username,String job,String authorId,Set<String> mentions) {}

  private static void check(boolean valid) {
    if(!valid)throw new ResponseStatusException(BAD_REQUEST,"请检查评论、目标或图片格式");
  }

  private String picture(String data) {
    if(data==null||data.isBlank())return null;
    check(data.length()<2800000 && data.matches("data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+"));
    return data;
  }

  public Map<String,String> change(String space,String doc,Command cmd) {
    var a=access(space,doc);
    check(cmd.action!=null);
    if(cmd.authorId!=null)throw new ResponseStatusException(FORBIDDEN);
    if("grant".equals(cmd.action)) {
      if(!a.owner())throw new ResponseStatusException(FORBIDDEN);
      check(cmd.username!=null && cmd.job!=null);
      var account=accounts.findByUsername(cmd.username.strip().toLowerCase(Locale.ROOT))
          .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"找不到注册账号"));
      check(!account.id.equals(a.actor.id));
      var member=a.members.stream().filter(m->m.accountId.equals(account.id)).findFirst().orElseGet(ReviewGrant::new);
      if("撤销".equals(cmd.job))grants.delete(member);
      else {
        check(JOBS.contains(cmd.job));
        if (a.space.team()) check(Set.of("客户","外部审阅者").contains(cmd.job));
        member.boardKey=a.doc.id;
        member.accountId=account.id;
        member.username=account.username;
        member.job=cmd.job;
        grants.save(member);
      }
      return Map.of("id",member.id);
    }
    var rows=visible(a);
    var c=new ReviewComment();
    String replyTo = null;
    String action;
    if("post".equals(cmd.action)){
      c.boardKey=a.key();
      c.shotId=Objects.requireNonNullElse(cmd.shotId,"");
      // 评论打上发表时的文档版本：新旧版本意见不再混淆；排序后仍按镜头 id 关联。
      c.version=parse(a.doc.content).path("version").asInt(1);
      check(c.shotId.isEmpty()||a.shots.containsKey(c.shotId));
      c.authorId=a.actor.id;
      c.name=a.actor.displayName;
      var membership = access.member(a.space, a.actor.id);
      c.job = membership == null ? a.job : membership.job;
      c.team=cmd.team==null?a.team():cmd.team;
      c.sent=System.currentTimeMillis();
      c.attachment=picture(cmd.attachment);
      c.cue=cmd.offset;
      if(c.cue!=null)check(!c.shotId.isEmpty() && c.cue>=0 && c.cue<=a.shots.get(c.shotId).duration);
      if(cmd.parent!=null){
        var parent=find(rows,cmd.parent);
        check(c.shotId.equals(parent.shotId));
        replyTo = parent.authorId;
        c.parent=parent.id;
        c.team=parent.team || Boolean.TRUE.equals(cmd.team);
        c.cue=parent.cue;
      }
      if(c.team&&!a.team())throw new ResponseStatusException(FORBIDDEN);
      action=c.parent==null?"新增评论":"回复评论";
    } else {
      c=find(rows,cmd.id);
      boolean own=a.actor.id.equals(c.authorId);
      switch(cmd.action) {
        case "edit","delete" -> {
          if(!own)throw new ResponseStatusException(FORBIDDEN);
          if("delete".equals(cmd.action)){ inbox.deleteComment(c.id); comments.delete(c); return Map.of("id",c.id); }
          action="编辑评论";
        }
        case "resolve","open" -> {
          if(!own&&!a.team())throw new ResponseStatusException(FORBIDDEN);
          c.done="resolve".equals(cmd.action);
          action=c.done?"解决评论":"重新打开评论";
        }
        default -> throw new ResponseStatusException(BAD_REQUEST);
      }
    }
    if("post".equals(cmd.action)||"edit".equals(cmd.action)){
      c.message=Objects.requireNonNullElse(cmd.text,"").strip();
      check(c.message.length()<=2000 && (!c.message.isEmpty()||c.attachment!=null));
    }
    comments.save(c);
    if ("post".equals(cmd.action)) inbox.deliver(a.doc,c,cmd.mentions,replyTo);
    record(a.key(),c.shotId,action,a.actor,a.job,c);
    return Map.of("id",c.id);
  }

  private ReviewComment find(List<ReviewComment> rows,String id) {
    return rows.stream().filter(c->c.id.equals(id)).findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND));
  }

  // 共享入口只提供当前画面和启用字段，不透传工作空间、版本、画布或素材目录。
  public ObjectNode board(String space,String doc) {
    var a=access(space,doc);
    var data=parse(a.doc.content);
    var result=json.createObjectNode().put("id",doc).put("name",a.doc.name).put("version",data.path("version").asInt(1));
    var shots=result.putArray("shots");
    var hidden=result.putArray("hidden");
    Set<String> excluded=new HashSet<>();
    var order=result.putArray("order");
    var keys=List.of("title","voice","desc","size","camera","cast","sound","dialogue","sub","sec");
    for(var k:data.path("hidden"))if(keys.contains(k.asText())) { hidden.add(k.asText()); excluded.add(k.asText()); }
    for(var k:keys)order.add(k);
    for(var row:a.shots.values()){
      var s=parse(row.content);
      var item=shots.addObject().put("id",row.clientId).put("rev",0);
      for(var k:keys)if(!excluded.contains(k))item.put(k,s.path(k).asText(""));
      var image=s.path("images").path(s.path("rev").asInt()).asText("");
      var images=item.putArray("images");
      if(image.matches("asset:[a-f0-9-]{36}")||image.matches("(\\./)?coast/[0-9]+\\.svg"))images.add(image);
    }
    return result;
  }

  public org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> image(String space,String doc,String shot) {
    var a=access(space,doc);
    var row=a.shots.get(shot);
    if(row==null)throw new ResponseStatusException(NOT_FOUND);
    var s=parse(row.content);
    String key=s.path("images").path(s.path("rev").asInt()).asText("");
    if(!key.startsWith("asset:"))throw new ResponseStatusException(NOT_FOUND);
    return assets.reviewImage(a.space,key.substring(6));
  }
}
