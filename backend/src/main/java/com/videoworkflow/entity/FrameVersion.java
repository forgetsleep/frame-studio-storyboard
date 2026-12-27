package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_versions",
    uniqueConstraints=@UniqueConstraint(columnNames={"workspace_id","doc_id","version_no"}))
public class FrameVersion extends Base {
  @ManyToOne(optional=false)
  @JoinColumn(name="workspace_id")
  public FrameWorkspace workspace;
  @Column(nullable=false,length=64)
  public String docId;
  public int versionNo;
  // 团队版里程碑元数据（标题/状态/批准锁定）存在 snapshot JSON 内，需可更新；
  // 快照内容 data 本身仍只在建版时写入，后续接口只改元数据字段。
  @Column(nullable=false,columnDefinition="longtext")
  public String snapshot;
}
