package com.videoworkflow.controller;

import com.videoworkflow.service.FrameShotTaskService;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

/** 镜头×工种分工（Kitsu 矩阵）：团队空间专用，权限在 service 强制。 */
@RestController
@RequestMapping("/api/frame/shot-tasks")
public class FrameShotTaskController {
  private final FrameShotTaskService service;

  public FrameShotTaskController(FrameShotTaskService service) {
    this.service = service;
  }

  @GetMapping
  public Map<String,Object> list() {
    return service.list();
  }

  @PutMapping
  public Map<String,Object> upsert(@RequestBody FrameShotTaskService.Input input) {
    return service.upsert(input);
  }

  @PutMapping("/batch")
  public Map<String,Object> batch(@RequestBody FrameShotTaskService.Batch input) {
    return service.batch(input);
  }
}
