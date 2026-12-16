package com.videoworkflow.service;

import com.videoworkflow.repository.AssetRepository;
import com.videoworkflow.entity.Asset;
import com.videoworkflow.repository.TimelineRepository;
import com.videoworkflow.repository.TimelineClipRepository;
import com.videoworkflow.entity.Project;
import com.videoworkflow.entity.TimelineVersion;
import com.videoworkflow.entity.TimelineClip;
import com.videoworkflow.dto.TimelineDtos;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.videoworkflow.enums.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TimelineService {
  private final AccessService access;
  private final PipelineService pipeline;
  private final TimelineRepository timelines;
  private final TimelineClipRepository clips;
  private final AssetRepository assets;
  private final ObjectMapper mapper;
  private final Path storage;
  public record Issue(String path, String message) {
  }
  public record Validation(
      boolean valid,
      String baseVersionId,
      String title,
      int fpsNumerator,
      int fpsDenominator,
      long totalFrames,
      List<TimelineClip> clips,
      List<Issue> errors,
      List<String> warnings
  ) {
  }
  public record Detail(
      TimelineVersion version,
      List<TimelineClip> clips,
      JsonNode document
  ) {
  }
  TimelineService(
      AccessService access, PipelineService pipeline, TimelineRepository timelines, TimelineClipRepository clips, AssetRepository assets, ObjectMapper mapper, @Value("${app.upload-dir:./uploads}") String storage) {
    this.access = access;
    this.pipeline = pipeline;
    this.timelines = timelines;
    this.clips = clips;
    this.assets = assets;
    this.mapper = mapper
      .copy()
      .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
      .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    this.storage = Path.of(storage).toAbsolutePath().normalize();
  }
  public List<TimelineVersion> list(String id) {
    access.read(id);
    return timelines.findByProjectIdOrderByVersionNumberDesc(id);
  }
  public Detail detail(String id, String versionId) {
    access.read(id);
    var v = timelines.findById(versionId).orElseThrow(WorkflowService::missing);
    if (!id.equals(v.projectId)) throw WorkflowService.missing();
    try {
      return new Detail(
          v, clips.findByVersionIdOrderByStartFrameAscStableClipIdAsc(v.id), mapper.readTree(v.document));
    }
    catch (Exception e) {
      throw new IllegalStateException("时间轴快照读取失败", e);
    }
  }
  private String latest(String id) {
    var all = timelines.findByProjectIdOrderByVersionNumberDesc(id);
    return all.isEmpty() ? null : all.get(0).id;
  }
  private void checkBase(String id, String base) {
    if (!Objects.equals(latest(id), base))
      throw WorkflowService.conflict("时间轴已有新版本，请刷新版本列表并重新校验后再提交");
  }
  public Validation validate(String id, TimelineDtos.Input input) {
    Project p = access.read(id);
    pipeline.requireMutable(p);
    checkBase(id, input.baseVersionId());
    return inspect(id, input.document(), input.baseVersionId());
  }
  private String text(JsonNode node, String field, String path, int max, List<Issue> errors) {
    JsonNode value = node.path(field);
    if (!value.isTextual() || value.asText().isBlank() || value.asText().length() > max) {
      errors.add(new Issue(path + field, "须为1至" + max + "字符的非空文本"));
      return "";
    }
    return value.asText().strip();
  }
  private long number(
      JsonNode node, String field, String path, long min, long max, List<Issue> errors) {
    JsonNode v = node.path(field);
    if (!v.isIntegralNumber() || !v.canConvertToLong() || v.longValue() < min || v.longValue() > max) {
      errors.add(new Issue(path + field, "须为" + min + "至" + max + "之间的整数"));
      return min;
    }
    return v.longValue();
  }
  private void fields(JsonNode node, Set<String> allowed, String path, List<Issue> errors) {
    node.fieldNames()
      .forEachRemaining(
        name -> {
          if (!allowed.contains(name))
            errors.add(new Issue(path + name, "不支持的字段，请使用schemaVersion 1格式"));
        }
    );
  }
  private Validation inspect(String id, String raw, String base) {
    List<Issue> errors = new ArrayList<>();
    List<TimelineClip> result = new ArrayList<>();
    List<String> warnings = List.of(
        "当前仅校验已上传素材的归属、类型与文件存在性，未探测真实媒体帧率或时长；素材源范围需人工核对。",
        "JSON v1只描述轨道与片段，不渲染剪辑效果，不自动合成为视频；时间范围采用左闭右开区间。");
    JsonNode root;
    try {
      root = mapper.readTree(raw);
    }
    catch (Exception e) {
      return new Validation(
          false, base, "", 0, 0, 0, result, List.of(new Issue("$", "JSON语法错误或存在重复字段")), warnings);
    }
    if (root == null || !root.isObject())
      return new Validation(
        false, base, "", 0, 0, 0, result, List.of(new Issue("$", "根节点必须是对象")), warnings);
    fields(root, Set.of("schemaVersion", "title", "frameRate", "clips"), "", errors);
    number(root, "schemaVersion", "", 1, 1, errors);
    String title = text(root, "title", "", 120, errors);
    JsonNode fps = root.path("frameRate");
    fields(fps, Set.of("numerator", "denominator"), "frameRate.", errors);
    int num = (int) number(fps, "numerator", "frameRate.", 1, 120000, errors);
    int den = (int) number(fps, "denominator", "frameRate.", 1, 1001, errors);
    if ((double) num / den < 1 || (double) num / den > 120)
      errors.add(new Issue("frameRate", "帧率须在1至120fps之间；所有帧位置均使用此时间基准"));
    JsonNode list = root.path("clips");
    if (!list.isArray() || list.size() < 1 || list.size() > 200)
      errors.add(new Issue("clips", "须为包含1至200个片段的数组"));
    Set<String> ids = new HashSet<>();
    Map<String, String> shots = new HashMap<>();
    long total = 0;
    Map<String, Asset> known = new HashMap<>();
    assets.findByProjectIdOrderByCreatedAtDesc(id).forEach(a -> known.put(a.id, a));
    if (list.isArray() && list.size() <= 200)
      for (int i = 0; i < list.size(); i++) {
      var item = list.get(i);
      String path = "clips[" + i + "].";
      TimelineClip c = new TimelineClip();
      fields(
          item, Set.of(
          "clipId",
          "sceneId",
          "shotId",
          "title",
          "track",
          "startFrame",
          "durationFrames",
          "sourceInFrame",
          "assetId"), path, errors);
      c.stableClipId = text(item, "clipId", path, 64, errors);
      c.sceneId = text(item, "sceneId", path, 64, errors);
      c.shotId = text(item, "shotId", path, 64, errors);
      c.title = text(item, "title", path, 120, errors);
      c.track = text(item, "track", path, 40, errors);
      for (String field : List.of("clipId", "sceneId", "shotId"))
        if (!item.path(field).asText().matches("[A-Za-z0-9_-]{1,64}"))
      errors.add(new Issue(path + field, "ID只允许英文字母、数字、下划线和短横线"));
      if (!ids.add(c.stableClipId)) errors.add(new Issue(path + "clipId", "同一版本的片段ID不得重复"));
      String previous = shots.putIfAbsent(c.shotId, c.sceneId);
      if (previous != null && !previous.equals(c.sceneId))
        errors.add(new Issue(path + "shotId", "同一镜头ID不能属于不同场景"));
      c.startFrame = number(item, "startFrame", path, 0, 2000000, errors);
      c.durationFrames = number(item, "durationFrames", path, 1, 2000000, errors);
      c.sourceInFrame = number(item, "sourceInFrame", path, 0, 2000000, errors);
      if (c.startFrame + c.durationFrames > 2000000 || c.sourceInFrame + c.durationFrames > 2000000)
        errors.add(new Issue(path + "durationFrames", "片段终点或素材源终点不得超过2000000帧"));
      c.assetId = text(item, "assetId", path, 36, errors);
      Asset a = known.get(c.assetId);
      if (a == null || !a.mediaType.startsWith("video/") || !Files.isRegularFile(storage.resolve(c.assetId)))
        errors.add(new Issue(path + "assetId", "须引用本项目可用的已上传视频素材；请在素材库检查"));
      total = Math.max(total, c.startFrame + c.durationFrames);
      result.add(c);
    }
    var sorted = result.stream()
      .sorted(
        Comparator.comparing((TimelineClip c) -> c.track)
          .thenComparingLong(c -> c.startFrame))
      .toList();
    TimelineClip previous = null;
    for (var c : sorted) {
      if (previous != null && c.track.equals(previous.track) && c.startFrame < previous.startFrame + previous.durationFrames)
        errors.add(
          new Issue("clips", "同一轨道片段重叠：" + previous.stableClipId + " / " + c.stableClipId));
      previous = c;
    }
    return new Validation(
        errors.isEmpty(), base, title, num, den, total, result, List.copyOf(errors), warnings);
  }
  @Transactional
  public TimelineVersion save(String id, TimelineDtos.Input input) {
    Project p = access.lock(id);
    pipeline.requireMutable(p);
    checkBase(id, input.baseVersionId());
    Validation report = inspect(id, input.document(), input.baseVersionId());
    if (!report.valid())
      throw new ResponseStatusException(
        HttpStatus.UNPROCESSABLE_ENTITY, "时间轴校验未通过，请先校验并修正错误；未保存任何版本");
    TimelineVersion v = new TimelineVersion();
    v.projectId = id;
    v.parentVersionId = input.baseVersionId();
    v.versionNumber = timelines.findByProjectIdOrderByVersionNumberDesc(id).size() + 1;
    v.title = report.title();
    v.fpsNumerator = report.fpsNumerator();
    v.fpsDenominator = report.fpsDenominator();
    v.totalFrames = report.totalFrames();
    v.clipCount = report.clips().size();
    var account = access.auth.current();
    v.authorId = account.id;
    v.author = account.displayName;
    // Store exactly the validated snapshot; export keeps the documented JSON v1 schema.
    v.document = input.document();
    timelines.saveAndFlush(v);
    for (var c : report.clips()) c.versionId = v.id;
    clips.saveAllAndFlush(report.clips());
    pipeline.event(id, "导入时间轴版本", "V" + v.versionNumber + " / " + v.clipCount + "个片段");
    return v;
  }
}
