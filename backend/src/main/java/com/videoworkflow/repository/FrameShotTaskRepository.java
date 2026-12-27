package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FrameShotTaskRepository extends JpaRepository<FrameShotTask, String> {
  List<FrameShotTask> findByWorkspaceOrderByCreatedAt(FrameWorkspace space);
  FrameShotTask findByWorkspaceAndDocIdAndShotIdAndTaskType(
      FrameWorkspace space, String docId, String shotId, String taskType);
}
