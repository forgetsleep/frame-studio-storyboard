package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_notifications", indexes = @Index(columnList = "membership_id, created_at"))
public class FrameNotification extends Base {
  @Column(name = "membership_id", length = 36, nullable = false)
  public String membershipId;
  @Column(name = "document_key", length = 36, nullable = false)
  public String documentKey;
  @Column(name = "comment_id", length = 36, nullable = false)
  public String commentId;
  @Column(length = 32, nullable = false)
  public String reason;
  public boolean seen;
}
