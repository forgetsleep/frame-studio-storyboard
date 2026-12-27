package com.videoworkflow.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/**
 * 个人星标。只写 frame_stars，不改共享项目、不递增工作空间 revision。
 * 只读审阅者也可星标（个人偏好不需编辑权），但必须是空间成员且项目存在于该空间。
 */
@Service
@Transactional
public class FrameStarService {
  private final SpaceAccess access;
  private final AuthService auth;
  private final FrameItemRepository items;
  private final FrameStarRepository stars;
  private final ObjectMapper json;

  FrameStarService(SpaceAccess access, AuthService auth, FrameItemRepository items,
      FrameStarRepository stars, ObjectMapper json) {
    this.access = access;
    this.auth = auth;
    this.items = items;
    this.stars = stars;
    this.json = json;
  }

  private FrameWorkspace space() {
    var space = access.current();
    if (space == null) throw new ResponseStatusException(NOT_FOUND, "未找到个人工作空间");
    return space;
  }

  /**
   * 旧共享 favorite 的一次性迁移：仅个人空间，旧星标视为空间主人的个人星标，
   * 迁移后清除旧标记防复活。团队空间旧共享星标不自动分配给任何人，数据保留但忽略。
   */
  private Map<String,FrameProject> seedLegacy(FrameWorkspace space, String actor) {
    var projects = items.load(FrameProject.class, space);
    if (space.team()) return projects;
    for (var row : projects.values()) {
      if (!row.favorite) continue;
      if (stars.findByWorkspaceAndAccountIdAndProjectId(space, actor, row.clientId) == null) {
        var star = new FrameStar();
        star.workspace = space;
        star.accountId = actor;
        star.projectId = row.clientId;
        stars.save(star);
      }
      row.favorite = false;
      try {
        var data = (ObjectNode) json.readTree(row.content);
        if (data.remove("favorite") != null) row.update(data.toString(), row.sortIndex);
      } catch (java.io.IOException ignored) {
        // 内容解析失败时只清实体列，星标已迁移，不阻断读取。
      }
    }
    return projects;
  }

  public Map<String,Object> list() {
    var space = space();
    String actor = auth.current().id;
    var projects = seedLegacy(space, actor);
    List<String> ids = new ArrayList<>();
    for (var star : stars.findByWorkspaceAndAccountId(space, actor)) {
      // 项目已删除的星标顺手清理，不返回失效 id。
      if (projects.containsKey(star.projectId)) ids.add(star.projectId);
      else stars.delete(star);
    }
    return Map.of("stars", ids);
  }

  public Map<String,Object> set(String projectId, boolean starred) {
    var space = space();
    String actor = auth.current().id;
    var projects = seedLegacy(space, actor);
    if (!projects.containsKey(projectId))
      throw new ResponseStatusException(FORBIDDEN, "无权访问此项目");
    var existing = stars.findByWorkspaceAndAccountIdAndProjectId(space, actor, projectId);
    if (starred && existing == null) {
      var star = new FrameStar();
      star.workspace = space;
      star.accountId = actor;
      star.projectId = projectId;
      stars.save(star);
    } else if (!starred && existing != null) {
      stars.delete(existing);
    }
    var result = new LinkedHashMap<String,Object>(list());
    result.put("projectId", projectId);
    result.put("starred", starred);
    return result;
  }
}
