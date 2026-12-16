package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "ScriptVersion")
@Table(
    name = "script_versions", uniqueConstraints = @UniqueConstraint(columnNames = {
      "projectId", "versionNumber"
    }
))
public class ScriptVersion extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false)
  public int versionNumber;
  @Column(nullable = false, length = 120)
  public String title;
  @Lob
  @Column(nullable = false)
  public String content;
  @Column(nullable = false, length = 500)
  public String changeNote;
  @Column(nullable = false, length = 60)
  public String author;
}
