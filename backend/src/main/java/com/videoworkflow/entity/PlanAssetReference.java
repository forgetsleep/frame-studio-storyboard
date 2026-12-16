package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "plan_asset_references")
public class PlanAssetReference extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String planId;
  @Column(length = 64)
  public String shotId;
  @Column(nullable = false, length = 36)
  public String assetId;
  @Column(nullable = false, length = 500)
  public String purpose;
}
