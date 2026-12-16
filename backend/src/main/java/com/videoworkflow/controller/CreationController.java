package com.videoworkflow.controller;

import com.videoworkflow.dto.ShotDtos.*;
import com.videoworkflow.dto.CreationDtos.*;
import com.videoworkflow.service.CreationService;
import com.videoworkflow.service.CreationService.PlanView;
import com.videoworkflow.service.PlatformCatalog;
import com.videoworkflow.entity.*;
import com.videoworkflow.service.AiJobService;
import com.videoworkflow.service.AiJobService.JobView;
import com.videoworkflow.entity.Asset;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.HttpStatus;

@RestController @RequestMapping("/api")
public class CreationController {
  private final CreationService service;
  private final AiJobService ai;
  private final PlatformCatalog platforms;
  public CreationController(CreationService service, AiJobService ai, PlatformCatalog platforms) {
    this.service = service;
    this.ai = ai;
    this.platforms = platforms;
  }
  @GetMapping("/assets/{assetId}/metadata")
  public Asset asset(@PathVariable String assetId) {
    return service.readAsset(assetId);
  }

  @PutMapping("/projects/{id}/plans/{planId}/shots/{shotId}/media")
  public PlanView setMedia(@PathVariable String id, @PathVariable String planId,
                           @PathVariable String shotId, @RequestBody ShotMedia media) {
    return service.setMedia(id, planId, shotId, media.assetId(), media.expectedReferenceId());
  }

  @GetMapping("/projects/{id}/shot-tasks")
  public List<PlanTaskSource> shotTasks(@PathVariable String id) {
    return service.taskSources(id);
  }

  @GetMapping("/ai/configuration")
  public AiJobService.Configuration configuration() {
    return ai.configuration();
  }

  @GetMapping("/platforms") public List<String> platforms() {
    return platforms.list();
  }
  @GetMapping("/projects/{id}/creation-brief") public BriefView brief(@PathVariable String id) {
    return service.brief(id);
  }
  @PutMapping("/projects/{id}/creation-brief") public BriefView saveBrief(@PathVariable String id,
      @Valid @RequestBody BriefInput input) {
    return service.saveBrief(id, input);
  }
  @PostMapping("/projects/{id}/plan-generations") @ResponseStatus(HttpStatus.ACCEPTED)
  public JobView generate(@PathVariable String id, @Valid @RequestBody Generation input) {
    return ai.submit(id, input);
  }
  @GetMapping("/ai/jobs/{jobId}") public JobView job(@PathVariable String jobId) {
    return ai.get(jobId);
  }
  @PostMapping("/ai/jobs/{jobId}/cancel") public JobView cancel(@PathVariable String jobId) {
    return ai.cancel(jobId);
  }
  @GetMapping("/projects/{id}/plans") public List<PlanView> plans(@PathVariable String id) {
    return service.list(id);
  }
  @GetMapping("/projects/{id}/plans/{planId}") public PlanView plan(@PathVariable String id, @PathVariable String planId) {
    return service.get(id, planId);
  }
  @PostMapping("/projects/{id}/plans") @ResponseStatus(HttpStatus.CREATED)
  public PlanView manual(@PathVariable String id, @Valid @RequestBody PlanInput input) {
    return service.manual(id, input);
  }
  @PostMapping("/projects/{id}/plans/{planId}/feedback") public PlanFeedback feedback(@PathVariable String id,
      @PathVariable String planId,
      @Valid @RequestBody FeedbackInput input) {
    return service.feedback(id, planId, input);
  }
  @PostMapping("/projects/{id}/plans/{planId}/revisions") @ResponseStatus(HttpStatus.ACCEPTED)
  public JobView revision(@PathVariable String id, @PathVariable String planId, @Valid @RequestBody Generation input) {
    if (!planId.equals(input.basePlanId()))
      throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST,"修订基础版本不匹配");
    return ai.submit(id, input);
  }
  @PostMapping("/projects/{id}/plans/{planId}/approve") public PlanView approve(@PathVariable String id,
      @PathVariable String planId,
      @RequestBody Approval input) {
    return service.approve(id, planId, input);
  }
  @GetMapping("/projects/{id}/plans/{planId}/production-tasks") public List<TaskPreview> preview(@PathVariable String id,
      @PathVariable String planId) {
    return service.taskPreview(id, planId);
  }
  @PostMapping("/projects/{id}/plans/{planId}/production-tasks") public PlanView tasks(@PathVariable String id,
      @PathVariable String planId,
      @Valid @RequestBody TaskCreation input) {
    return service.createTasks(id, planId, input);
  }
  @GetMapping("/creation/assets") public List<Asset> assets(@RequestParam(defaultValue = "") String query) {
    return service.searchAssets(query);
  }
  @PostMapping("/projects/{id}/plans/{planId}/assets") public PlanAssetReference link(@PathVariable String id,
      @PathVariable String planId,
      @Valid @RequestBody AssetInput input) {
    return service.link(id, planId, input);
  }
}
