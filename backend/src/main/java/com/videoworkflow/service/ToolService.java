package com.videoworkflow.service;

import com.videoworkflow.entity.ToolOutput;
import com.videoworkflow.repository.ToolOutputRepository;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ToolService {
  public record Tool(
      String id,
      String name,
      String kind,
      String input,
      String output,
      String parameters,
      String status,
      boolean asynchronous
  ) {
  }
  private final List<ToolExecutor> executors;
  private final CreationService creation;
  private final AccessService access;
  private final PipelineService pipeline;
  private final ToolOutputRepository outputs;
  public ToolService(List<ToolExecutor> executors,
      CreationService creation,
      AccessService access,
      PipelineService pipeline,
      ToolOutputRepository outputs) {
    this.executors = executors;
    this.creation = creation;
    this.access = access;
    this.pipeline = pipeline;
    this.outputs = outputs;
  }
  public List<Tool> catalog() {
    return List.of(new Tool("storyboard-csv","分镜清单导出","BUILT_IN","方案分镜","UTF-8 CSV","无","AVAILABLE", false), new Tool("creation-ai","方案生成与修订","AI","要求、基础方案、所选反馈","待确认结构化草稿","后端配置模型","CONFIGURATION_REQUIRED", true), new Tool("external-editor","外部剪辑后上传成片","EXTERNAL_LINK","人工导出素材","人工上传成片","由团队选择","MANUAL", false));
  }
  @Transactional public ToolOutput execute(String id, String planId, String toolId) {
    var p = access.lock(id);
    pipeline.requireMutable(p);
    var plan = creation.get(id, planId);
    var executor = executors.stream().filter(e->e.id().equals(toolId)).findFirst().orElseThrow(WorkflowService::missing);
    var output = new ToolOutput();
    output.projectId = id;
    output.planId = planId;
    output.toolId = toolId;
    output.authorId = access.auth.current().id;
    output.filename = executor.filename();
    output.content = executor.execute(plan.plan());
    return outputs.save(output);
  }
  public ToolOutput output(String outputId) {
    var output = outputs.findById(outputId).orElseThrow(WorkflowService::missing);
    access.read(output.projectId);
    return output;
  }
}
