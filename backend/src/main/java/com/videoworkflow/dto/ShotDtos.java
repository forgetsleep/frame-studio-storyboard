package com.videoworkflow.dto;

public final class ShotDtos {
  private ShotDtos() {}

  public record ShotMedia(String assetId, String expectedReferenceId) {}
}
