package com.videoworkflow.service;

import org.springframework.stereotype.Service;
import com.videoworkflow.repository.PublicationRepository;
import com.videoworkflow.entity.Publication;
import com.videoworkflow.entity.Project;
import com.videoworkflow.enums.*;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ScheduleService {
  private final WorkflowService workflow;
  private final PublicationRepository publications;
  ScheduleService(WorkflowService workflow, PublicationRepository publications) {
    this.workflow = workflow;
    this.publications = publications;
  }
  public record Entry(
      Publication publication,
      String projectTitle,
      boolean archived
  ) {
  }
  public List<Entry> schedule(
      @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from, @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to, boolean includeArchived) {
    long days = ChronoUnit.DAYS.between(from, to);
    if (days < 0 || days > 366 || to.getYear() > 9998 || from.getYear() < 1)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "日期范围须为0至366天");
    Map<String, Project> visible = workflow.projects(includeArchived).stream().collect(Collectors.toMap(p -> p.id, p -> p));
    if (visible.isEmpty()) return List.of();
    return publications
      .findByProjectIdInAndPlannedAtGreaterThanEqualAndPlannedAtLessThanOrderByPlannedAtAsc(
        visible.keySet(), from.atStartOfDay(), to.plusDays(1).atStartOfDay())
      .stream()
      .map(p -> new Entry(p, visible.get(p.projectId).title, visible.get(p.projectId).archivedAt != null))
      .toList();
  }
}
