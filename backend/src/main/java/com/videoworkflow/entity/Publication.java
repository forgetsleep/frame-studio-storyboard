package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Publication")
@Table(name = "publications")
public class Publication extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 36)
  public String versionId;
  @Column(nullable = false, length = 40)
  public String platform;
  @Column(nullable = false)
  public LocalDateTime plannedAt;
  public LocalDateTime publishedAt;
  @Column(length = 1000)
  public String publishedUrl;
  @Column(nullable = false, length = 20)
  public String status = "PLANNED";
}
