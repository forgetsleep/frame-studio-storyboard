package com.videoworkflow.controller;

import com.videoworkflow.service.FrameInbox;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/frame/inbox")
public class FrameInboxController {
  private final FrameInbox inbox;
  public FrameInboxController(FrameInbox inbox) { this.inbox = inbox; }

  @GetMapping
  public FrameInbox.Feed feed(@RequestParam(defaultValue="false") boolean activity) {
    return inbox.feed(activity);
  }

  @PostMapping("/seen")
  public Map<String,Boolean> seen(@RequestBody Set<String> ids) { return inbox.seen(ids); }
}
