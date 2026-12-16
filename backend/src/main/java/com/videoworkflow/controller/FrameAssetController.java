package com.videoworkflow.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.service.*;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/frame/assets")
public class FrameAssetController {
  private final FrameAssetService assets;
  public FrameAssetController(FrameAssetService assets) { this.assets = assets; }

  @PostMapping
  public FrameAssetService.Upload upload(@RequestParam String workspaceId,@RequestParam MultipartFile file) {
    return assets.upload(workspaceId,file);
  }

  @GetMapping
  public ObjectNode list() { return assets.list(); }

  @GetMapping("/{id}/content")
  public ResponseEntity<Resource> content(@PathVariable String id,
      @RequestParam(defaultValue="false") boolean download) {
    return assets.content(id,false,download);
  }

  @GetMapping("/{id}/thumbnail")
  public ResponseEntity<Resource> thumbnail(@PathVariable String id) {
    return assets.content(id,true,false);
  }
}
