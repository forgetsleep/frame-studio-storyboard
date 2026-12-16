package com.videoworkflow.repository;

import com.videoworkflow.entity.Task;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskRepository extends JpaRepository<Task, String> {
  List<Task> findByProjectIdOrderByCreatedAtAsc(String projectId);
}
