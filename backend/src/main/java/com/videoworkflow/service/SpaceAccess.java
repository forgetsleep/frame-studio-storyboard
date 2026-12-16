package com.videoworkflow.service;

import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class SpaceAccess {
  private final AuthService auth;
  private final FrameWorkspaceRepository spaces;
  private final WorkspaceMembers members;
  private final HttpServletRequest request;

  SpaceAccess(AuthService auth, FrameWorkspaceRepository spaces, WorkspaceMembers members,
      HttpServletRequest request) {
    this.auth = auth;
    this.spaces = spaces;
    this.members = members;
    this.request = request;
  }

  public FrameWorkspace current() {
    String id = request.getHeader("X-Workspace");
    if (id == null) id = request.getParameter("space");
    if (id == null) return spaces.findByOwnerId(auth.current().id);
    return require(id);
  }

  public FrameWorkspace require(String id) {
    var space = spaces.lockSpace(id);
    if (space == null || role(space) == null)
      throw new ResponseStatusException(FORBIDDEN, "无权访问此工作空间");
    return space;
  }

  public String role(FrameWorkspace space) {
    var actor = auth.current();
    if (space.proprietor().id.equals(actor.id)) return "OWNER";
    var row = member(space, actor.id);
    return row == null ? null : row.permission;
  }

  public WorkspaceMember member(FrameWorkspace space, String id) {
    return space.team() ? members.findByWorkspaceAndAccountId(space, id) : null;
  }
}
