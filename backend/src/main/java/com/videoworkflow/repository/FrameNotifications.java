package com.videoworkflow.repository;

import com.videoworkflow.entity.FrameNotification;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FrameNotifications extends JpaRepository<FrameNotification,String> {
  List<FrameNotification> findByMembershipIdOrderByCreatedAtDesc(String membershipId);
  void deleteByCommentId(String commentId);
  void deleteByMembershipId(String membershipId);
}
