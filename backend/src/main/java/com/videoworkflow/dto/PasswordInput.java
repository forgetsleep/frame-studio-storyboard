package com.videoworkflow.dto;

import jakarta.validation.constraints.*;

public record PasswordInput(
    @NotBlank @Size(max = 72) String currentPassword,
    @NotBlank @Size(min = 10, max = 72) String password) {}
