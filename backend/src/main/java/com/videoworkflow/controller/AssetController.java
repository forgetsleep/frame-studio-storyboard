package com.videoworkflow.controller;

import com.videoworkflow.dto.AssetDtos.*;
import com.videoworkflow.entity.Asset;
import com.videoworkflow.enums.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.core.io.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import com.videoworkflow.service.AssetService;
import com.videoworkflow.service.AssetService.*;

@RestController
@RequestMapping("/api")
public class AssetController {
  private final AssetService service;
  private final com.videoworkflow.service.AssetAccessService scopes;
  public AssetController(AssetService service, com.videoworkflow.service.AssetAccessService scopes) {
    this.service = service;
    this.scopes = scopes;
  }
  @GetMapping("/projects/{id}/assets")
  public List<Asset> list(@PathVariable String id) {
    return service.list(id);
  }
  @PostMapping("/projects/{id}/assets")
  public Asset upload(@PathVariable String id, @RequestParam("file") MultipartFile file)
  throws IOException {
    return service.upload(id, file);
  }
  @GetMapping("/assets/{id}/file")
  public ResponseEntity<Resource> file(@PathVariable String id) throws IOException {
    return service.file(id);
  }
  @GetMapping("/assets/{id}/scope") public java.util.Map<String, Boolean> scope(@PathVariable String id) {
    return java.util.Map.of("shared", scopes.shared(id));
  }
  @PutMapping("/assets/{id}/scope") public com.videoworkflow.entity.AssetScope scope(@PathVariable String id,
      @RequestBody ScopeInput input) {
    return scopes.scope(id, input.shared());
  }
}
