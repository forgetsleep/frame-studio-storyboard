package com.videoworkflow.service;

import com.videoworkflow.entity.FrameFieldOption;
import com.videoworkflow.repository.FrameFieldOptionRepository;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/**
 * 我的选项（第三批自定义表单）：只写 frame_field_options，按账号隔离，
 * 不改共享文档、不递增工作空间 revision；删除后已填镜头保留原值（值存镜头本身）。
 * 系统预置不在此表，前端写死，不可改删。
 */
@Service
@Transactional
public class FrameFieldOptionService {
  private final AuthService auth;
  private final FrameFieldOptionRepository options;

  FrameFieldOptionService(AuthService auth, FrameFieldOptionRepository options) {
    this.auth = auth;
    this.options = options;
  }

  private String actor() {
    return auth.current().id;
  }

  private static String clean(String raw, int max, String label, boolean required) {
    String value = raw == null ? "" : raw.trim();
    if (required && value.isEmpty())
      throw new ResponseStatusException(BAD_REQUEST, label + "不能为空");
    if (value.length() > max)
      throw new ResponseStatusException(BAD_REQUEST, label + "最多 " + max + " 字");
    return value;
  }

  private static String fieldKey(String raw) {
    String key = clean(raw, 120, "字段标识", true);
    if (!key.equals("size") && !key.equals("camera") && !key.startsWith("custom:"))
      throw new ResponseStatusException(BAD_REQUEST, "字段标识不合法");
    if (key.startsWith("custom:") && key.substring(7).isBlank())
      throw new ResponseStatusException(BAD_REQUEST, "自定义字段名不能为空");
    return key;
  }

  private Map<String, Object> view(FrameFieldOption row) {
    var map = new LinkedHashMap<String, Object>();
    map.put("id", row.id);
    map.put("fieldKey", row.fieldKey);
    map.put("value", row.value);
    map.put("description", row.description == null ? "" : row.description);
    return map;
  }

  public Map<String, Object> list() {
    List<Map<String, Object>> rows = new ArrayList<>();
    for (var row : options.findByAccountIdOrderByCreatedAtAsc(actor())) rows.add(view(row));
    return Map.of("options", rows);
  }

  public Map<String, Object> create(String fieldKeyRaw, String valueRaw, String descriptionRaw) {
    String key = fieldKey(fieldKeyRaw);
    String value = clean(valueRaw, 120, "选项名", true);
    String description = clean(descriptionRaw, 500, "选项说明", false);
    String actor = actor();
    if (options.findByAccountIdAndFieldKeyAndValue(actor, key, value) != null)
      throw new ResponseStatusException(CONFLICT, "我的选项里已有「" + value + "」");
    var row = new FrameFieldOption();
    row.accountId = actor;
    row.fieldKey = key;
    row.value = value;
    row.description = description;
    options.save(row);
    return Map.of("option", view(row), "options", list().get("options"));
  }

  public Map<String, Object> update(String id, String valueRaw, String descriptionRaw) {
    String actor = actor();
    var row = options.findByIdAndAccountId(id, actor);
    if (row == null) throw new ResponseStatusException(NOT_FOUND, "未找到这个我的选项");
    String value = clean(valueRaw, 120, "选项名", true);
    String description = clean(descriptionRaw, 500, "选项说明", false);
    var clash = options.findByAccountIdAndFieldKeyAndValue(actor, row.fieldKey, value);
    if (clash != null && !clash.id.equals(row.id))
      throw new ResponseStatusException(CONFLICT, "我的选项里已有「" + value + "」");
    row.value = value;
    row.description = description;
    options.save(row);
    return Map.of("option", view(row), "options", list().get("options"));
  }

  public Map<String, Object> delete(String id) {
    var row = options.findByIdAndAccountId(id, actor());
    if (row == null) throw new ResponseStatusException(NOT_FOUND, "未找到这个我的选项");
    options.delete(row);
    return Map.of("deleted", id, "options", list().get("options"));
  }
}
