package com.videoworkflow.controller;

import com.videoworkflow.dto.WorkflowDtos.*;
import com.videoworkflow.entity.Task;
import com.videoworkflow.entity.Topic;
import com.videoworkflow.entity.Project;
import com.videoworkflow.service.WorkflowService;
import com.videoworkflow.enums.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class WorkflowController {
  @PostMapping("/projects/{id}/tasks/initialize")
  @ResponseStatus(HttpStatus.CREATED)
  public List<Task> initializeTasks(
      @PathVariable String id, @Valid @RequestBody TaskBatchInput input) {
    return service.initializeTasks(id, input.tasks());
  }
  private final WorkflowService service;
  public WorkflowController(WorkflowService service) {
    this.service = service;
  }
  @GetMapping("/tasks/mine")
  public List<Task> mine(@RequestParam(defaultValue = "false") boolean includeArchived) {
    return service.mine(includeArchived);
  }
  @GetMapping("/topics")
  public List<Topic> topics() {
    return service.topics();
  }
  @PostMapping("/projects/start")
  @ResponseStatus(HttpStatus.CREATED)
  public Project start(@Valid @RequestBody TopicInput input) {
    return service.start(input);
  }

  @PostMapping("/topics")
  @ResponseStatus(HttpStatus.CREATED)
  public Topic create(@Valid @RequestBody TopicInput i) {
    return service.createTopic(i);
  }
  @PutMapping("/topics/{id}")
  public Topic edit(@PathVariable String id, @Valid @RequestBody TopicInput i) {
    return service.editTopic(id, i);
  }
  @DeleteMapping("/topics/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void delete(@PathVariable String id) {
    service.deleteTopic(id);
  }

  @PutMapping("/projects/{id}/deadline")
  public Project updateDeadline(@PathVariable String id, @RequestBody Deadline input) {
    return service.updateDeadline(id, input);
  }

  @PostMapping("/topics/{id}/promote")
  public Project promote(@PathVariable String id, @Valid @RequestBody(required = false) Promotion input) {
    return service.promote(id, input);
  }
  @GetMapping("/projects")
  public List<Project> projects(@RequestParam(defaultValue = "false") boolean includeArchived) {
    return service.projects(includeArchived);
  }
  @GetMapping("/projects/{id}/archive-impact")
  public WorkflowService.ArchiveImpact archiveImpact(@PathVariable String id) {
    return service.archiveImpact(id);
  }
  @PostMapping("/projects/{id}/archive")
  public Project archive(@PathVariable String id, @RequestBody WorkflowService.ArchiveImpact impact) {
    return service.archive(id, true, impact);
  }
  @PostMapping("/projects/{id}/restore")
  public Project restore(@PathVariable String id) {
    return service.archive(id, false, null);
  }
  @GetMapping("/projects/{id}")
  public Project project(@PathVariable String id) {
    return service.project(id);
  }
  @GetMapping("/projects/{id}/brief")
  public Topic brief(@PathVariable String id) {
    return service.brief(id);
  }
  @GetMapping("/projects/{id}/tasks")
  public List<Task> tasks(@PathVariable String id) {
    return service.tasks(id);
  }
  @PostMapping("/projects/{id}/tasks")
  @ResponseStatus(HttpStatus.CREATED)
  public Task createTask(@PathVariable String id, @Valid @RequestBody TaskInput i) {
    return service.createTask(id, i);
  }
  @PutMapping("/projects/{id}/tasks/{taskId}")
  public Task editTask(
      @PathVariable String id, @PathVariable String taskId, @Valid @RequestBody TaskInput i) {
    return service.editTask(id, taskId, i);
  }
  @PatchMapping("/projects/{id}/tasks/{taskId}/status")
  public Task status(
      @PathVariable String id, @PathVariable String taskId, @Valid @RequestBody StatusInput i) {
    return service.updateTask(id, taskId, i);
  }
  @DeleteMapping("/projects/{id}/tasks/{taskId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteTask(@PathVariable String id, @PathVariable String taskId) {
    service.deleteTask(id, taskId);
  }
}
