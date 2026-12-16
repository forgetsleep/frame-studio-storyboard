package com.videoworkflow.dto;

import com.videoworkflow.enums.*;
import jakarta.validation.constraints.*;
import java.time.LocalDateTime;
import java.util.Set;

public final class PipelineDtos {
  private PipelineDtos() {}

  public record ScriptInput(
      @NotBlank @Size(max = 120) String title,
      @NotBlank @Size(max = 20000) String content,
      @NotNull @Size(max = 500) String changeNote,
      @NotNull @Min(0) Integer baseVersion
  ) {
  }

  public record MemberInput(
      @NotBlank String userId,
      ProjectRole projectRole,
      Set<@NotNull Duty> duties
  ) {
  }

  public record VersionInput(
      @NotBlank String assetId,
      @NotBlank @Size(max = 120) String title,
      @NotNull @Size(max = 500) String changeNote,
      @Size(max = 36) String expectedScriptId,
      @Size(max = 36) String expectedLatestVersionId
  ) {
    public VersionInput(String assetId, String title, String changeNote) {
      this(assetId, title, changeNote, null, null);
    }
  }

  public record ReviewInput(
      @NotNull ReviewStatus decision,
      @NotBlank @Size(max = 3000) String comment,
      @Min(0) @Max(86400) Integer timecodeSeconds
  ) {
  }

  public record PlanInput(
      @NotBlank String versionId,
      @NotBlank @Size(max = 40) String platform,
      @NotNull LocalDateTime plannedAt
  ) {
  }

  public record RescheduleInput(
      @NotBlank @Size(max = 40) String platform, @NotNull LocalDateTime plannedAt) {
  }

  public record PublishInput(
      @NotBlank @Size(max = 1000) String url,
      @Size(max = 40) String expectedPlatform,
      LocalDateTime expectedPlannedAt
  ) {
    public PublishInput(String url) {
      this(url, null, null);
    }
  }
}
