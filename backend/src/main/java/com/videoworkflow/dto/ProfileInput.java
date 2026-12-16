package com.videoworkflow.dto;

import jakarta.validation.constraints.*;

public record ProfileInput(@NotBlank @Size(max = 60) String displayName,
    @Email @Size(max=254) String email,
    @Size(max=180000) @Pattern(regexp="data:image/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+|") String avatar) {}
