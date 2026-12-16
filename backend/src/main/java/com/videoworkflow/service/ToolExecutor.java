package com.videoworkflow.service;

import com.videoworkflow.dto.CreationDtos.Plan;

public interface ToolExecutor {
  String id();
  String filename();
  byte[] execute(Plan plan);
}
