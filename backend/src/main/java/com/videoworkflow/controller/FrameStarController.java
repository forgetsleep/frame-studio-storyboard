package com.videoworkflow.controller;

import com.videoworkflow.service.FrameStarService;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/frame/stars")
public class FrameStarController {
  private final FrameStarService service;

  public FrameStarController(FrameStarService service) {
    this.service = service;
  }

  @GetMapping
  public Map<String,Object> list() {
    return service.list();
  }

  public record Input(Boolean starred) {}

  @PutMapping("/{projectId}")
  public Map<String,Object> set(@PathVariable String projectId, @RequestBody Input input) {
    if (input == null || input.starred() == null)
      throw new ResponseStatusException(BAD_REQUEST, "请指定 starred");
    return service.set(projectId, input.starred());
  }
}
