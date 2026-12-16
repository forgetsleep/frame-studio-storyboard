package com.videoworkflow.repository;

import com.videoworkflow.entity.Retrospective;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface RetrospectiveRepository extends JpaRepository<Retrospective, String> {
  List<Retrospective> findByProjectIdOrderByObservedAtDescCreatedAtDesc(String id);
}
