package com.videoworkflow.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.util.*;
import java.io.*;
import org.springframework.http.*;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional
public class FrameAssetService {
  private final FrameAssetRepository assets;
  private final FrameWorkspaceRepository spaces;
  private final SpaceAccess access;
  private final AuthService auth;
  private final ObjectMapper json;
  private final FrameFiles files;

  public FrameAssetService(FrameAssetRepository assets, FrameWorkspaceRepository spaces,
      SpaceAccess access, AuthService auth, ObjectMapper json, FrameFiles files) {
    this.assets = assets;
    this.spaces = spaces;
    this.access = access;
    this.auth = auth;
    this.json = json;
    this.files = files;
  }

  private FrameWorkspace current() {
    return access.current();
  }

  private ObjectNode parse(String data) {
    try { return (ObjectNode)json.readTree(data); }
    catch (IOException e) { throw new IllegalStateException(e); }
  }

  public record Upload(String key, ObjectNode metadata) {}

  public Upload upload(String workspaceId, MultipartFile file) {
    var a = new FrameAsset();
    a.workspace = current();
    if (!a.workspace.id.equals(workspaceId))
      throw new ResponseStatusException(FORBIDDEN,"账号已切换");
    a.mime = Objects.toString(file.getContentType(),"");
    a.bytes = file.getSize();
    a.originalName = Objects.toString(file.getOriginalFilename(),"附件").replaceAll("[\\p{Cntrl}/\\\\]","_");
    if (a.originalName.length() > 255) throw new ResponseStatusException(BAD_REQUEST,"文件名过长");
    if (a.mime.equals("application/json")) {
      try (var in = file.getInputStream()) {
        var scene = json.readTree(in);
        if (scene.path("schemaVersion").asInt()!=1 || !scene.path("layers").isArray())
          throw new IOException();
        validate(scene,a.workspace,false);
      } catch (IOException e) { throw new ResponseStatusException(BAD_REQUEST,"画布格式无效"); }
    }
    files.store(a,file);
    String kind = a.mime.startsWith("image/") ? "图片" : a.mime.startsWith("audio/") ? "音频"
        : a.mime.startsWith("video/") ? "视频" : "附件";
    var meta = json.createObjectNode().put("name",a.originalName).put("kind",kind)
        .put("bytes",a.bytes).put("type",a.mime).put("created",System.currentTimeMillis())
        .put("folder","").put("tags","").put("favorite",false).put("trash",false).put("used",0);
    meta.putArray("refs");
    meta.putObject("details");
    a.metadata = meta.toString();
    assets.save(a);
    return new Upload("asset:"+a.id,meta);
  }

  public ObjectNode catalog(FrameWorkspace space) {
    var result = json.createObjectNode();
    for (var a : assets.findByWorkspace(space))
      if (!a.mime.equals("application/json")) result.set("asset:"+a.id,parse(a.metadata));
    return result;
  }

  public ObjectNode list() { return catalog(current()); }

  public void extract(FrameWorkspace space,ObjectNode preferences) {
    var catalog = preferences.path("catalog");
    var keys = preferences.path("assets");
    for (var a : assets.findByWorkspace(space)) {
      String key = "asset:"+a.id;
      if (catalog.get(key) instanceof ObjectNode item) {
        item.put("type",a.mime).put("bytes",a.bytes);
        a.metadata = item.toString();
        ((ObjectNode)catalog).remove(key);
      }
    }
    if (keys.isArray()) ((ArrayNode)keys).removeAll();
    if (catalog.isObject()) catalog.fieldNames().forEachRemaining(k -> preferences.withArray("assets").add(k));
  }

  private FrameAsset owned(FrameWorkspace space,String id) {
    var a = assets.findByWorkspaceAndId(space,id);
    if (a==null) throw new ResponseStatusException(NOT_FOUND,"素材不存在或无权限");
    return a;
  }

  public void validate(JsonNode tree,FrameWorkspace space,boolean checkDisk) {
    var keys = new HashSet<String>();
    collect(tree,keys);
    if (keys.isEmpty()) return;
    var owned = new HashMap<String,FrameAsset>();
    for (var item : assets.findByWorkspace(space)) owned.put("asset:"+item.id,item);
    for (String key : keys) {
      var a = owned.get(key);
      if (a==null) throw new ResponseStatusException(NOT_FOUND,"素材不存在或无权限");
      if (checkDisk) {
        try {
          if (files.disk.size(a.id)!=a.bytes) throw new IOException();
        } catch (IOException | ResponseStatusException e) {
          throw new ResponseStatusException(CONFLICT,"素材缺失，请恢复文件："+a.originalName);
        }
      }
    }
  }

  private void collect(JsonNode n,Set<String> keys) {
    if (n.isTextual()) {
      String s = n.asText().stripLeading();
      if (s.regionMatches(true,0,"blob:",0,5) ||
          (s.regionMatches(true,0,"data:",0,5) && s.contains(",")))
        throw new ResponseStatusException(BAD_REQUEST,"请先上传素材，不能保存临时地址或内嵌文件");
      if (s.startsWith("asset:")) keys.add(s);
    }
    if (n.isObject()) n.fieldNames().forEachRemaining(k -> { if(k.startsWith("asset:")) keys.add(k); });
    n.forEach(child -> collect(child,keys));
  }

  public ResponseEntity<Resource> content(String id,boolean thumbnail,boolean download) {
    return serve(owned(current(),id),thumbnail,download);
  }

  public ResponseEntity<Resource> reviewImage(FrameWorkspace space,String id) {
    var a=owned(space,id);
    if(!Set.of("image/jpeg","image/png","image/webp","image/gif").contains(a.mime))
      throw new ResponseStatusException(NOT_FOUND);
    return serve(a,false,false);
  }

  private ResponseEntity<Resource> serve(FrameAsset a,boolean thumbnail,boolean download) {
    boolean small = thumbnail && a.thumbnail!=null;
    try {
      String key = small ? a.thumbnail : a.id;
      if (!small && files.disk.size(key)!=a.bytes) throw new IOException();
      var result = ResponseEntity.ok().cacheControl(CacheControl.noStore())
          .contentType(MediaType.parseMediaType(small ? "image/png" : a.mime));
      if (download || a.mime.startsWith("application/") || a.mime.startsWith("text/"))
        result.header("Content-Disposition",ContentDisposition.attachment()
            .filename(a.originalName,java.nio.charset.StandardCharsets.UTF_8).build().toString());
      return result.body(files.disk.resource(key));
    } catch (IOException | ResponseStatusException e) {
      throw new ResponseStatusException(NOT_FOUND,"素材文件缺失，请从备份恢复");
    }
  }
}
