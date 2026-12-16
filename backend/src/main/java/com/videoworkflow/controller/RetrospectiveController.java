package com.videoworkflow.controller;

import com.videoworkflow.dto.RetrospectiveInput;
import com.videoworkflow.service.RetrospectiveService;
import com.videoworkflow.entity.Retrospective;
import com.videoworkflow.entity.Topic;
import com.videoworkflow.dto.WorkflowDtos.TopicInput;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/projects/{projectId}/retrospectives")
public class RetrospectiveController {
  private final RetrospectiveService service;
  public RetrospectiveController(RetrospectiveService service) {
    this.service = service;
  }
  @GetMapping public List<Retrospective> list(@PathVariable String projectId) {
    return service.list(projectId);
  }
  @PostMapping public Retrospective create(@PathVariable String projectId, @RequestBody RetrospectiveInput input) {
    return service.create(projectId, input);
  }
  @PutMapping("/{id}") public Retrospective edit(@PathVariable String projectId,
      @PathVariable String id,
      @RequestBody RetrospectiveInput input) {
    return service.edit(projectId, id, input);
  }
  @DeleteMapping("/{id}") public void delete(@PathVariable String projectId, @PathVariable String id) {
    service.delete(projectId, id);
  }
  @PostMapping("/{id}/topic") public Topic topic(@PathVariable String projectId,
      @PathVariable String id,
      @Valid @RequestBody TopicInput input) {
    return service.topic(projectId, id, input);
  }
}
