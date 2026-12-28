package com.videoworkflow.entity;

import jakarta.persistence.*;

/**
 * 个人 Agent 对话记录：按账号 + 工作空间隔离，同一空间内成员互不可见，
 * 不属于共享项目数据，写入不递增工作空间 revision。content 存对话 JSON 全文，
 * 其中的 id/title/updatedAt 由服务端覆写，与本行列保持一致。
 */
@Entity
@Table(name = "agent_chats",
    indexes = @Index(columnList = "account_id, workspace_id, updated_at"))
public class AgentChat extends Base {
  @Column(name = "account_id", nullable = false, length = 36)
  public String accountId;

  @Column(name = "workspace_id", nullable = false, length = 36)
  public String workspaceId;

  @Column(nullable = false, length = 200)
  public String title;

  @Column(nullable = false, columnDefinition = "longtext")
  public String content;

  /** 最近保存时刻 epoch 毫秒，服务端写入。 */
  @Column(name = "updated_at", nullable = false)
  public long updatedAt;
}
