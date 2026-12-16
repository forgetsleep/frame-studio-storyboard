package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_shots",
    uniqueConstraints = @UniqueConstraint(columnNames = {"workspace_id", "client_id"}),
    indexes = @Index(columnList = "document_id, sort_index"))
public class FrameShot extends FrameItem {
  @ManyToOne(optional = false)
  public FrameDocument document;
  public double duration;
}
