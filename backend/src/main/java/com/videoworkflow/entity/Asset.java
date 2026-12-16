package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Asset")
@Table(name = "assets")
public class Asset extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 200)
  public String originalName;
  @Column(nullable = false, length = 80)
  public String mediaType;
  @Column(nullable = false)
  public long byteSize;
  @Column(nullable = false, length = 36)
  public String uploaderId;
  @Column(nullable = false, length = 60)
  public String uploader;
}
