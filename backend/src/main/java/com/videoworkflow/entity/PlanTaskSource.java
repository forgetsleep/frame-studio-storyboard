package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "plan_task_sources")
public class PlanTaskSource extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String planId;
  @Column(nullable = false, unique = true, length = 36)
  public String taskId;
  @Column(length = 64)
  public String shotId;
}
