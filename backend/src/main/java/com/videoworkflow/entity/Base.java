package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;
import java.util.UUID;

@MappedSuperclass
public abstract class Base {
  @Id
  @Column(length = 36)
  public String id = UUID.randomUUID().toString();
  @Column(nullable = false, updatable = false)
  public LocalDateTime createdAt = LocalDateTime.now();
}
