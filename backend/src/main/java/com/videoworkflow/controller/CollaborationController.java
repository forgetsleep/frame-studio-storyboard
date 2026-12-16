package com.videoworkflow.controller;

import com.videoworkflow.dto.CollaborationDtos.*;
import com.videoworkflow.entity.Discussion;
import com.videoworkflow.service.CollaborationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/projects/{id}")
public class CollaborationController {
  private final CollaborationService service;
  CollaborationController(CollaborationService service) {
    this.service = service;
  }
  @GetMapping("/discussions")
  public CollaborationService.DiscussionPage list(
      @PathVariable String id, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
    return service.list(id, page, size);
  }
  @PostMapping("/discussions")
  @ResponseStatus(HttpStatus.CREATED)
  public Discussion post(@PathVariable String id, @Valid @RequestBody CommentInput input) {
    return service.post(id, input.content());
  }
  @DeleteMapping("/discussions/{discussionId}")
  public Discussion remove(@PathVariable String id, @PathVariable String discussionId) {
    return service.removeDiscussion(id, discussionId);
  }
  @PostMapping("/members/{userId}/remove")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void removeMember(
      @PathVariable String id, @PathVariable String userId, @Valid @RequestBody RemoveMemberInput input) {
    service.removeMember(id, userId, input.reassignTo(), false);
  }
  @PostMapping("/members/leave")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void leave(@PathVariable String id) {
    service.removeMember(id, null, null, true);
  }
}
