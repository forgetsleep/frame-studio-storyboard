package com.videoworkflow.entity;

import jakarta.persistence.*;

/**
 * 镜头×工种分工任务（2026-12-27 Julian 验收 Kitsu 矩阵）。
 * 一格一行：文档 + 镜头（脚本行为空串）+ 工种。负责人多选存逗号分隔账号 id，
 * 评论存 JSON 数组文本。只属于团队空间，不进整空间保存、不递增 revision。
 */
@Entity
@Table(name = "frame_shot_tasks",
    uniqueConstraints = @UniqueConstraint(
        columnNames = {"workspace_id", "doc_id", "shot_id", "task_type"}),
    indexes = @Index(columnList = "workspace_id, doc_id"))
public class FrameShotTask extends Base {
  @ManyToOne(optional = false)
  public FrameWorkspace workspace;
  @Column(name = "doc_id", length = 64, nullable = false)
  public String docId;
  /** 镜头 clientId；脚本行为空串。 */
  @Column(name = "shot_id", length = 64, nullable = false)
  public String shotId = "";
  /** script / board / voice / preview。 */
  @Column(name = "task_type", length = 16, nullable = false)
  public String taskType;
  /** 逗号分隔的账号 id，可空（待分派）。 */
  @Column(length = 512, nullable = false)
  public String assignees = "";
  /** unassigned / todo / doing / review / retake / done（工作流六状态）。 */
  @Column(length = 16, nullable = false)
  public String status = "unassigned";
  /** yyyy-MM-dd，可空。 */
  @Column(length = 10, nullable = false)
  public String due = "";
  /** JSON 数组 [{author,text,at}]。 */
  @Column(columnDefinition = "longtext", nullable = false)
  public String comments = "[]";
  /** 提交历史 JSON [{kind,by,at,version,text}]，提交锚里程碑版本不自动建版。 */
  @Column(columnDefinition = "longtext", nullable = false)
  public String history = "[]";
}
