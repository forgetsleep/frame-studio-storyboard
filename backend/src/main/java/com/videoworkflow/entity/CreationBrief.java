package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "creation_briefs")
public class CreationBrief extends Base {
  @Column(nullable = false, unique = true, length = 36)
  public String projectId;
  public int revision;
  @Column(length = 36)
  public String headPlanId;
  @Column(length = 36)
  public String approvedPlanId;
  @Lob @Column(nullable = false)
  public String body;
}
