package com.videoworkflow.entity;

import jakarta.persistence.*;

/**
 * 我的选项：用户级持久化（按账号隔离，不绑工作空间/项目），
 * 景别/运镜自写表达与自定义单选字段的选项跨镜头、跨项目复用。
 * fieldKey 为 size / camera / custom:&lt;字段名&gt;；删除选项不改已填镜头的值。
 */
@Entity
@Table(name = "frame_field_options",
    uniqueConstraints = @UniqueConstraint(columnNames = {"account_id", "field_key", "option_value"}),
    indexes = @Index(columnList = "account_id, field_key"))
public class FrameFieldOption extends Base {
  @Column(length = 36, nullable = false)
  public String accountId;
  @Column(name = "field_key", length = 120, nullable = false)
  public String fieldKey;
  @Column(name = "option_value", length = 120, nullable = false)
  public String value;
  @Column(length = 500)
  public String description = "";
}
