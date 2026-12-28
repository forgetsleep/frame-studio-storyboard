package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "agent_chats")
public class AgentChat extends Base {
  @Column(name = "account_id", nullable = false, length = 36)
  public String accountId;

  @Column(name = "workspace_id", nullable = false, length = 36)
  public String workspaceId;

  @Column(nullable = false, length = 200)
  public String title;

  @Column(nullable = false, columnDefinition = "longtext")
  public String content;

  public long updatedAt;
}
