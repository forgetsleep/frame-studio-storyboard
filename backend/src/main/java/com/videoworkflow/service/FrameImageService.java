package com.videoworkflow.service;

import com.fasterxml.jackson.databind.node.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class FrameImageService {
  public void reconcile(ObjectNode old, ObjectNode shot, ObjectNode preferences,
      String owner,boolean restoring) {
    var before = old.path("images");
    var images = shot.path("images");
    int current = shot.path("rev").asInt();
    if (current < 0 || current >= Math.max(1,images.size()))
      throw new ResponseStatusException(BAD_REQUEST,"图片版本不存在");
    if (old.path("locked").asBoolean() &&
        (old.path("rev").asInt()!=current || !before.equals(images)))
      throw new ResponseStatusException(CONFLICT,"画面已锁定，请先解锁并保存");
    if (!restoring) for (int i=0;i<before.size();i++)
      if (!before.get(i).equals(images.get(i)))
        throw new ResponseStatusException(CONFLICT,"只能追加图片修订，请选择历史画面");
    if (!images.isArray()) return;
    var details = shot.putArray("imageHistory");
    for (int i=0;i<images.size();i++) {
      var saved = old.path("imageHistory").get(i);
      if (saved!=null && images.get(i).equals(before.get(i))) {
        details.add(saved);
        continue;
      }
      String key = images.get(i).asText();
      var meta = preferences.path("catalog").path(key);
      var canvas = preferences.path("scenes").get(key);
      String source = canvas!=null ? "画布" :
          meta.path("kind").asText().equals("AI生成素材") ? "AI生成" : "上传";
      var entry = details.addObject().put("assetId",key).put("number",i+1)
          .put("source",source).put("createdBy",owner).put("at",System.currentTimeMillis())
          .put("model",meta.path("details").path("模型").asText())
          .put("prompt",shot.path("prompt").asText()).put("reference",shot.path("reference").asText());
      if (canvas!=null) entry.set("canvas",canvas);
    }
  }
}
