package com.videoworkflow.entity;

import jakarta.persistence.*;

/**
 * 团队版自动检查点（Figma 式版本历史，2026-12-27 Julian 定版）。
 * 里程碑仍在 frame_versions（手动建版、带标题/状态/批准锁定），检查点是
 * 有改动时至多 15 分钟一个的自动快照，只属于团队空间。snapshot 存 Doc 快照
 * JSON（评论清空，与里程碑一致：评论在当前 doc 单源保存）。
 */
@Entity
@Table(name = "frame_version_checkpoints",
    indexes = @Index(columnList = "workspace_id, doc_id"))
public class FrameVersionCheckpoint extends Base {
  @ManyToOne(optional = false)
  @JoinColumn(name = "workspace_id")
  public FrameWorkspace workspace;
  @Column(name = "doc_id", length = 64, nullable = false)
  public String docId;
  /** 改动摘要，前端生成（如「修改了 3 处」）；里程碑删信息转入时为原标题。 */
  @Column(length = 500, nullable = false)
  public String summary = "";
  @Column(name = "author_id", length = 36, nullable = false)
  public String authorId = "";
  @Column(name = "author_name", length = 60, nullable = false)
  public String authorName = "";
  /** 快照时刻 epoch 毫秒；里程碑转入时保留原里程碑时刻。 */
  @Column(name = "at_ms", nullable = false)
  public long at;
  /** Doc 快照 JSON。 */
  @Column(columnDefinition = "longtext", nullable = false)
  public String snapshot;
}
