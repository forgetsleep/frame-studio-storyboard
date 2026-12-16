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
}
