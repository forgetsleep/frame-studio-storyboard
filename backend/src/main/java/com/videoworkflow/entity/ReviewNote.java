package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "review_notes", uniqueConstraints = @UniqueConstraint(
    columnNames = {"projectId", "authorId", "requestId"}))
public class ReviewNote extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String versionId;
  @Column(length = 36)
  public String parentId;
  @Column(nullable = false, length = 36)
  public String authorId;
  @Column(nullable = false, length = 60)
  public String author;
  @Column(nullable = false, length = 2000)
  public String content;
  public Integer timecodeSeconds;
  @Column(length = 16)
  public String noteStatus;
  @Column(nullable = false, length = 16)
  public String eventType;
  @Column(nullable = false, length = 36)
  public String requestId;
}
