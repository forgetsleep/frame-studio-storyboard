package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="studio_model_settings")
public class StudioModelSettings {
  @Id @Column(length=36)
  public String accountId;
  @Version public Long revision;
  public String selected;
  @Column(columnDefinition="longtext", nullable=false)
  public String profiles = "{}";
}
