package com.videoworkflow.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.service.FrameVersionService;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/frame")
public class FrameVersionController {
  private final FrameVersionService versions;
  public FrameVersionController(FrameVersionService versions) { this.versions = versions; }

  @GetMapping("/documents/{id}/versions")
  public List<ObjectNode> list(@PathVariable String id) { return versions.list(id); }

  @PostMapping("/documents/{id}/versions")
  public FrameVersionService.Result commit(@PathVariable String id,
      @RequestBody FrameVersionService.Command input) {
    return versions.commit(id,input);
  }

  @PostMapping("/import")
  public java.util.Map<String,Long> importDraft(
      @jakarta.validation.Valid @RequestBody FrameVersionService.ImportDraft input) {
    return versions.importDraft(input);
  }

  @GetMapping("/assets/{id}/references")
  public List<String> references(@PathVariable String id) { return versions.references(id); }

  // 团队版 Figma 式版本历史：里程碑 + 自动检查点时间线（个人空间 403）。
  @GetMapping("/documents/{id}/timeline")
  public ObjectNode timeline(@PathVariable String id) { return versions.timeline(id); }

  @PostMapping("/documents/{id}/checkpoints")
  public ObjectNode createCheckpoint(@PathVariable String id,
      @RequestBody(required = false) FrameVersionService.CheckpointInput input) {
    return versions.createCheckpoint(id, input);
  }

  @PostMapping("/documents/{id}/milestones")
  public ObjectNode createMilestone(@PathVariable String id,
      @RequestBody FrameVersionService.MilestoneInput input) {
    return versions.createMilestone(id, input);
  }

  @PatchMapping("/documents/{id}/milestones/{no}")
  public ObjectNode patchMilestone(@PathVariable String id, @PathVariable int no,
      @RequestBody FrameVersionService.MilestoneInput input) {
    return versions.patchMilestone(id, no, input);
  }

  @PostMapping("/documents/{id}/milestones/{no}/approve")
  public ObjectNode approveMilestone(@PathVariable String id, @PathVariable int no) {
    return versions.approveMilestone(id, no);
  }

  @PostMapping("/documents/{id}/milestones/{no}/return")
  public ObjectNode returnMilestone(@PathVariable String id, @PathVariable int no,
      @RequestBody(required = false) FrameVersionService.ReturnInput input) {
    return versions.returnMilestone(id, no, input);
  }

  @PostMapping("/documents/{id}/milestones/{no}/submit")
  public ObjectNode submitMilestone(@PathVariable String id, @PathVariable int no) {
    return versions.submitMilestone(id, no);
  }

  @DeleteMapping("/documents/{id}/milestones/{no}/info")
  public ObjectNode deleteMilestoneInfo(@PathVariable String id, @PathVariable int no) {
    return versions.deleteMilestoneInfo(id, no);
  }

  @PostMapping("/documents/{id}/restore-node")
  public ObjectNode restoreNode(@PathVariable String id,
      @RequestBody FrameVersionService.NodeRef input) {
    return versions.restoreNode(id, input);
  }

  @PostMapping("/documents/{id}/checkpoints/{cid}/promote")
  public ObjectNode promoteCheckpoint(@PathVariable String id, @PathVariable String cid,
      @RequestBody FrameVersionService.MilestoneInput input) {
    return versions.promoteCheckpoint(id, cid, input);
  }

  @PostMapping("/documents/{id}/copy-node")
  public ObjectNode copyNode(@PathVariable String id,
      @RequestBody FrameVersionService.NodeRef input) {
    return versions.copyNode(id, input);
  }
}
