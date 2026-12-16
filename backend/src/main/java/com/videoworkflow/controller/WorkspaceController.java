package com.videoworkflow.controller;

import com.videoworkflow.dto.WorkspaceDtos.*;
import com.videoworkflow.service.TeamService;
import jakarta.validation.Valid;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class WorkspaceController {
  private final TeamService teams;

  WorkspaceController(TeamService teams) {
    this.teams = teams;
  }

  @GetMapping("/workspaces")
  public List<Space> list() {
    return teams.list();
  }

  @PostMapping("/workspaces")
  public Space create(@Valid @RequestBody Profile input) {
    return teams.save(null, input);
  }

  @GetMapping("/workspaces/{id}")
  public Space get(@PathVariable String id) {
    return teams.get(id);
  }

  @PatchMapping("/workspaces/{id}")
  public Space edit(@PathVariable String id,
      @Valid @RequestBody Profile input) {
    return teams.save(id, input);
  }

  @GetMapping("/workspaces/{id}/members")
  public List<Person> members(@PathVariable String id) {
    return teams.roster(id);
  }

  @PatchMapping("/workspaces/{id}/members/{userId}")
  public Map<String, Boolean> update(@PathVariable String id,
      @PathVariable String userId,
      @Valid @RequestBody Assignment input) {
    return teams.change(id, userId, input);
  }

  @DeleteMapping("/workspaces/{id}/members/{userId}")
  public Map<String, Boolean> remove(@PathVariable String id,
      @PathVariable String userId) {
    return teams.change(id, userId, null);
  }

  @PostMapping("/workspaces/{id}/leave")
  public Map<String, Boolean> leave(@PathVariable String id) {
    return teams.change(id, null, null);
  }

  @GetMapping("/workspaces/{id}/invitations")
  public List<Ticket> pending(@PathVariable String id) {
    return teams.pending(id);
  }

  @PostMapping("/workspaces/{id}/invitations")
  public Ticket invite(@PathVariable String id,
      @Valid @RequestBody Invite input) {
    return teams.invite(id, input);
  }

  @DeleteMapping("/workspaces/{id}/invitations/{ticket}")
  public Ticket cancel(@PathVariable String id,
      @PathVariable String ticket) {
    return teams.revise(id, ticket, false);
  }

  @PostMapping("/workspaces/{id}/invitations/{ticket}/renew")
  public Ticket renew(@PathVariable String id,
      @PathVariable String ticket) {
    return teams.revise(id, ticket, true);
  }

  @GetMapping("/me/invitations")
  public List<Ticket> inbox() {
    return teams.inbox();
  }

  @PostMapping("/invitations/{id}/preview")
  public Preview preview(@PathVariable String id, @RequestBody Proof input, java.security.Principal principal) {
    return teams.preview(id, input, principal != null);
  }

  @PostMapping("/invitations/{id}/accept")
  public Ticket accept(@PathVariable String id,
      @Valid @RequestBody Proof input) {
    return teams.respond(id, input, true);
  }

  @PostMapping("/invitations/{id}/reject")
  public Ticket reject(@PathVariable String id,
      @Valid @RequestBody Proof input) {
    return teams.respond(id, input, false);
  }
}
