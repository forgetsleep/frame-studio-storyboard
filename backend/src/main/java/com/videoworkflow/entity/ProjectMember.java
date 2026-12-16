package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "ProjectMember")
@Table(
    name = "project_members", uniqueConstraints = @UniqueConstraint(columnNames = {
      "projectId", "userId"
    }
))
public class ProjectMember extends Base {
  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 30)
  public ProjectRole projectRole = ProjectRole.COLLABORATOR;
  @Column(nullable = false, length = 120)
  public String duties = "";
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String userId;
}
