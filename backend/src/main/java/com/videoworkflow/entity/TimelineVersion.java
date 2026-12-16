package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "TimelineVersion")
@Table(
    name = "timeline_versions", uniqueConstraints = @UniqueConstraint(columnNames = {
      "projectId", "versionNumber"
    }
))
public class TimelineVersion extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(length = 36)
  public String parentVersionId;
  @Column(nullable = false)
  public int versionNumber;
  @Column(nullable = false, length = 120)
  public String title;
  @Column(nullable = false)
  public int fpsNumerator;
  @Column(nullable = false)
  public int fpsDenominator;
  @Column(nullable = false)
  public long totalFrames;
  @Column(nullable = false)
  public int clipCount;
  @Column(nullable = false, length = 36)
  public String authorId;
  @Column(nullable = false, length = 60)
  public String author;
  @JsonIgnore
  @Lob
  @Column(nullable = false)
  public String document;
}
