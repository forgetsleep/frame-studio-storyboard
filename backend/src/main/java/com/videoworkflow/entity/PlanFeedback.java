package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "plan_feedback")
public class PlanFeedback extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String planId;
  @Column(nullable = false, length = 36)
  public String authorId;
  @Column(nullable = false, length = 2000)
  public String content;
}
