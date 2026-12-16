package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FrameAssetRepository extends JpaRepository<FrameAsset,String> {
  List<FrameAsset> findByWorkspace(FrameWorkspace workspace);
  FrameAsset findByWorkspaceAndId(FrameWorkspace workspace, String id);
}
