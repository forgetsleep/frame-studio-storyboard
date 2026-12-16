package com.videoworkflow.repository;

import com.videoworkflow.entity.ScriptVersion;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ScriptRepository extends JpaRepository<ScriptVersion, String> {
  List<ScriptVersion> findByProjectIdOrderByVersionNumberDesc(String id);
}
