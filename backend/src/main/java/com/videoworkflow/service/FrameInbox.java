package com.videoworkflow.service;

import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional
public class FrameInbox {
  private final FrameNotifications notices;
  private final ReviewCommentRepository comments;
  private final ReviewEventRepository events;
  private final WorkspaceMembers members;
  private final FrameItemRepository items;
  private final SpaceAccess access;
  private final AuthService auth;
  private final Map<String,Long> online = new ConcurrentHashMap<>();

  FrameInbox(FrameNotifications notices, ReviewCommentRepository comments, ReviewEventRepository events,
      WorkspaceMembers members, FrameItemRepository items, SpaceAccess access, AuthService auth) {
    this.notices = notices;
    this.comments = comments;
    this.events = events;
    this.members = members;
    this.items = items;
    this.access = access;
    this.auth = auth;
  }

  public void deliver(FrameDocument doc, ReviewComment comment, Set<String> mentions, String replyTo) {
    if (mentions == null) mentions = Set.of();
    var space = doc.workspace;
    if (!mentions.isEmpty() && (!space.team() || access.member(space, comment.authorId) == null
        || mentions.size() > 20)) throw new ResponseStatusException(FORBIDDEN,"仅团队成员可以提醒同事");
    if (!space.team()) return;
    var targets = new LinkedHashSet<>(mentions);
    if (replyTo != null) targets.add(replyTo);
    targets.remove(comment.authorId);
    for (String id : targets) {
      var member = id == null ? null : access.member(space,id);
      if (member == null) {
        if (mentions.contains(id)) throw new ResponseStatusException(BAD_REQUEST,"受提醒人不在当前团队中");
        continue;
      }
      var row = new FrameNotification();
      row.membershipId = member.id;
      row.documentKey = doc.id;
      row.commentId = comment.id;
      row.reason = mentions.contains(id) ? "提到了你" : "回复了你";
      notices.save(row);
    }
  }

  public void deleteComment(String id) { notices.deleteByCommentId(id); }
  public void leave(String id) {
    notices.deleteByMembershipId(id);
    online.remove(id);
  }

  public record Item(String id, String docId, String title, String shotId, String commentId,
      String actor, String action, long sent, boolean seen, String preview) {}
  public record Feed(List<Item> inbox,List<Item> activity,List<String> onlineIds) {}

  private WorkspaceMember self() {
    var space = access.current();
    if (space == null || !space.team()) throw new ResponseStatusException(FORBIDDEN);
    var member = access.member(space, auth.current().id);
    if (member == null) throw new ResponseStatusException(FORBIDDEN);
    return member;
  }

  public Map<String,Boolean> seen(Set<String> ids) {
    var member = self();
    for (var row : notices.findAllById(ids)) {
      if (!row.membershipId.equals(member.id)) throw new ResponseStatusException(FORBIDDEN);
      row.seen = true;
    }
    return Map.of("ok",true);
  }

  public Feed feed(boolean activity) {
    var me = self();
    var space = me.workspace;
    long now = System.currentTimeMillis();
    online.put(me.id,now);
    online.values().removeIf(t -> t < now - 30000);
    var active = members.findByWorkspaceOrderByCreatedAt(space).stream()
        .filter(m -> online.containsKey(m.id)).map(m -> m.account.id).toList();

    var rows = notices.findByMembershipIdOrderByCreatedAtDesc(me.id);
    var recent = new ArrayList<Item>();
    var inbox = new ArrayList<Item>();
    if (rows.isEmpty() && !activity) return new Feed(inbox,recent,active);
    var docs = items.load(FrameDocument.class,space);
    var shots = items.reviewTargets(space);
    var boards = new HashMap<String,FrameDocument>();
    for (var doc : docs.values()) boards.put(space.id+"/"+doc.clientId, doc);
    var history = activity && !boards.isEmpty()
        ? events.findTop100ByBoardKeyInOrderBySentDesc(boards.keySet()) : List.<ReviewEvent>of();
    var ids = rows.stream().map(n -> n.commentId).collect(Collectors.toSet());
    for (var event : history) if (event.commentId != null) ids.add(event.commentId);
    var notes = new HashMap<String,ReviewComment>();
    comments.findAllById(ids).forEach(c -> notes.put(c.id,c));
    for (var n : rows) {
      if (n.kind != null && !n.kind.isBlank()) {
        inbox.add(new Item(n.id, n.documentKey, n.title, n.shotId, "", n.actor, n.reason,
            n.createdAt == null ? 0 : n.createdAt.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli(), n.seen, n.preview));
        continue;
      }
      var c = notes.get(n.commentId);
      if (c == null) continue;
      var doc = boards.get(c.boardKey);
      if (doc == null || !doc.id.equals(n.documentKey) || (!c.shotId.isEmpty() && !shots.contains(doc.id+"/"+c.shotId))) continue;
      String text = Objects.toString(c.message,"");
      inbox.add(new Item(n.id,doc.clientId,doc.name,c.shotId,c.id,c.name,n.reason,c.sent,n.seen,
          text.substring(0, Math.min(text.length(),120))));
    }
    for (var e : history) {
      var doc = boards.get(e.boardKey);
      if (doc == null || (e.shotId != null && !e.shotId.isEmpty() && !shots.contains(doc.id+"/"+e.shotId)) || (e.commentId != null && !notes.containsKey(e.commentId))) continue;
      recent.add(new Item(e.id,doc.clientId,doc.name,e.shotId,e.commentId,e.name,e.actionName,e.sent,true,""));
    }
    return new Feed(inbox,recent,active);
  }
}
