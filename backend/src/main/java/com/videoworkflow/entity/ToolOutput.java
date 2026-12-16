package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "tool_outputs")
public class ToolOutput extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String planId;
  @Column(nullable = false, length = 40)
  public String toolId;
  @Column(nullable = false, length = 36)
  public String authorId;
  @Column(nullable = false, length = 120)
  public String filename;
  @Lob @com.fasterxml.jackson.annotation.JsonIgnore
  public byte[] content;
}
