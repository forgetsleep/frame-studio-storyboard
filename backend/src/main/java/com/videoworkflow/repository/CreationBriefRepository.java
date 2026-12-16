package com.videoworkflow.repository;

import com.videoworkflow.entity.CreationBrief;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CreationBriefRepository extends JpaRepository<CreationBrief, String> {
  java.util.Optional<CreationBrief> findByProjectId(String projectId);
}
