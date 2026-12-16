package com.videoworkflow.repository;

import com.videoworkflow.entity.PlanFeedback;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PlanFeedbackRepository extends JpaRepository<PlanFeedback, String> {
  java.util.List<PlanFeedback> findByPlanIdOrderByCreatedAtAsc(String planId);
}
