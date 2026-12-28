package com.videoworkflow.entity;

import jakarta.persistence.*;

/**
 * 后台分镜表分批任务（2026-12-28 选择性整合 §2.4，适配 Julian 五字段模型）：
 * 任务落库、关页面不丢；payload 存 job+shots+context 全文（上限 5M 字符，
 * 控制器校验），逐批由调度器推进 completed，全部完成 status=ready 等用户
 * 在助手抽屉逐格勾选确认后 collect 删除。单对话单任务：chat_id 唯一。
 * 按账号+工作空间隔离，他人不可见。
 */
@Entity
@Table(name = "frame_table_tasks",
    indexes = @Index(columnList = "account_id, workspace_id"))
public class TableTask extends Base {
  @Column(name = "account_id", nullable = false, length = 36)
  public String accountId;

  @Column(name = "workspace_id", nullable = false, length = 36)
  public String workspaceId;

  @Column(name = "chat_id", nullable = false, unique = true, length = 36)
  public String chatId;

  @Column(name = "project_id", length = 36)
  public String projectId;

  @Column(length = 240)
  public String title;

  /** running / paused / failed / ready。 */
  @Column(length = 16)
  public String status;

  @Column(length = 240)
  public String failure;

  public int completed;
  public int total;

  /** 乐观锁：暂停/取消/继续后，旧批次的回写因 revision 不符被丢弃。 */
  @Version
  public Long revision;

  @Column(nullable = false, columnDefinition = "longtext")
  public String payload;
}
