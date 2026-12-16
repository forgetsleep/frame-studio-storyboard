package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "WorkspaceLock")
@Table(name = "workspace_lock")
public class WorkspaceLock {
  @Id public Long id = 1L;
}
