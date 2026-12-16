package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "creation_plans", uniqueConstraints = @UniqueConstraint(columnNames = {
      "projectId","number"
    }
))
public class CreationPlan extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  public int number;
  public int briefRevision;
  @Column(length = 36)
  public String basePlanId;
  @Column(nullable = false, length = 20)
  public String source;
  @Column(nullable = false, length = 36)
  public String authorId;
  @Lob @Column(nullable = false)
  public String body;
  public boolean stale;
  @Column(length = 36)
  public String scriptId;
  public boolean tasksCreated;
  @Column(length = 36)
  public String approvedBy;
  public java.time.LocalDateTime approvedAt;
}
