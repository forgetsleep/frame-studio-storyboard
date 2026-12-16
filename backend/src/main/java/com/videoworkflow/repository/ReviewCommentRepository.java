package com.videoworkflow.repository;

import com.videoworkflow.entity.ReviewComment;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReviewCommentRepository extends JpaRepository<ReviewComment,String> {
  List<ReviewComment> findByBoardKeyOrderByCreatedAt(String boardKey);
}
