package com.videoworkflow.controller;

import com.videoworkflow.dto.FrameState;
import com.videoworkflow.service.FrameService;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/frame/workspace")
public class FrameController {
  private final FrameService service;

  public FrameController(FrameService service) {
    this.service = service;
  }

  @GetMapping
  public FrameState read() {
    return service.read();
  }

  @PutMapping
  public Map<String,Long> save(@Valid @RequestBody FrameState state) {
    return Map.of("revision", service.save(state));
  }
}
