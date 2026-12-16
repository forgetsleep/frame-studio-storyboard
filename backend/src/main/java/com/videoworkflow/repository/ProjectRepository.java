package com.videoworkflow.repository;

import com.videoworkflow.entity.Project;
import jakarta.persistence.LockModeType;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface ProjectRepository extends JpaRepository<Project, String> {
  List<Project> findAllByOrderByCreatedAtDesc();
  Optional<Project> findByTopicId(String topicId);
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select p from Project p where p.id = :id")
  Optional<Project> lockById(@Param("id") String id);
}
