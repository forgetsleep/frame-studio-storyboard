package com.videoworkflow.repository;

import com.videoworkflow.entity.FrameWorkspace;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

public interface FrameWorkspaceRepository extends JpaRepository<FrameWorkspace, String> {
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select w from FrameWorkspace w where w.id = ?1")
  FrameWorkspace lockSpace(String id);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  FrameWorkspace findByOwnerId(String ownerId);

  FrameWorkspace findOneByOwnerId(String ownerId);
}
