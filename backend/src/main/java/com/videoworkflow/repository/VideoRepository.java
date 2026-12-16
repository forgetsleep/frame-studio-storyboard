package com.videoworkflow.repository;

import com.videoworkflow.entity.VideoVersion;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface VideoRepository extends JpaRepository<VideoVersion, String> {
  List<VideoVersion> findByProjectIdOrderByVersionNumberDesc(String id);
  boolean existsByAssetId(String id);
}
