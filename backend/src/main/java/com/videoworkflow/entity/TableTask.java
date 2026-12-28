package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_table_tasks",indexes=@Index(columnList="account_id,workspace_id"))
public class TableTask extends Base {
  @Column(name="account_id",nullable=false) public String accountId;
  @Column(name="workspace_id",nullable=false) public String workspaceId;
  @Column(nullable=false,unique=true) public String chatId;
  public String projectId;
  public String title;
  public String status;
  public String failure;
  public int completed;
  public int total;
  @Version public Long revision;
  @Column(columnDefinition="longtext",nullable=false) public String payload;
}
