package com.videoworkflow.controller;

import com.videoworkflow.service.BoardShareService;
import com.videoworkflow.service.BoardShareService.*;
import jakarta.servlet.http.HttpSession;
import org.springframework.web.bind.annotation.*;

@RestController
public class BoardShareController {
  private final BoardShareService shares;
  private static final String ROOT = "/api/frame/documents/{doc}/links";

  public BoardShareController(BoardShareService shares) { this.shares = shares; }

  @GetMapping(ROOT)
  public Object list(@PathVariable String doc) { return shares.list(doc); }

  @PostMapping(ROOT)
  public Object create(@PathVariable String doc, @RequestBody Settings input) {
    return shares.create(doc, input);
  }

  @PutMapping(ROOT + "/{id}")
  public Object update(@PathVariable String doc, @PathVariable String id, @RequestBody Option option) {
    return shares.update(doc, id, option);
  }

  @PostMapping(ROOT + "/{id}/threads/{thread}")
  public Object moderate(@PathVariable String doc, @PathVariable String id,
      @PathVariable String thread, @RequestBody Moderation input) {
    return shares.moderate(doc, id, thread, input);
  }

  @DeleteMapping(ROOT + "/{id}")
  public Object revoke(@PathVariable String doc, @PathVariable String id) {
    return shares.revoke(doc, id);
  }

  @PostMapping("/api/guest/board")
  public Object open(@RequestBody Request input, HttpSession session) {
    return shares.open(input, session);
  }
}
