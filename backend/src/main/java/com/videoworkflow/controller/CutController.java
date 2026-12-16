package com.videoworkflow.controller;

import com.videoworkflow.service.CutService;
import com.videoworkflow.service.CutService.*;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/projects/{projectId}")
public class CutController {
  private final CutService service;

  public CutController(CutService service) {
    this.service = service;
  }

  @GetMapping("/cuts")
  public List<CutView> history(@PathVariable String projectId) {
    return service.history(projectId);
  }

  @PostMapping("/plans/{planId}/cuts")
  public CutView save(@PathVariable String projectId, @PathVariable String planId,
                      @Valid @RequestBody SaveCut input) {
    return service.save(projectId, planId, input);
  }

  @PostMapping("/plans/{planId}/cuts/{cutId}/restore")
  public RestoreResult restore(@PathVariable String projectId, @PathVariable String planId,
                               @PathVariable String cutId, @Valid @RequestBody Edit current) {
    return service.restore(projectId, planId, cutId, current);
  }
}
