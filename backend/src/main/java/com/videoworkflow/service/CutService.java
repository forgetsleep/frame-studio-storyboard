package com.videoworkflow.service;

import static com.videoworkflow.service.WorkflowService.conflict;
import static com.videoworkflow.service.WorkflowService.missing;

import com.videoworkflow.entity.PlanAssetReference;
import com.videoworkflow.service.CreationService.PlanView;
import com.videoworkflow.dto.PipelineDtos.VersionInput;
import com.videoworkflow.entity.ToolOutput;
import com.videoworkflow.repository.ToolOutputRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Immutable editing decisions. Media stays in the original permission-checked library. */
@Service
@Transactional
public class CutService {
  public static final String TOOL = "studio-cut-v1";
  private final CreationService creation;
  private final AccessService access;
  private final PipelineService pipeline;
  private final ToolOutputRepository outputs;

  public CutService(CreationService creation, AccessService access, PipelineService pipeline,
                    ToolOutputRepository outputs) {
    this.creation = creation;
    this.access = access;
    this.pipeline = pipeline;
    this.outputs = outputs;
  }

  public record Frame(@NotBlank String shotId, @Size(max = 36) String referenceId,
                      @NotNull @DecimalMin("0") @DecimalMax("86400") Double start) {}
  public record Edit(@NotNull Boolean wide, @NotNull Boolean burn, @NotNull Boolean mute,
                     @NotNull @Size(min = 1, max = 40) List<@NotNull @Valid Frame> frames) {}
  public record SaveCut(@NotBlank @Size(max = 80) String name, @NotNull @Valid Edit edit,
                        @Valid VersionInput video) {}
  public record ShotEdit(String shotId, String assetId, double start) {}
  public record Recipe(String name, String author, String videoId, boolean wide, boolean burn,
                       boolean mute, List<ShotEdit> frames) {}
  public record CutView(String id, String planId, LocalDateTime createdAt, Recipe recipe) {}
  public record RestoreResult(PlanView plan, CutView backup) {}

  @Transactional(readOnly = true)
  public List<CutView> history(String projectId) {
    access.read(projectId);
    return outputs.findByProjectIdAndToolIdOrderByCreatedAtDesc(projectId, TOOL)
        .stream().map(this::view).toList();
  }

  private CutView view(ToolOutput row) {
    String json = new String(row.content, StandardCharsets.UTF_8);
    return new CutView(row.id, row.planId, row.createdAt, creation.decode(json, Recipe.class));
  }

  private PlanView lockCurrent(String projectId, String planId) {
    var project = access.lock(projectId);
    pipeline.requireMutable(project);
    var plan = creation.get(projectId, planId);
    if (!planId.equals(creation.brief(projectId).approvedPlanId())
        || plan.scriptId() == null || !plan.scriptId().equals(project.confirmedScriptId)) {
      throw conflict("制作依据已更换，请刷新后核对当前方案");
    }
    return plan;
  }

  // A file may have been replaced in another tab while the browser was rendering.
  // Resolve asset ids on the server and reject any mismatch, including removed frames.
  private List<ShotEdit> resolve(PlanView plan, Edit edit) {
    var shots = plan.plan().shots();
    var bindings = new HashMap<String, PlanAssetReference>();
    for (var ref : plan.assets()) {
      if ("粗剪画面".equals(ref.purpose)) {
        bindings.merge(ref.shotId, ref, (a, b) -> a.createdAt.isBefore(b.createdAt) ? b : a);
      }
    }
    if (edit.frames().size() != shots.size()) throw conflict("镜头数有变化，请重新载入");
    var resolved = new ArrayList<ShotEdit>();
    for (int i = 0; i < shots.size(); i++) {
      Frame frame = edit.frames().get(i);
      String shotId = shots.get(i).id();
      var binding = bindings.get(shotId);
      if (!shotId.equals(frame.shotId())
          || !Objects.equals(binding == null ? null : binding.id, frame.referenceId())) {
        throw conflict("镜头 " + (i + 1) + " 已变更，请先下载预览，再重新载入制作台");
      }
      String assetId = binding == null ? null : binding.assetId;
      boolean video = assetId != null && creation.readAsset(assetId).mediaType.startsWith("video/");
      if (!Double.isFinite(frame.start()) || (!video && frame.start() != 0)) {
        throw conflict("只有视频镜头可以设置有效的剪辑起点");
      }
      resolved.add(new ShotEdit(shotId, assetId, frame.start()));
    }
    return resolved;
  }

  private CutView store(String projectId, String planId, String name, Edit edit,
                        List<ShotEdit> frames, String videoId) {
    var author = access.auth.current();
    var recipe = new Recipe(name.strip(), author.displayName, videoId,
        edit.wide(), edit.burn(), edit.mute(), frames);
    ToolOutput output = new ToolOutput();
    output.projectId = projectId;
    output.planId = planId;
    output.toolId = TOOL;
    output.authorId = author.id;
    output.filename = "cut-" + output.id + ".json";
    output.content = creation.encode(recipe).getBytes(StandardCharsets.UTF_8);
    return view(outputs.save(output));
  }

  public CutView save(String projectId, String planId, SaveCut input) {
    var plan = lockCurrent(projectId, planId);
    var frames = resolve(plan, input.edit());
    String videoId = null;
    if (input.video() != null) {
      if (input.video().expectedScriptId() == null || input.video().expectedLatestVersionId() == null) {
        throw conflict("请提供合成时的脚本和成片版本");
      }
      videoId = pipeline.version(projectId, input.video()).id;
    }
    pipeline.event(projectId, "保存剪辑版本", "方案 V" + plan.number() + " · " + input.name());
    return store(projectId, planId, input.name(), input.edit(), frames, videoId);
  }

  public RestoreResult restore(String projectId, String planId, String cutId, Edit current) {
    var plan = lockCurrent(projectId, planId);
    var target = outputs.findById(cutId)
        .filter(o -> TOOL.equals(o.toolId) && o.projectId.equals(projectId) && o.planId.equals(planId))
        .map(this::view).orElseThrow(() -> missing());
    var frames = resolve(plan, current);
    var restored = target.recipe().frames();
    if (frames.size() != restored.size()) throw conflict("剪辑记录与方案不匹配");
    // Store a recovery point in the same transaction as all shot replacements.
    var backup = store(projectId, planId, "恢复前自动保存", current, frames, null);
    for (int i = 0; i < frames.size(); i++) {
      var old = frames.get(i);
      var next = restored.get(i);
      if (!next.shotId().equals(old.shotId())) throw conflict("剪辑镜头顺序已变化");
      if (!Objects.equals(next.assetId(), old.assetId())) {
        creation.setMedia(projectId, planId, next.shotId(), next.assetId(), current.frames().get(i).referenceId());
      }
    }
    pipeline.event(projectId, "恢复剪辑版本", "方案 V" + plan.number() + " · " + target.recipe().name());
    return new RestoreResult(creation.get(projectId, planId), backup);
  }
}
