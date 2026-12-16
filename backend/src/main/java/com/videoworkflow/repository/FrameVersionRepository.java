package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FrameVersionRepository extends JpaRepository<FrameVersion,String> {
  java.util.Optional<FrameVersion> findByWorkspaceAndDocIdAndVersionNo(FrameWorkspace space, String docId, int versionNo);
  List<FrameVersion> findByWorkspaceAndDocIdOrderByVersionNoDesc(FrameWorkspace space,String docId);
  List<FrameVersion> findByWorkspace(FrameWorkspace space);
}
