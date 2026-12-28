package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_notifications", indexes = @Index(columnList = "membership_id, created_at"))
public class FrameNotification extends Base {
  @Column(name = "membership_id", length = 36, nullable = false)
  public String membershipId;
  @Column(name = "document_key", length = 64, nullable = false)
  public String documentKey;
  /** 评论通知的评论 id；任务通知为空串。 */
  @Column(name = "comment_id", length = 36, nullable = false)
  public String commentId;
  @Column(length = 32, nullable = false)
  public String reason;
  public boolean seen;
  /** 任务通知类型 assign/review/retake/approve；评论通知为空串。 */
  @Column(length = 16, nullable = false)
  public String kind = "";
  @Column(length = 64, nullable = false)
  public String actor = "";
  @Column(length = 255, nullable = false)
  public String title = "";
  @Column(length = 512, nullable = false)
  public String preview = "";
  @Column(name = "shot_id", length = 64, nullable = false)
  public String shotId = "";
  @Column(name = "task_type", length = 16, nullable = false)
  public String taskType = "";
}
