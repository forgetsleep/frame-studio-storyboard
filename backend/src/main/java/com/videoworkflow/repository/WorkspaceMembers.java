package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkspaceMembers extends JpaRepository<WorkspaceMember, String> {
  WorkspaceMember findByWorkspaceAndAccountId(FrameWorkspace space, String id);
  List<WorkspaceMember> findByAccountIdOrderByCreatedAt(String id);
  List<WorkspaceMember> findByWorkspaceOrderByCreatedAt(FrameWorkspace space);
}
