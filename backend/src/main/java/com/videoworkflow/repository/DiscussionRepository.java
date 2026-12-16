package com.videoworkflow.repository;

import com.videoworkflow.entity.Discussion;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DiscussionRepository extends JpaRepository<Discussion, String> {
  org.springframework.data.domain.Slice<Discussion> findByProjectId(
      String projectId, org.springframework.data.domain.Pageable page);
}
