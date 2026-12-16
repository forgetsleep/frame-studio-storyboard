package com.videoworkflow.repository;

import com.videoworkflow.entity.Topic;
import jakarta.persistence.LockModeType;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface TopicRepository extends JpaRepository<Topic, String> {
  List<Topic> findAllByOrderByCreatedAtDesc();
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select t from Topic t where t.id = :id")
  Optional<Topic> lockById(@Param("id") String id);
}
