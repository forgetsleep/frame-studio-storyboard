package com.videoworkflow.controller;

import com.videoworkflow.dto.NoteInput;
import com.videoworkflow.entity.ReviewNote;
import com.videoworkflow.service.ReviewNoteService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/projects/{id}/review-notes")
public class ReviewNoteController {
  private final ReviewNoteService service;

  public ReviewNoteController(ReviewNoteService service) {
    this.service = service;
  }

  @GetMapping
  public List<ReviewNote> list(@PathVariable String id) {
    return service.list(id);
  }

  @PostMapping
  public ReviewNote append(@PathVariable String id, @RequestBody @Valid NoteInput input) {
    return service.append(id, input);
  }
}
