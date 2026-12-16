package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "TimelineClip")
@Table(
    name = "timeline_clips", uniqueConstraints = @UniqueConstraint(columnNames = {
      "versionId", "stableClipId"
    }
))
public class TimelineClip extends Base {
  @Column(nullable = false, length = 36)
  public String versionId;
  @Column(nullable = false, length = 64)
  public String stableClipId;
  @Column(nullable = false, length = 64)
  public String sceneId;
  @Column(nullable = false, length = 64)
  public String shotId;
  @Column(nullable = false, length = 120)
  public String title;
  @Column(nullable = false, length = 40)
  public String track;
  @Column(nullable = false)
  public long startFrame;
  @Column(nullable = false)
  public long durationFrames;
  @Column(nullable = false)
  public long sourceInFrame;
  @Column(nullable = false, length = 36)
  public String assetId;
}
