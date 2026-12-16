package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Topic")
@Table(name = "topics")
public class Topic extends Base {
  @Column(length = 36) public String sourceProjectId;
  @Column(length = 36) public String sourcePublicationId;
  @Column(length = 36, unique = true) public String sourceRetrospectiveId;
  @Column(nullable = false, columnDefinition = "boolean default false")
  public boolean example = false;
  @Column(nullable = false, length = 120)
  public String title;
  @Column(nullable = false, length = 2000)
  public String description;
  @Column(nullable = false, length = 80)
  public String audience;
  @Column(nullable = false, length = 40)
  public String platform;
  @Column(nullable = false, length = 60)
  public String owner;
  @Column(length = 36)
  public String creatorId;
}
