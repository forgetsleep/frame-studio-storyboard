package com.videoworkflow.repository;

import com.videoworkflow.entity.AiJob;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AiJobRepository extends JpaRepository<AiJob, String> {
  java.util.List<AiJob> findByStatusIn(java.util.Collection<String> statuses);
  java.util.Optional<AiJob> findByProjectIdAndActorIdAndRequestKey(String projectId, String actorId, String requestKey);
  boolean existsByProjectIdAndStatusIn(String projectId, java.util.Collection<String> statuses);
}
