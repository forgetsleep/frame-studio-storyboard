package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FrameStarRepository extends JpaRepository<FrameStar, String> {
  List<FrameStar> findByWorkspaceAndAccountId(FrameWorkspace space, String accountId);
  FrameStar findByWorkspaceAndAccountIdAndProjectId(FrameWorkspace space, String accountId,
      String projectId);
  void deleteByWorkspaceAndAccountId(FrameWorkspace space, String accountId);
}
