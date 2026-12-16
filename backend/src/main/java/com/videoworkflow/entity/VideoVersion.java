package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "VideoVersion")
@Table(
    name = "video_versions", uniqueConstraints = @UniqueConstraint(columnNames = {
      "projectId", "versionNumber"
    }
))
public class VideoVersion extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false)
  public int versionNumber;
  @Column(nullable = false, length = 36)
  public String assetId;
  @Column(nullable = false, length = 36)
  public String scriptId;
  @Column(nullable = false, length = 120)
  public String title;
  @Column(nullable = false, length = 500)
  public String changeNote;
  @Column(nullable = false, length = 60)
  public String author;
  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 30)
  public ReviewStatus status = ReviewStatus.DRAFT;
}
