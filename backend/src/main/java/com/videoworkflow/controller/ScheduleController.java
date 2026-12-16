package com.videoworkflow.controller;

import com.videoworkflow.enums.*;
import java.time.LocalDate;
import java.util.*;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;
import com.videoworkflow.service.ScheduleService;
import com.videoworkflow.service.ScheduleService.*;

@RestController
@RequestMapping("/api/schedule")
public class ScheduleController {
  private final ScheduleService service;
  public ScheduleController(ScheduleService service) {
    this.service = service;
  }
  @GetMapping
  public List<Entry> schedule(
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from, @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to, @RequestParam(defaultValue = "false") boolean includeArchived) {
    return service.schedule(from, to, includeArchived);
  }
}
