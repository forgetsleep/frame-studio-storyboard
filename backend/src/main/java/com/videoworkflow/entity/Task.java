package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Task")
@Table(name = "production_tasks")
public class Task extends Base {
  @Enumerated(EnumType.STRING)
  @Column(nullable = false, columnDefinition = "varchar(30) default 'OTHER'")
  public TaskCategory category = TaskCategory.OTHER;
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 120)
  public String title;
  @Column(nullable = false, length = 60)
  public String assignee;
  @Column(length = 36)
  public String assigneeId;
  @Column(nullable = false)
  public LocalDate dueDate;
  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 30)
  public TaskStatus status = TaskStatus.TODO;
}
