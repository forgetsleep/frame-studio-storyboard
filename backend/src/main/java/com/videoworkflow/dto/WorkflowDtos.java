package com.videoworkflow.dto;

import com.videoworkflow.enums.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;

public final class WorkflowDtos {
  private WorkflowDtos() {}

  public record TopicInput(
      @NotBlank @Size(max = 120) String title,
      @NotNull @Size(max = 2000) String description,
      @NotNull @Size(max = 80) String audience,
      @NotBlank @Size(max = 40) String platform,
      boolean example,
      @Pattern(regexp = "PERSONAL|TEAM") String projectType,
      LocalDate dueDate
  ) {
    public TopicInput(String title, String description, String audience, String platform, boolean example) {
      this(title, description, audience, platform, example, null, null);
    }
    public TopicInput(String title, String description, String audience, String platform) {
      this(title, description, audience, platform, false, null, null);
    }
  }

  public record TaskInput(
      @NotBlank @Size(max = 120) String title,
      @NotBlank String assigneeId,
      @NotNull LocalDate dueDate,
      TaskCategory category
  ) {
    public TaskInput(String title, String assigneeId, LocalDate dueDate) {
      this(title, assigneeId, dueDate, TaskCategory.OTHER);
    }
    public TaskInput {
      if (category == null) category = TaskCategory.OTHER;
    }
  }

  public record TaskBatchInput(
      @NotNull @Size(min = 1, max = 20) List<@NotNull @Valid TaskInput> tasks) {
  }

  public record StatusInput(@NotNull TaskStatus status) {
  }

  public record Promotion(@Pattern(regexp = "PERSONAL|TEAM") String projectType, LocalDate dueDate) {}

  public record Deadline(LocalDate expectedDueDate, LocalDate dueDate) {}
}
