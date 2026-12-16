package com.videoworkflow.controller;

import com.videoworkflow.dto.WorkflowDtos;
import com.videoworkflow.dto.StudioDtos.*;
import com.videoworkflow.dto.CreationDtos.*;
import com.videoworkflow.service.CreationService;
import com.videoworkflow.entity.Project;
import com.videoworkflow.service.*;
import com.videoworkflow.service.AccessService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/studio")
public class StudioController {
  private final WorkflowService workflow;
  private final CreationService creation;
  private final ProjectRolesService roles;
  private final AccessService access;
  private final PipelineService pipeline;
  private final EntityManager db;

  public StudioController(WorkflowService workflow, CreationService creation,
      ProjectRolesService roles, AccessService access, EntityManager db, PipelineService pipeline) {
    this.pipeline = pipeline;
    this.workflow = workflow;
    this.creation = creation;
    this.roles = roles;
    this.access = access;
    this.db = db;
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public Project start(@Valid @RequestBody Start input) {
    var b = input.brief();
    boolean team = input.projectType().equals("TEAM");
    var project = workflow.start(new WorkflowDtos.TopicInput(b.theme(), b.requirements(),
        b.audience(), b.platform(), false, input.projectType(), team ? input.dueDate() : null));
    creation.saveBrief(project.id, new BriefInput(0, b));
    if (team && input.ownerId() != null && !input.ownerId().equals(project.ownerId)) {
      pipeline.addMember(project.id, input.ownerId());
      roles.transfer(project.id, new ProjectRolesService.Transfer(input.ownerId(), project.ownerId));
    }
    return project;
  }

  @GetMapping
  @Transactional(readOnly = true)
  public List<Summary> list() {
    var visible = workflow.projects(true);
    if (visible.isEmpty()) return List.of();
    var ids = visible.stream().map(p -> p.id).toList();
    // Only fetch progress metadata. Brief bodies and media stay in their project.
    var rows = db.createQuery("""
        select p.id, (select max(a.createdAt) from Activity a where a.projectId=p.id),
          b.revision, b.headPlanId,
          exists(select t.id from Task t where t.projectId=p.id),
          exists(select v.id from VideoVersion v where v.projectId=p.id
            and v.scriptId=p.confirmedScriptId and v.versionNumber =
              (select max(x.versionNumber) from VideoVersion x where x.projectId=p.id)),
          (select max(cp.createdAt) from CreationPlan cp where cp.projectId=p.id)
        from Project p left join CreationBrief b on b.projectId=p.id
        where p.id in :ids
        """, Object[].class).setParameter("ids", ids).getResultList();
    var metadata = new HashMap<String, Object[]>();
    for (var row : rows) metadata.put((String) row[0], row);
    return visible.stream().map(p -> {
      var row = metadata.get(p.id);
      var last = row[1] == null ? p.createdAt : (LocalDateTime) row[1];
      if (row[6] instanceof LocalDateTime saved && saved.isAfter(last)) last = saved;
      return new Summary(p, access.manages(p), access.edits(p), last,
          row[2] != null && (int) row[2] > 0, row[3] != null, (boolean) row[4], (boolean) row[5]);
    }).toList();
  }
}
