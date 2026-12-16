package com.videoworkflow.dto;

import jakarta.validation.constraints.*;

public final class CollaborationDtos {
  private CollaborationDtos() {}

  public record CommentInput(@NotBlank @Size(max = 2000) String content) {
  }

  public record RemoveMemberInput(@Size(max = 36) String reassignTo) {
  }
}
