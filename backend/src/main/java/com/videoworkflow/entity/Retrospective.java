package com.videoworkflow.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity @Table(name = "retrospectives")
public class Retrospective extends Base {
  @Column(nullable = false, length = 36) public String projectId;
  @Column(nullable = false, length = 36) public String publicationId;
  @Column(nullable = false, length = 40) public String platform;
  @Column(nullable = false) public LocalDateTime observedAt;
  @Column(nullable = false, length = 20) public String basis;
  public LocalDateTime periodStart;
  @Column(nullable = false, length = 20) public String source;
  @Column(length = 1000) public String sourceNote;
  public Long views;
  public Long likes;
  public Long comments;
  public Long favorites;
  public Long shares;
  public Long followers;
  @Column(length = 2000) public String conclusion;
  @Column(length = 2000) public String wins;
  @Column(length = 2000) public String problems;
  @Column(length = 2000) public String nextAction;
  @Column(length = 1000) public String correctionNote;
  @Column(nullable = false, length = 36) public String authorId;
  @Column(nullable = false, length = 60) public String author;
  public LocalDateTime deletedAt;
  @Column(length = 36) public String topicId;
}
