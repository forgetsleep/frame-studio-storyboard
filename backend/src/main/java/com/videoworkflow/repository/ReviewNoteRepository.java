package com.videoworkflow.repository;

import com.videoworkflow.entity.ReviewNote;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReviewNoteRepository extends JpaRepository<ReviewNote, String> {
  List<ReviewNote> findByProjectIdOrderByCreatedAtAsc(String projectId);
  Optional<ReviewNote> findByProjectIdAndAuthorIdAndRequestId(String projectId, String authorId, String requestId);
  boolean existsByProjectIdAndNoteStatusIn(String projectId, List<String> statuses);
}
