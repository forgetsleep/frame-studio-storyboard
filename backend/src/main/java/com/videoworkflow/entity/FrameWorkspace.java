package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "frame_workspaces")
public class FrameWorkspace extends Base {
  @org.hibernate.annotations.OnDelete(action = org.hibernate.annotations.OnDeleteAction.CASCADE)
  @OneToOne
  @JoinColumn(name = "owner_id", unique = true)
  public Account owner;

  // owner_id remains unique for personal spaces. Teams have an independent owner.
  @ManyToOne
  public Account teamOwner;
  public String name;
  public String description;
  @Column(columnDefinition = "longtext")
  public String avatar;

  public boolean team() {
    return teamOwner != null;
  }

  public Account proprietor() {
    return team() ? teamOwner : owner;
  }

  public long revision;

  @Column(columnDefinition = "longtext", nullable = false)
  public String preferences = "{}";
}
