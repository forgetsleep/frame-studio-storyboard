package com.videoworkflow.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.time.LocalDate;

public final class CreationDtos {
  private CreationDtos() {
  }
  public record Brief(
      @NotBlank @Size(max = 120) String theme,
      @NotBlank @Size(max = 40) String platform,
      @NotNull @Size(max = 80) String audience,
      @NotNull @Size(max = 1000) String objective,
      @Min(5) @Max(1800) int durationSeconds,
      @NotNull @Size(max = 300) String style,
      @Min(1) @Max(50) int teamSize,
      @NotNull @Size(max = 1000) String shootingConditions,
      @NotNull @Size(max = 200) String budget,
      @NotNull @Size(max = 2000) String requirements,
      @NotNull @Size(max = 20) List<@NotBlank @Size(max = 36) String> referenceAssetIds
  ) {
  }
  public record BriefInput(@Min(0) int expectedRevision, @NotNull @Valid Brief brief) {
  }
  public record BriefView(
      int revision,
      String headPlanId,
      String approvedPlanId,
      Brief brief
  ) {
  }
  public record Shot(
      @NotBlank @Pattern(regexp = "[a-zA-Z0-9_-]{1,64}") String id,
      @Min(1) int order,
      @NotBlank @Size(max = 2000) String visual,
      @NotBlank @Size(max = 100) String framing,
      @NotNull @Size(max = 2000) String spoken,
      @NotNull @Size(max = 1000) String subtitle,
      @Min(1) @Max(600) int durationSeconds
  ) {
  }
  public record Need(
      @NotBlank @Size(max = 500) String description,
      @NotBlank @Pattern(regexp = "TO_SHOOT|TO_SOURCE") String status
  ) {
  }
  public record Plan(
      @NotNull @Size(min = 1, max = 5) List<@NotBlank @Size(max = 120) String> titles,
      @NotBlank @Size(max = 2000) String positioning,
      @NotBlank @Size(max = 2000) String hook,
      @NotBlank @Size(max = 3000) String advice,
      @NotBlank @Size(max = 12000) String script,
      @NotNull @Size(min = 1, max = 40) List<@NotNull @Valid Shot> shots,
      @NotNull @Size(min = 1, max = 40) List<@NotNull @Valid Need> assetNeeds,
      @NotBlank @Size(max = 3000) String productionAdvice
  ) {
  }
  public record PlanInput(
      String expectedHeadId,
      @Min(1) int briefRevision,
      String basePlanId,
      @NotNull @Valid Plan plan
  ) {
  }
  public record FeedbackInput(@NotBlank @Size(max = 2000) String content) {
  }
  public record Generation(
      @NotBlank @Size(max = 80) String requestKey,
      @Min(1) int briefRevision,
      String expectedHeadId,
      String basePlanId,
      @NotNull @Size(max = 40) List<String> feedbackIds,
      @AssertTrue(message = "请先确认将发送的创作要求、基础方案和反馈") boolean consent,
      @Size(max = 32) String provider
  ) {
  }
  public record Snapshot(
      Brief brief,
      int briefRevision,
      String expectedHeadId,
      String basePlanId,
      Plan basePlan,
      List<String> feedback,
      String actorId
  ) {
  }
  public record ProviderInput(Brief brief, Plan basePlan, List<String> feedback) {}

  public record Approval(String expectedHeadId, String expectedScriptId, Integer expectedBriefRevision) {
    public Approval(String expectedHeadId, String expectedScriptId) {
      this(expectedHeadId, expectedScriptId, null);
    }
  }
  public record TaskCreation(@NotBlank String assigneeId, @NotNull LocalDate dueDate) {
  }
  public record TaskPreview(String shotId, String title) {
  }
  public record AssetInput(
      @NotBlank String assetId,
      String shotId,
      @NotBlank @Size(max = 500) String purpose
  ) {
  }
}
