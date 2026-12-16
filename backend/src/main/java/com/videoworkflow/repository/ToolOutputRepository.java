package com.videoworkflow.repository;

import com.videoworkflow.entity.ToolOutput;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ToolOutputRepository extends JpaRepository<ToolOutput, String> {
  java.util.List<ToolOutput> findByProjectIdAndToolIdOrderByCreatedAtDesc(String projectId, String toolId);
}
