package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_projects",
    uniqueConstraints = @UniqueConstraint(columnNames = {"workspace_id", "client_id"}),
    indexes = @Index(columnList = "parent_id, sort_index"))
public class FrameProject extends FrameItem {
  @ManyToOne
  public FrameProject parent;
  public String name;
  @Column(length = 36)
  public String creatorId;
  @Column(length = 36)
  public String leaderId;
  @ElementCollection
  @CollectionTable(name="frame_project_members", joinColumns=@JoinColumn(name="project_id"),
      uniqueConstraints=@UniqueConstraint(columnNames={"project_id","account_id"}))
  @Column(name="account_id", length=36, nullable=false)
  public java.util.Set<String> participants = new java.util.LinkedHashSet<>();
  public boolean favorite;
  public java.time.LocalDateTime archivedAt;
  public String coverAssetId;
}
