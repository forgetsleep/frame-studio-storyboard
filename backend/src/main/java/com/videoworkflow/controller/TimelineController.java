package com.videoworkflow.controller;

import com.videoworkflow.dto.TimelineDtos.*;
import com.videoworkflow.entity.TimelineVersion;
import com.videoworkflow.service.TimelineService;
import com.videoworkflow.enums.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/projects/{id}/timelines")
public class TimelineController {
  private final TimelineService service;
  TimelineController(TimelineService service) {
    this.service = service;
  }
  @GetMapping
  public List<TimelineVersion> list(@PathVariable String id) {
    return service.list(id);
  }
  @GetMapping("/{versionId}")
  public TimelineService.Detail detail(@PathVariable String id, @PathVariable String versionId) {
    return service.detail(id, versionId);
  }
  @PostMapping("/validate")
  public TimelineService.Validation validate(
      @PathVariable String id, @Valid @RequestBody Input input) {
    return service.validate(id, input);
  }
  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public TimelineVersion save(@PathVariable String id, @Valid @RequestBody Input input) {
    return service.save(id, input);
  }
}
