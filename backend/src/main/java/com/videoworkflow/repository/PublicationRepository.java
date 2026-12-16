package com.videoworkflow.repository;

import com.videoworkflow.entity.Publication;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PublicationRepository extends JpaRepository<Publication, String> {
  List<Publication> findByProjectIdOrderByPlannedAtAsc(String id);
  List<Publication>
  findByProjectIdInAndPlannedAtGreaterThanEqualAndPlannedAtLessThanOrderByPlannedAtAsc(
      Collection<String> ids, java.time.LocalDateTime start, java.time.LocalDateTime end);
  boolean existsByProjectIdAndStatus(String id, String status);
}
