package com.videoworkflow.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import jakarta.persistence.EntityManager;
import jakarta.servlet.http.HttpSession;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional
public class BoardShareService {
  private final BoardShareRepository links;
  private final GuestResponseRepository responses;
  private final FrameVersionRepository versions;
  private final FrameService frames;
  private final FrameAssetService assets;
  private final EntityManager db;
  private final PasswordEncoder encoder;
  private final ObjectMapper json;
  private final Map<String,Deque<Long>> attempts = new HashMap<>();

  public BoardShareService(BoardShareRepository links, GuestResponseRepository responses,
      FrameVersionRepository versions, FrameService frames, FrameAssetService assets,
      EntityManager db, PasswordEncoder encoder, ObjectMapper json) {
    this.links = links;
    this.responses = responses;
    this.versions = versions;
    this.frames = frames;
    this.assets = assets;
    this.db = db;
    this.encoder = encoder;
    this.json = json;
  }

  public record Settings(String label, Integer pinned, String password, int days,
      boolean commenting, boolean approval, boolean downloads) {}
  public record Request(String ticket, String password, String action, Integer index,
      String guestName, String message, Integer version, String shotKey, String parentKey) {}

  private FrameDocument managed(String id) {
    var space = frames.current();
    var doc = db.createQuery("from FrameDocument where workspace=:space and clientId=:id", FrameDocument.class)
        .setParameter("space",space).setParameter("id",id).getResultStream().findFirst()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    String actor = frames.actorId();
    if (!"分镜".equals(doc.kind) || !(space.proprietor().id.equals(actor) || actor.equals(doc.project.leaderId)))
      throw new ResponseStatusException(FORBIDDEN,"仅空间所有者或项目负责人可管理链接");
    return doc;
  }

  public Object list(String id) {
    var doc = managed(id);
    return links.findByDocumentKeyOrderByCreatedAtDesc(doc.id).stream().map(link -> {
      var entry = json.valueToTree(link);
      var view = (ObjectNode)entry;
      view.remove(List.of("passwordHash","documentKey"));
      view.set("appearance",appearance(link));
      view.put("protectedByPassword",link.passwordHash!=null);
      if (link.revoked || link.expires <= System.currentTimeMillis()) view.remove("ticket");
      view.set("responses",json.valueToTree(responses.findByLinkIdOrderByCreatedAtDesc(link.id)));
      return view;
    }).toList();
  }

  private static String text(String value) { return Objects.toString(value,"").strip(); }

  public Object create(String id, Settings input) {
    var doc = managed(id);
    if (doc.project.archivedAt!=null || input.days<1 || input.days>365 || text(input.label).length()>60)
      throw new ResponseStatusException(BAD_REQUEST,"请检查项目、链接名称和有效期");
    if (input.approval && input.pinned==null)
      throw new ResponseStatusException(BAD_REQUEST,"审批必须绑定已保存的版本");
    if (input.pinned!=null) snapshot(doc,input.pinned);
    var link = new BoardShare();
    link.documentKey = doc.id;
    link.label = text(input.label).isEmpty() ? "客户审阅" : text(input.label);
    link.ticket = (UUID.randomUUID().toString()+UUID.randomUUID()).replace("-","");
    if (input.password!=null && !input.password.isEmpty()) {
      if (input.password.strip().length()<8 || input.password.getBytes(StandardCharsets.UTF_8).length>72)
        throw new ResponseStatusException(BAD_REQUEST,"密码至少 8 个字符，最多 72 字节");
      link.passwordHash = encoder.encode(input.password);
    }
    link.pinned = input.pinned;
    link.expires = System.currentTimeMillis()+input.days*86400000L;
    link.commenting = input.commenting;
    link.approval = input.approval;
    link.downloads = input.downloads;
    links.save(link);
    return Map.of("id",link.id);
  }

  public record Option(String key, JsonNode value) {}

  private ObjectNode appearance(BoardShare link) {
    var defaults = json.createObjectNode().put("grid",true).put("numbers",true)
        .put("labels",true).put("icons",true).put("version",true).put("status",false)
        .put("dark",false).put("borders",false).put("playback",false).put("count","off")
        .put("hideResolved",false).put("whole",true).put("older",false);
    if (link.appearance != null) defaults.setAll((ObjectNode)parse(link.appearance));
    return defaults;
  }

  public Object update(String id, String key, Option option) {
    var doc = managed(id);
    var link = links.findById(key).filter(l -> doc.id.equals(l.documentKey))
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (link.revoked || link.expires <= System.currentTimeMillis()) throw unavailable();
    String field = text(option.key);
    var value = option.value;
    var options = appearance(link);
    if (value == null) throw new ResponseStatusException(BAD_REQUEST);
    if (field.equals("password")) {
      if (!value.isTextual()) throw new ResponseStatusException(BAD_REQUEST);
      String pass = value.textValue();
      if (!pass.isEmpty() && (pass.strip().length()<8 || pass.getBytes(StandardCharsets.UTF_8).length>72))
        throw new ResponseStatusException(BAD_REQUEST,"密码至少 8 个字符，最多 72 字节");
      link.passwordHash = pass.isEmpty() ? null : encoder.encode(pass);
    } else if (field.equals("count")) {
      if (!Set.of("off","all","title","voice","desc","sound","sub","dialogue").contains(value.asText()))
        throw new ResponseStatusException(BAD_REQUEST);
      options.put("count",value.asText());
    } else {
      if (!value.isBoolean()) throw new ResponseStatusException(BAD_REQUEST);
      boolean enabled = value.booleanValue();
      switch (field) {
        case "approval" -> {
          if (enabled && link.pinned==null) throw new ResponseStatusException(BAD_REQUEST,"审批需要固定版本");
          link.approval = enabled;
        }
        case "commenting" -> link.commenting = enabled;
        case "downloads" -> link.downloads = enabled;
        default -> {
          if (!options.path(field).isBoolean()) throw new ResponseStatusException(BAD_REQUEST);
          options.put(field,enabled);
        }
      }
    }
    link.appearance = options.toString();
    return Map.of("updated",true);
  }

  public Object revoke(String id,String key) {
    var doc = managed(id);
    var link = links.findById(key).filter(l -> doc.id.equals(l.documentKey))
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    link.revoked = true;
    link.ticket = UUID.randomUUID().toString().replace("-","");
    return Map.of("revoked",true);
  }

  private JsonNode parse(String content) {
    try { return json.readTree(content); }
    catch (java.io.IOException e) { throw new ResponseStatusException(CONFLICT,"分镜无法读取"); }
  }

  private JsonNode snapshot(FrameDocument doc,int version) {
    return versions.findByWorkspaceAndDocIdAndVersionNo(doc.workspace,doc.clientId,version)
        .map(v -> parse(v.snapshot).path("data"))
        .filter(d -> d.path("id").asText().equals(doc.clientId) && "分镜".equals(d.path("type").asText()))
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND,"找不到分享版本"));
  }

  private synchronized void limit(String id) {
    long cutoff = System.currentTimeMillis()-60000;
    attempts.values().removeIf(q -> q.isEmpty() || q.peekLast()<cutoff);
    var q = attempts.computeIfAbsent(id,k -> new ArrayDeque<>());
    while (!q.isEmpty() && q.peekFirst()<cutoff) q.removeFirst();
    if (q.size()>=8) throw new ResponseStatusException(TOO_MANY_REQUESTS,"操作频繁，请稍后再试");
    q.addLast(System.currentTimeMillis());
  }

  private void unlock(BoardShare link,Request req,HttpSession session) {
    String key = "share."+link.id;
    if (link.passwordHash==null || link.passwordHash.equals(session.getAttribute(key))) return;
    if (req.password!=null && !req.password.isEmpty()) {
      limit(link.id);
      if (req.password.getBytes(StandardCharsets.UTF_8).length<=72 && encoder.matches(req.password,link.passwordHash)) {
        session.setAttribute(key,link.passwordHash);
        return;
      }
    }
    throw new ResponseStatusException(UNAUTHORIZED,"请输入正确的访问密码");
  }

  private String image(JsonNode shot) {
    return shot.path("images").path(shot.path("rev").asInt()).asText("");
  }

  public record Moderation(String action, String message) {}

  private GuestResponse root(BoardShare link, String thread) {
    return responses.findById(thread)
        .filter(r -> link.id.equals(r.linkId) && "discussion".equals(r.decision) && r.parentKey == null)
        .orElseThrow(this::denied);
  }

  public Object moderate(String id, String key, String thread, Moderation input) {
    var doc = managed(id);
    var link = links.findById(key).filter(l -> doc.id.equals(l.documentKey))
        .orElseThrow(this::denied);
    if (link.revoked || link.expires <= System.currentTimeMillis()) throw unavailable();
    var target = root(link, thread);
    var event = new GuestResponse();
    event.linkId = link.id;
    event.parentKey = target.id;
    event.shotKey = target.shotKey;
    event.revisionNo = target.revisionNo;
    event.guestName = "项目团队";
    event.decision = text(input.action);
    event.message = "";
    switch (event.decision) {
      case "resolve", "reopen" -> target.resolved = event.decision.equals("resolve");
      case "reply" -> {
        event.message = text(input.message);
        if (!link.commenting || target.resolved) throw denied();
        if (event.message.isEmpty() || event.message.length()>2000)
          throw new ResponseStatusException(BAD_REQUEST);
      }
      default -> throw new ResponseStatusException(BAD_REQUEST);
    }
    responses.save(event);
    return Map.of("updated", true);
  }

  private List<JsonNode> shotsFor(FrameDocument doc, BoardShare link, JsonNode data) {
    var shots = new ArrayList<JsonNode>();
    if (link.pinned == null) {
      db.createQuery("from FrameShot where document=:doc order by sortIndex",FrameShot.class)
          .setParameter("doc",doc).getResultList().forEach(s -> shots.add(parse(s.content)));
    } else data.path("shots").forEach(shots::add);
    return shots;
  }

  // Only explicitly shared discussions are visible. Older private feedback stays private.
  private ArrayNode discussion(BoardShare link, int version, boolean hideResolved) {
    var rows = responses.findByLinkIdOrderByCreatedAtDesc(link.id);
    var roots = new HashSet<String>();
    for (var r : rows)
      if (r.revisionNo == version && "discussion".equals(r.decision) && r.parentKey == null
          && !(hideResolved && r.resolved)) roots.add(r.id);
    var result = json.createArrayNode();
    for (var r : rows) {
      if (r.revisionNo != version || !(roots.contains(r.id) ||
          (roots.contains(r.parentKey) && Set.of("discussion","reply").contains(r.decision)))) continue;
      result.addObject().put("id",r.id).put("parentKey",r.parentKey).put("shotKey",r.shotKey)
          .put("guestName",r.guestName).put("team","reply".equals(r.decision))
          .put("message",r.message).put("resolved",r.resolved).put("createdAt",r.createdAt.toString());
    }
    return result;
  }

  public Object open(Request req,HttpSession session) {
    if (req.ticket==null || !req.ticket.matches("[a-f0-9]{64}")) throw unavailable();
    var link = links.findByTicket(req.ticket).filter(l -> !l.revoked && l.ticket.equals(req.ticket)
        && l.expires>System.currentTimeMillis()).orElseThrow(this::unavailable);
    unlock(link,req,session);
    var doc = db.find(FrameDocument.class,link.documentKey);
    if (doc==null || !"分镜".equals(doc.kind) || doc.project.archivedAt!=null) throw unavailable();
    JsonNode data = link.pinned==null ? parse(doc.content) : snapshot(doc,link.pinned);
    int version = data.path("version").asInt(1);
    String action = text(req.action);
    if (!"view".equals(action) && !Objects.equals(req.version, version))
      throw new ResponseStatusException(CONFLICT,"版本已更新，请刷新后重试");
    var options = appearance(link);
    boolean historical = link.pinned != null && version < parse(doc.content).path("version").asInt(1);
    boolean writable = link.commenting && (!historical || options.path("older").asBoolean());
    if (Set.of("discussion","comment","approve","changes").contains(action)) {
      boolean comment = action.equals("comment") || action.equals("discussion");
      if (comment && !writable) throw denied();
      if (!(comment ? link.commenting : link.approval && link.pinned!=null)) throw denied();
      String name = text(req.guestName), message = text(req.message);
      if (name.isEmpty() || name.length()>60 || message.length()>2000 || (comment && message.isEmpty()))
        throw new ResponseStatusException(BAD_REQUEST,"请检查姓名和反馈内容");
      limit("response."+link.id);
      var row = new GuestResponse();
      row.linkId=link.id;
      row.guestName=name;
      row.decision=action;
      row.message=message;
      row.revisionNo=version;
      if (comment) {
        if ("discussion".equals(action)) {
          row.shotKey = text(req.shotKey).isEmpty() ? null : req.shotKey;
          if (req.parentKey != null) {
            var parent = root(link, req.parentKey);
            if (parent.revisionNo != version || parent.resolved || !Objects.equals(parent.shotKey,row.shotKey))
              throw denied();
            row.parentKey = parent.id;
          }
          if (row.shotKey != null && shotsFor(doc,link,data).stream()
              .noneMatch(s -> row.shotKey.equals(s.path("id").asText())))
            throw new ResponseStatusException(CONFLICT,"镜头已变更，请刷新分镜");
        }
        if (row.shotKey == null && !options.path("whole").asBoolean()) throw denied();
      }
      responses.save(row);
      if ("discussion".equals(action))
        return Map.of("sent",true,"threads",discussion(link,version,options.path("hideResolved").asBoolean()));
      return Map.of("sent",true);
    }
    if ("download".equals(action) && !link.downloads) throw denied();
    if (!Set.of("view","image","download").contains(action)) throw denied();
    var shots = shotsFor(doc,link,data);
    if ("image".equals(action)) {
      if (req.index==null || req.index<0 || req.index>=shots.size()) throw unavailable();
      String key=image(shots.get(req.index));
      if (!key.matches("asset:[a-f0-9-]{36}")) throw unavailable();
      return assets.reviewImage(doc.workspace,key.substring(6));
    }
    // Only public fields of the selected picture. No original files, hidden fields or internal comments.
    var out=json.createObjectNode().put("name",data.path("name").asText()).put("version",version)
        .put("fixed",link.pinned!=null).put("expires",link.expires).put("commenting",link.commenting)
        .put("approval",link.approval).put("downloads",link.downloads);
    out.put("commenting",writable).put("historical",historical);
    if (link.commenting && action.equals("view"))
      out.set("threads",discussion(link,version,options.path("hideResolved").asBoolean()));
    out.set("appearance",options);
    if (options.path("status").asBoolean()) out.put("status", data.path("status").asText());
    var visible=out.putArray("shots");
    var hidden=new HashSet<String>();
    data.path("hidden").forEach(n -> hidden.add(n.asText()));
    for (var shot:shots) {
      var item=visible.addObject().put("id",shot.path("id").asText());
      for(String k:List.of("title","voice","desc","size","camera","cast","sound","dialogue","sub","sec"))
        if(!hidden.contains(k)) item.put(k,shot.path(k).asText(""));
      String key=image(shot);
      if (key.matches("(\\./)?coast/[0-9]+\\.svg")) item.put("sample",key);
      else if (key.matches("asset:[a-f0-9-]{36}")) item.put("picture",true);
    }
    return out;
  }

  private ResponseStatusException unavailable() {
    return new ResponseStatusException(GONE,"链接已失效或已过期");
  }
  private ResponseStatusException denied() {
    return new ResponseStatusException(FORBIDDEN,"该链接未授权此操作");
  }
}
