package com.videoworkflow.controller;

import com.videoworkflow.service.FrameDocTaskService;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

/** 小团队文档级分工：团队空间专用，权限三档在 service 强制。 */
@RestController
@RequestMapping("/api/frame/doc-tasks")
public class FrameDocTaskController {
  private final FrameDocTaskService service;

  public FrameDocTaskController(FrameDocTaskService service) {
    this.service = service;
  }

  @PutMapping
  public Map<String,Object> upsert(@RequestBody FrameDocTaskService.Input input) {
    return service.upsert(input);
  }
}
