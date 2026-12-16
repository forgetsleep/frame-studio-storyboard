package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_documents",
    uniqueConstraints = @UniqueConstraint(columnNames = {"workspace_id", "client_id"}),
    indexes = @Index(columnList = "project_id, sort_index"))
public class FrameDocument extends FrameItem {
  @ManyToOne(optional = false)
  public FrameProject project;
  public String kind;
  public String name;
}
