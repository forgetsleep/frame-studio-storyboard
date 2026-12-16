package com.videoworkflow.dto;

import jakarta.validation.constraints.*;
import java.util.UUID;

public record NoteInput(
    @NotNull UUID requestId,
    @NotNull Action action,
    @NotBlank @Size(max = 36) String versionId,
    @Size(max = 36) String parentId,
    @NotNull @Size(max = 2000) String content,
    @Min(0) @Max(86400) Integer timecodeSeconds) {
  public enum Action { COMMENT, REPLY, MODIFIED, RESOLVED }
}
