package com.videoworkflow.dto;

import jakarta.validation.constraints.*;

public final class TimelineDtos {
  private TimelineDtos() {}

  public record Input(
      @NotBlank @Size(max = 262144) String document, @Size(max = 36) String baseVersionId) {
  }
}
