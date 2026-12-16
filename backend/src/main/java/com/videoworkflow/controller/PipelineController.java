package com.videoworkflow.controller;

import com.videoworkflow.dto.PipelineDtos.*;
import com.videoworkflow.entity.Publication;
import com.videoworkflow.entity.Account;
import com.videoworkflow.entity.Activity;
import com.videoworkflow.entity.Review;
import com.videoworkflow.entity.VideoVersion;
import com.videoworkflow.entity.Project;
import com.videoworkflow.service.PipelineService;
import com.videoworkflow.entity.ScriptVersion;
import com.videoworkflow.enums.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class PipelineController {
  @PutMapping("/projects/{id}/publications/{planId}")
  public Publication reschedule(
      @PathVariable String id, @PathVariable String planId, @Valid @RequestBody RescheduleInput input) {
    return service.reschedule(id, planId, input);
  }
  @PostMapping("/projects/{id}/publications/{planId}/cancel")
  public Publication cancelPlan(@PathVariable String id, @PathVariable String planId) {
    return service.cancelPlan(id, planId);
  }
  public final PipelineService service;
  PipelineController(PipelineService service) {
    this.service = service;
  }
  @GetMapping("/users")
  public List<Account> users() {
    return service.users();
  }
  @GetMapping("/projects/{id}/members")
  public List<com.videoworkflow.service.ProjectRolesService.MemberView> members(@PathVariable String id) {
    return service.members(id);
  }
  @PostMapping("/projects/{id}/members")
  public List<com.videoworkflow.service.ProjectRolesService.MemberView> member(@PathVariable String id,
      @Valid @RequestBody MemberInput i) {
    return service.addMember(id, i.userId(), i.projectRole(), i.duties());
  }
  @GetMapping("/projects/{id}/scripts")
  public List<ScriptVersion> scripts(@PathVariable String id) {
    return service.scripts(id);
  }
  @PostMapping("/projects/{id}/scripts")
  public ScriptVersion script(@PathVariable String id, @Valid @RequestBody ScriptInput i) {
    return service.script(id, i);
  }
  @PostMapping("/projects/{id}/scripts/{scriptId}/confirm")
  public Project confirm(@PathVariable String id, @PathVariable String scriptId) {
    return service.confirm(id, scriptId);
  }
  @GetMapping("/projects/{id}/versions")
  public List<VideoVersion> versions(@PathVariable String id) {
    return service.versions(id);
  }
  @PostMapping("/projects/{id}/versions")
  public VideoVersion version(@PathVariable String id, @Valid @RequestBody VersionInput i) {
    return service.version(id, i);
  }
  @PostMapping("/projects/{id}/versions/{versionId}/submit")
  public VideoVersion submit(@PathVariable String id, @PathVariable String versionId) {
    return service.submit(id, versionId);
  }
  @GetMapping("/projects/{id}/reviews")
  public List<Review> reviews(@PathVariable String id) {
    return service.reviews(id);
  }
  @PostMapping("/projects/{id}/versions/{versionId}/reviews")
  public Review review(
      @PathVariable String id, @PathVariable String versionId, @Valid @RequestBody ReviewInput i) {
    return service.review(id, versionId, i);
  }
  @GetMapping("/projects/{id}/publications")
  public List<Publication> plans(@PathVariable String id) {
    return service.publications(id);
  }
  @PostMapping("/projects/{id}/publications")
  public Publication plan(@PathVariable String id, @Valid @RequestBody PlanInput i) {
    return service.plan(id, i);
  }
  @PostMapping("/projects/{id}/publications/{planId}/publish")
  public Publication publish(
      @PathVariable String id, @PathVariable String planId, @Valid @RequestBody PublishInput i) {
    return service.publish(id, planId, i);
  }
  @GetMapping("/projects/{id}/activities")
  public List<Activity> activities(@PathVariable String id) {
    return service.activities(id);
  }
}
