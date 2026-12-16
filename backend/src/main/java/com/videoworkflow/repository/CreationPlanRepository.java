package com.videoworkflow.repository;

import com.videoworkflow.entity.CreationPlan;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CreationPlanRepository extends JpaRepository<CreationPlan, String> {
  java.util.List<CreationPlan> findByProjectIdOrderByNumberDesc(String projectId);
}
