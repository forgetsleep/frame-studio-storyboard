package com.videoworkflow.entity;

import jakarta.persistence.*;

/** 个人星标：按账号隔离，不属于共享项目数据，切换不触发整空间保存。 */
@Entity
@Table(name = "frame_stars",
    uniqueConstraints = @UniqueConstraint(columnNames = {"workspace_id", "account_id", "project_id"}),
    indexes = @Index(columnList = "account_id, workspace_id"))
public class FrameStar extends Base {
  @ManyToOne(optional = false)
  public FrameWorkspace workspace;
  @Column(length = 36, nullable = false)
  public String accountId;
  /** 项目的 clientId，与 frame_projects.client_id 对应。 */
  @Column(length = 64, nullable = false)
  public String projectId;
}
