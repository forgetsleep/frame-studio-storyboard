package com.videoworkflow.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.*;
import java.net.http.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import com.videoworkflow.service.AiService;
import com.videoworkflow.service.AiService.*;

@RestController
@RequestMapping("/api/projects/{id}/scripts")
public class AiController {
  private final AiService service;
  public AiController(AiService service) {
    this.service = service;
  }
  @PostMapping("/suggest")
  public Map<String, String> suggest(
      @PathVariable String id, @Valid @RequestBody SuggestInput input) {
    return service.suggest(id, input);
  }
}
