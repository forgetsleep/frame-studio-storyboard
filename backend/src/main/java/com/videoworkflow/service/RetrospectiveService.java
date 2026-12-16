package com.videoworkflow.service;

import com.videoworkflow.dto.RetrospectiveInput;
import org.springframework.stereotype.Service;
import com.videoworkflow.repository.PublicationRepository;
import com.videoworkflow.repository.RetrospectiveRepository;
import com.videoworkflow.entity.Retrospective;
import com.videoworkflow.repository.TopicRepository;
import com.videoworkflow.entity.Topic;
import com.videoworkflow.entity.Project;
import com.videoworkflow.dto.WorkflowDtos;
import com.videoworkflow.enums.*;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class RetrospectiveService {
  static org.springframework.web.server.ResponseStatusException bad(String s) {
    return new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, s);
  }
  public final AccessService access;
  final RetrospectiveRepository records;
  final PublicationRepository publications;
  final TopicRepository topics;
  RetrospectiveService(AccessService a, RetrospectiveRepository r, PublicationRepository p, TopicRepository t) {
    access = a;
    records = r;
    publications = p;
    topics = t;
  }
  public List<Retrospective> list(String projectId) {
    access.read(projectId);
    return records.findByProjectIdOrderByObservedAtDescCreatedAtDesc(projectId);
  }
  Retrospective get(String projectId, String id) {
    var r = records.findById(id).orElseThrow(WorkflowService::missing);
    if (!r.projectId.equals(projectId))
      throw WorkflowService.missing();
    return r;
  }
  void writable(Project p, Retrospective r) {
    if (r.deletedAt != null)
      throw WorkflowService.conflict("复盘已删除，来源快照仅供回溯");
    if (!access.manages(p) && !access.auth.current().id.equals(r.authorId))
      throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.FORBIDDEN,"仅记录人、负责人或管理员可修改");
  }
  static String str(String value, String key, int max, boolean required) {
    String s = value == null?"":value.trim();
    if (s.length()>max || (required && s.isBlank()))
      throw bad(key+" 内容缺失或过长");
    return s;
  }
  static LocalDateTime time(String value) {
    try {
      return LocalDateTime.parse(value);
    }
    catch (Exception e) {
      throw bad("统计时间格式不正确");
    }
  }
  static Long metric(java.math.BigDecimal value) {
    if (value == null)
      return null;
    try {
      long result = value.longValueExact();
      if (result<0 || result>1000000000000L)
        throw new ArithmeticException();
      return result;
    }
    catch (ArithmeticException e) {
      throw bad("指标须为0至1000000000000的整数，未知请留空");
    }
  }
  static List<Long> metrics(Retrospective r) {
    return Arrays.asList(r.views, r.likes, r.comments, r.favorites, r.shares, r.followers);
  }
  public Retrospective create(String projectId, RetrospectiveInput n) {
    var p = access.lock(projectId);
    access.requireEdit(p);
    var r = new Retrospective();
    r.projectId = projectId;
    r.authorId = access.auth.current().id;
    r.author = access.auth.current().displayName;
    return save(p, r, n);
  }
  public Retrospective edit(String projectId, String id, RetrospectiveInput n) {
    var p = access.lock(projectId);
    access.requireEdit(p);
    var r = get(projectId, id);
    writable(p, r);
    return save(p, r, n);
  }
  Retrospective save(Project p, Retrospective r, RetrospectiveInput n) {
    var pub = publications.findById(str(n.publicationId(),"publicationId", 36, true)).orElseThrow(WorkflowService::missing);
    if (!pub.projectId.equals(p.id) || !pub.status.equals("PUBLISHED"))
      throw bad("请选择本项目已发布记录");
    if (r.topicId != null && !r.publicationId.equals(pub.id))
      throw WorkflowService.conflict("已生成选题的复盘不能变更来源发布记录");
    r.publicationId = pub.id;
    r.platform = pub.platform;
    r.observedAt = time(n.observedAt());
    if (pub.publishedAt != null && r.observedAt.isBefore(pub.publishedAt))
      throw bad("统计时间不能早于发布时间");
    r.basis = str(n.basis(),"basis", 20, true);
    if (!Set.of("CUMULATIVE","PERIOD").contains(r.basis))
      throw bad("请选择累计或阶段口径");
    r.periodStart = r.basis.equals("PERIOD")?time(n.periodStart()):null;
    if (r.periodStart != null && !r.periodStart.isBefore(r.observedAt))
      throw bad("阶段开始必须早于统计时间");
    r.source = str(n.source(),"source", 20, true);
    if (!Set.of("MANUAL","SIMULATED").contains(r.source))
      throw bad("请选择人工后台录入或模拟数据");
    r.sourceNote = str(n.sourceNote(),"sourceNote", 1000, false);
    r.conclusion = str(n.conclusion(),"conclusion", 2000, true);
    r.wins = str(n.wins(),"wins", 2000, false);
    r.problems = str(n.problems(),"problems", 2000, false);
    r.nextAction = str(n.nextAction(),"nextAction", 2000, true);
    r.correctionNote = str(n.correctionNote(),"correctionNote", 1000, false);
    r.views = metric(n.views());
    r.likes = metric(n.likes());
    r.comments = metric(n.comments());
    r.favorites = metric(n.favorites());
    r.shares = metric(n.shares());
    r.followers = metric(n.followers());
    if (r.basis.equals("CUMULATIVE"))for (var other:records.findByProjectIdOrderByObservedAtDescCreatedAtDesc(p.id)) {
      if (other.id.equals(r.id) || other.deletedAt != null || !other.publicationId.equals(r.publicationId) || !other.basis.equals(r.basis) || !other.source.equals(r.source))continue;
      var earlier = r.observedAt.isBefore(other.observedAt)?r:other;
      var later = earlier == r?other:r;
      for (int i = 0;i<6;i++) {
        var a = metrics(earlier).get(i);
        var b = metrics(later).get(i);
        if (a != null && b != null && b<a && r.correctionNote.isBlank())
          throw bad("累计指标下降，请核对并填写数据修正说明后保存");
      }
    }
    return records.save(r);
  }
  public void delete(String projectId, String id) {
    var p = access.lock(projectId);
    access.requireEdit(p);
    var r = get(projectId, id);
    writable(p, r);
    r.deletedAt = LocalDateTime.now();
    records.save(r);
  }
  public Topic topic(String projectId, String id, WorkflowDtos.TopicInput input) {
    var p = access.lock(projectId);
    access.requireEdit(p);
    var r = get(projectId, id);
    if (r.deletedAt != null)
      throw WorkflowService.conflict("复盘已删除");
    if (r.topicId != null) {
      var t = topics.findById(r.topicId).orElseThrow(()->WorkflowService.conflict("已创建的选题已删除，不能重复生成"));
      access.topic(t);
      return t;
    }
    var t = new Topic();
    t.title = input.title();
    t.description = input.description();
    t.audience = input.audience();
    t.platform = input.platform();
    t.example = p.example;
    t.creatorId = access.auth.current().id;
    t.owner = access.auth.current().displayName;
    t.sourceProjectId = p.id;
    t.sourcePublicationId = r.publicationId;
    t.sourceRetrospectiveId = r.id;
    topics.save(t);
    r.topicId = t.id;
    records.save(r);
    return t;
  }
}
