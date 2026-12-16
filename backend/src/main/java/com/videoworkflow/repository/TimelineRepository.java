package com.videoworkflow.repository;

import com.videoworkflow.entity.TimelineVersion;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TimelineRepository extends JpaRepository<TimelineVersion, String> {
  List<TimelineVersion> findByProjectIdOrderByVersionNumberDesc(String id);
}
