package com.videoworkflow.repository;

import com.videoworkflow.entity.ProjectMember;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemberRepository extends JpaRepository<ProjectMember, String> {
  List<ProjectMember> findByProjectId(String projectId);
  boolean existsByProjectIdAndUserId(String projectId, String userId);
}
