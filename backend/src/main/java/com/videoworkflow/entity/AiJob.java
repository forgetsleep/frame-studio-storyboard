package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "ai_jobs", uniqueConstraints = @UniqueConstraint(columnNames = {
      "projectId","actorId","requestKey"
    }
))
public class AiJob extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String actorId;
  @Column(nullable = false, length = 80)
  public String requestKey;
  @Column(nullable = false, length = 20)
  public String status;
  @Column(nullable = false, length = 40)
  public String provider;
  @Column(nullable = false, length = 120)
  public String model;
  @Lob @Column(nullable = false)
  public String inputSnapshot;
  @Column(length = 36)
  public String resultPlanId;
  @Column(length = 500)
  public String message;
}
