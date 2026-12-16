package com.videoworkflow.repository;

import com.videoworkflow.entity.ReviewEvent;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReviewEventRepository extends JpaRepository<ReviewEvent,String> {
  List<ReviewEvent> findTop100ByBoardKeyInOrderBySentDesc(java.util.Collection<String> keys);
  List<ReviewEvent> findByBoardKeyOrderByCreatedAt(String boardKey);
}
