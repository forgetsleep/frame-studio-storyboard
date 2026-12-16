package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkspaceInvitations extends JpaRepository<WorkspaceInvitation, String> {
  @org.springframework.data.jpa.repository.Query("select i.workspace.id from WorkspaceInvitation i where i.id=?1")
  String spaceId(String id);
  @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
  WorkspaceInvitation findLockedById(String id);
  List<WorkspaceInvitation> findByWorkspaceAndStatus(FrameWorkspace space, String status);
  List<WorkspaceInvitation> findByEmailAndStatus(String email, String status);
}
