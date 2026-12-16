package com.videoworkflow.dto;

import com.videoworkflow.dto.CreationDtos.Brief;
import com.videoworkflow.entity.Project;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;

public final class StudioDtos {
  private StudioDtos() {}

  public record Start(@NotNull @Valid Brief brief,
      @NotBlank @Pattern(regexp = "PERSONAL|TEAM") String projectType,
      LocalDate dueDate, String ownerId) {}

  public record Summary(Project project, boolean manage, boolean edit, LocalDateTime updated,
      boolean hasBrief, boolean hasPlan, boolean hasTasks, boolean hasVideo) {}
}
