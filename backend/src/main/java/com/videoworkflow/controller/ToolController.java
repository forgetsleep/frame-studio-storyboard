package com.videoworkflow.controller;

import com.videoworkflow.service.ToolService;
import com.videoworkflow.entity.ToolOutput;
import java.util.List;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.*;

@RestController @RequestMapping("/api")
public class ToolController {
  private final ToolService service;
  public ToolController(ToolService service) {
    this.service = service;
  }
  @GetMapping("/tools") public List<ToolService.Tool> catalog() {
    return service.catalog();
  }
  @PostMapping("/projects/{id}/plans/{planId}/tools/{toolId}") public ToolOutput execute(@PathVariable String id,
      @PathVariable String planId,
      @PathVariable String toolId) {
    return service.execute(id, planId, toolId);
  }
  @GetMapping("/tool-outputs/{outputId}") public ResponseEntity<byte[]> output(@PathVariable String outputId) {
    var o = service.output(outputId);
    if (com.videoworkflow.service.CutService.TOOL.equals(o.toolId)) {
      return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
          .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"cut.json\"")
          .body(o.content);
    }
    return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/csv;charset=UTF-8")).header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\""+o.filename+"\"").body(o.content);
  }
}
