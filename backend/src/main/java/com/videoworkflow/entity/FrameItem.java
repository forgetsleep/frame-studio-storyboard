package com.videoworkflow.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@MappedSuperclass
public abstract class FrameItem extends Base {
  @ManyToOne(optional = false)
  public FrameWorkspace workspace;

  @Column(nullable = false, length = 64)
  public String clientId;

  public int sortIndex;

  @Column(nullable = false, columnDefinition = "longtext")
  public String content;

  public LocalDateTime updatedAt = LocalDateTime.now();

  public void update(String data, int position) {
    if (!data.equals(content) || position != sortIndex) {
      content = data;
      sortIndex = position;
      updatedAt = LocalDateTime.now();
    }
  }
}
