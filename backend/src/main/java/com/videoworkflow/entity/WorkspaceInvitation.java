package com.videoworkflow.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "frame_invitations", indexes = @Index(columnList = "email, status"))
public class WorkspaceInvitation extends Base {
  @ManyToOne(optional = false)
  public FrameWorkspace workspace;
  @ManyToOne
  @JoinColumn(name="inviter_id")
  public Account inviter;
  public String email;
  public String permission;
  public String job;
  public String status = "PENDING";
  public String digest;
  public LocalDateTime expiresAt;
}
