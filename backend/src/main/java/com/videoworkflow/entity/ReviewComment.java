package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_review_comments", indexes=@Index(columnList="boardKey"))
public class ReviewComment extends Base {
  @Column(nullable=false)
  public String boardKey;
  public String shotId;
  public String authorId;
  public String name;
  public String job;
  @Column(columnDefinition="longtext")
  public String message;
  public String parent;
  @Column(columnDefinition="longtext")
  public String attachment;
  public boolean team;
  public boolean done;
  public Double cue;
  public Long sent;
  public String legacyId;
  public String legacyParent;
  public boolean plain;
}
