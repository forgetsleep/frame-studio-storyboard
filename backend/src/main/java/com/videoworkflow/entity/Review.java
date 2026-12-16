package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Review")
@Table(name = "reviews")
public class Review extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String versionId;
  @Column(nullable = false, length = 60)
  public String reviewer;
  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 30)
  public ReviewStatus decision;
  @Column(nullable = false, length = 3000)
  public String comment;
  public Integer timecodeSeconds;
}
