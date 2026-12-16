package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Discussion")
@Table(
    name = "project_discussions", indexes = @Index(name = "idx_discussion_project", columnList = "projectId,createdAt"))
public class Discussion extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String authorId;
  @Column(nullable = false, length = 60)
  public String author;
  @Column(nullable = false, length = 2000)
  public String content;
  public LocalDateTime removedAt;
  @Column(length = 36)
  public String removedBy;
}
