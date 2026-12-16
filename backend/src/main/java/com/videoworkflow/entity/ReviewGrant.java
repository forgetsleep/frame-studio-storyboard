package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_review_grants", indexes=@Index(columnList="boardKey"))
public class ReviewGrant extends Base {
  @Column(nullable=false)
  public String boardKey;
  public String accountId;
  public String username;
  public String job;
}
