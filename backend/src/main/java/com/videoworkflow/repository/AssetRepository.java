package com.videoworkflow.repository;

import com.videoworkflow.entity.Asset;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AssetRepository extends JpaRepository<Asset, String> {
  List<Asset> findByProjectIdOrderByCreatedAtDesc(String id);
}
