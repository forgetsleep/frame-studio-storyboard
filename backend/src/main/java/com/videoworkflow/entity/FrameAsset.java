package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_assets", indexes = @Index(columnList = "workspace_id"))
public class FrameAsset extends Base {
  @ManyToOne(optional = false)
  @JoinColumn(name = "workspace_id")
  public FrameWorkspace workspace;
  public String originalName;
  public String mime;
  public long bytes;
  public String checksum;
  public String thumbnail;
  @Column(columnDefinition = "longtext")
  public String metadata;
}
