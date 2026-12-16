package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Activity")
@Table(name = "activities")
public class Activity extends Base {
  @Column(nullable = false, length = 36)
  public String projectId;
  @Column(nullable = false, length = 60)
  public String actor;
  @Column(nullable = false, length = 60)
  public String action;
  @Column(nullable = false, length = 500)
  public String detail;
}
