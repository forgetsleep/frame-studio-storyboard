package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_board_shares", indexes=@Index(columnList="documentKey"))
public class BoardShare extends Base {
  @Column(length=36,nullable=false)
  public String documentKey;
  @Column(length=64,nullable=false,unique=true)
  public String ticket;
  public String label;
  public String passwordHash;
  public Integer pinned;
  public long expires;
  public boolean revoked;
  public boolean commenting;
  public boolean approval;
  public boolean downloads;
  @Column(columnDefinition="longtext")
  public String appearance;
}
