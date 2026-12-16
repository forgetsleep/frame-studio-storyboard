package com.videoworkflow.controller;

import com.videoworkflow.enums.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import com.videoworkflow.service.ProjectRolesService;
import com.videoworkflow.service.ProjectRolesService.*;

@RestController
@RequestMapping("/api/projects/{id}")
public class ProjectRolesController {
  private final ProjectRolesService service;
  public ProjectRolesController(ProjectRolesService service) {
    this.service = service;
  }
  @GetMapping("/permissions")
  public Permissions permissions(@PathVariable String id) {
    return service.permissions(id);
  }
  @PutMapping("/members/{userId}")
  public void change(@PathVariable String id, @PathVariable String userId, @Valid @RequestBody Change input) {
    service.change(id, userId, input);
  }
  @PostMapping("/owner-transfer")
  public void transfer(@PathVariable String id, @Valid @RequestBody Transfer input) {
    service.transfer(id, input);
  }
}
