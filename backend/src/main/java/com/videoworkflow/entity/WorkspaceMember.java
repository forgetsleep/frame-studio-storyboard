package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_members",
    uniqueConstraints = @UniqueConstraint(columnNames = {"workspace_id", "account_id"}))
public class WorkspaceMember extends Base {
  @ManyToOne(optional = false)
  public FrameWorkspace workspace;
  @ManyToOne(optional = false)
  public Account account;
  public String permission;
  public String job;
}
