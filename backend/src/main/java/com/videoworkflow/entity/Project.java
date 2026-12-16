package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Project")
@Table(name = "content_projects", uniqueConstraints = @UniqueConstraint(columnNames = "topicId"))
public class Project extends Base {
  // Null means legacy identity is not yet confirmed; never infer from member count.
  @Column(length = 16)
  public String projectType;
  public LocalDate dueDate;
  public LocalDateTime archivedAt;
  @Column(length = 36) public String archivedBy;
  public LocalDateTime restoredAt;
  @Column(length = 36) public String restoredBy;
  @Column(nullable = false, columnDefinition = "boolean default false")
  public boolean example = false;
  @Column(nullable = false, length = 36)
  public String topicId;
  @Column(nullable = false, length = 120)
  public String title;
  @Column(nullable = false, length = 60)
  public String owner;
  @Column(length = 36)
  public String ownerId;
  @Column(nullable = false, length = 40)
  public String platform;
  @Column(length = 36)
  public String confirmedScriptId;
  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 30)
  public ProjectStage stage = ProjectStage.PLANNING;
}
