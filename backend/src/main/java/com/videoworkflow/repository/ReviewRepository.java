package com.videoworkflow.repository;

import com.videoworkflow.entity.Review;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReviewRepository extends JpaRepository<Review, String> {
  List<Review> findByProjectIdOrderByCreatedAtDesc(String id);
}
