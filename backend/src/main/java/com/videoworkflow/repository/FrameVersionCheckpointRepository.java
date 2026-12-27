package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FrameVersionCheckpointRepository
    extends JpaRepository<FrameVersionCheckpoint, String> {
  List<FrameVersionCheckpoint> findByWorkspaceAndDocIdOrderByAtDesc(
      FrameWorkspace space, String docId);
  Optional<FrameVersionCheckpoint> findByWorkspaceAndDocIdAndId(
      FrameWorkspace space, String docId, String id);
}
