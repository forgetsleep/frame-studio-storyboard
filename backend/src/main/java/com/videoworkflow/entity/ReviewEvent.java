package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_review_events", indexes=@Index(columnList="boardKey"))
public class ReviewEvent extends Base {
  @Column(nullable=false)
  public String boardKey;
  public String shotId;
  public String commentId;
  public String name;
  public String job;
  public String actionName;
  public boolean team;
  public Long sent;
}
