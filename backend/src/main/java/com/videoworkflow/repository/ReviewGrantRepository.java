package com.videoworkflow.repository;

import com.videoworkflow.entity.ReviewGrant;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReviewGrantRepository extends JpaRepository<ReviewGrant,String> {
  List<ReviewGrant> findByBoardKeyOrderByCreatedAt(String boardKey);
}
