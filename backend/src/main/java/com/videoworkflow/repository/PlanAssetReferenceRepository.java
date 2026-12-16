package com.videoworkflow.repository;

import com.videoworkflow.entity.PlanAssetReference;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PlanAssetReferenceRepository extends JpaRepository<PlanAssetReference, String> {
  java.util.List<PlanAssetReference> findByPlanId(String planId);
}
