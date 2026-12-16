package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_guest_responses", indexes=@Index(columnList="linkId"))
public class GuestResponse extends Base {
  @Column(length=36,nullable=false)
  public String linkId;
  public String guestName;
  public String decision;
  @Column(length=2000)
  public String message;
  public int revisionNo;
  @Column(length=64)
  public String shotKey;
  @Column(length=36)
  public String parentKey;
  @Column(nullable=false)
  public boolean resolved;
}
