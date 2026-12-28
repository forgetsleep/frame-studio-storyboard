package com.videoworkflow.service;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Validate the schema and shot values together before persisting the board. */
public final class FrameColumns {
  private static final Set<String> KINDS = Set.of("文本","长文本","日期","数字","单选","勾选");
  private static void check(boolean valid,String message) {
    if(!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,message);
  }

  public static void validate(JsonNode board) {
    JsonNode columns=board.path("columns");
    if(!columns.isMissingNode() && !columns.isNull()) check(columns.isArray(),"镜头表字段格式无效");
    var byId=new HashMap<String,JsonNode>();
    var names=new HashSet<String>();
    var links=new HashSet<String>();
    for(JsonNode c:columns) {
      String id=c.path("id").asText(""), name=c.path("name").asText("").strip();
      String kind=c.path("kind").asText("");
      check(id.matches("[a-zA-Z0-9_-]{1,64}") && byId.put(id,c)==null,"镜头表字段编号无效或重复");
      check(c.path("name").isTextual() && !name.isBlank() && name.length()<=40 && names.add(name),"镜头表字段名无效或重复");
      check(KINDS.contains(kind),"未知字段类型："+name);
      if(c.hasNonNull("directionId")) {
        String key=c.path("directionId").asText("");
        check(kind.equals("长文本") && !key.isBlank() && links.add(key),"脚本关联字段无效或重复："+name);
      }
      if(kind.equals("单选")) {
        var options=c.path("options");
        check(options.isArray() && options.size()>=2 && options.size()<=40,"单选需 2–40 个选项："+name);
        var seen=new HashSet<String>();
        for(var opt:options)
          check(opt.isTextual() && !opt.asText().isBlank() && opt.asText().length()<=60 && seen.add(opt.asText().strip()),"单选选项无效或重复："+name);
      }
    }
    int index=0;
    for(var shot:board.path("shots")) {
      index++;
      if(!shot.hasNonNull("cells")) continue;
      var cells=shot.path("cells");
      check(cells.isObject(),"镜头字段值格式无效");
      var entries=cells.fields();
      while(entries.hasNext()) {
        var entry=entries.next();
        var column=byId.get(entry.getKey());
        check(column!=null && !column.hasNonNull("directionId"),"第 "+index+" 镜引用了无效字段");
        check(valid(column,entry.getValue()),"第 "+index+" 镜「"+column.path("name").asText()+"」值与字段类型不符");
      }
    }
  }

  public static boolean valid(JsonNode column,JsonNode value) {
    if(!value.isTextual() || value.asText().length()>4000) return false;
    String v=value.asText();
    if(v.isEmpty()) return true;
    try {
      return switch(column.path("kind").asText()) {
        case "数字" -> v.matches("[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?") && Double.isFinite(Double.parseDouble(v));
        case "日期" -> v.matches("\\d{4}-\\d{2}-\\d{2}") && LocalDate.parse(v).toString().equals(v);
        case "勾选" -> v.equals("是") || v.equals("否");
        case "单选" -> {
          boolean found=false;
          for(var opt:column.path("options")) if(value.equals(opt)) found=true;
          yield found;
        }
        default -> true;
      };
    } catch(java.time.DateTimeException | NumberFormatException invalid) {
      return false;
    }
  }
}
