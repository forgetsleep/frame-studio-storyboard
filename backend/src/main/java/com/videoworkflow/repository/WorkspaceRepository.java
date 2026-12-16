package com.videoworkflow.repository;

import com.videoworkflow.entity.WorkspaceLock;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkspaceRepository extends JpaRepository<WorkspaceLock, Long> {
}
