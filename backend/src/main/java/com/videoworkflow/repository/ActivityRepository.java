package com.videoworkflow.repository;

import com.videoworkflow.entity.Activity;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ActivityRepository extends JpaRepository<Activity, String> {
  List<Activity> findTop100ByProjectIdOrderByCreatedAtDesc(String id);
}
