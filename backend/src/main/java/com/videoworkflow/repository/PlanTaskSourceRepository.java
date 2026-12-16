package com.videoworkflow.repository;

import com.videoworkflow.entity.PlanTaskSource;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PlanTaskSourceRepository extends JpaRepository<PlanTaskSource, String> {
  java.util.List<PlanTaskSource> findByProjectId(String projectId);
}
