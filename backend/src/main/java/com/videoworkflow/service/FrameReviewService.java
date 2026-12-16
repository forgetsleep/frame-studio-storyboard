package com.videoworkflow.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class FrameReviewService {
  public void comments(JsonNode data,String owner) {
    var comments = data.path("comments");
    if (comments.isMissingNode()) return;
    if (!comments.isArray()) throw new ResponseStatusException(BAD_REQUEST,"评论列表无效");
    Set<String> ids = new HashSet<>();
    for (var c : comments) {
      if (c.isTextual()) continue;
      if (!(c instanceof ObjectNode entry) || (entry.path("text").asText().isBlank() && !entry.hasNonNull("attachment"))
          || entry.path("text").asText().length()>2000 || entry.path("offset").asDouble()<0)
        throw new ResponseStatusException(BAD_REQUEST,"评论内容或时间无效");
      if (entry.has("authorId") && !owner.equals(entry.path("authorId").asText()))
        throw new ResponseStatusException(FORBIDDEN,"不能修改其他用户的评论");
      if (entry.has("id") && !ids.add(entry.path("id").asText()))
        throw new ResponseStatusException(BAD_REQUEST,"评论标识重复");
      // 历史导入仅保留正文与关联，不能把当前操作者推断为原作者。
    }
  }

  public void timeline(JsonNode doc) {
    var tracks = doc.path("tracks");
    if (tracks.isMissingNode()) return;
    if (!tracks.isArray()) throw new ResponseStatusException(BAD_REQUEST,"轨道列表无效");
    Set<String> ids = new HashSet<>();
    for (var t : tracks) {
      for (String field : List.of("start","trim","end","fadeIn","fadeOut","duration","volume")) {
        var value = t.path(field);
        if (!value.isNumber() || !Double.isFinite(value.asDouble()) || value.asDouble()<0)
          throw new ResponseStatusException(BAD_REQUEST,"音轨参数无效："+field);
      }
      if (!ids.add(t.path("id").asText()) || t.path("volume").asDouble()>100
          || t.path("trim").asDouble()>=t.path("end").asDouble()
          || t.path("end").asDouble()>t.path("duration").asDouble()
          || t.path("peaks").size()>4096 || t.path("key").asText().isBlank())
        throw new ResponseStatusException(BAD_REQUEST,"音轨范围或素材无效");
    }
  }
}
