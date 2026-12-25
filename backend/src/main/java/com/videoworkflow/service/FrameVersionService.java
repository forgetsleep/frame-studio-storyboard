package com.videoworkflow.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.videoworkflow.dto.FrameState;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.util.*;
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

  public FrameVersionService(AuthService auth, FrameService frames,FrameAssetService assets,
      FrameVersionRepository history,ObjectMapper json) {
    this.auth = auth;
    this.frames = frames;
    this.assets = assets;
    this.history = history;
    this.json = json;
  }

  public record Command(String workspaceId, Long revision, String note, Integer restore, String name) {}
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

  public Result commit(String id,Command input) {
    var space = frames.current();
    if (!space.id.equals(input.workspaceId())) throw new ResponseStatusException(FORBIDDEN,"空间不匹配");
    if (!Objects.equals(space.revision,input.revision())) throw new ResponseStatusException(CONFLICT,"版本冲突，请刷新");
    var state = frames.read();
    var current = doc(state,id);
    int next = current.path("version").asInt(1)+1;
    if (input.restore() == null) {
      snapshot(space, current, input.name(), input.note(), false);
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
      // 恢复稿和恢复前稿分别保留各自的修订序列，不把将来的修订写回旧快照。
      snapshot(space, current, "恢复前自动保存", "恢复 v" + source + " 前的当前稿", false);
      restored.remove("assignment");
      if (current.has("assignment")) restored.set("assignment",current.get("assignment"));
      restored.set("parent",current.get("parent"));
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
