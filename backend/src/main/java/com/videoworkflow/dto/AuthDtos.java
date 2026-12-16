package com.videoworkflow.dto;

import jakarta.validation.constraints.*;

public final class AuthDtos {
  private AuthDtos() {}

  public record RegisterInput(
      @NotBlank @Pattern(regexp = "[a-zA-Z0-9_]{3,40}") String username,
      @NotBlank @Size(max = 60) String displayName,
      @NotBlank @Size(min = 10, max = 72) String password,
      @Email @Size(max = 254) String email
  ) {
  }

  public record LoginInput(
      @NotBlank @Size(max = 40) String username, @NotBlank @Size(max = 72) String password) {
  }
}
