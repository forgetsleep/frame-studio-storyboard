package com.videoworkflow.dto;

import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.validation.constraints.*;
import java.util.List;

public record FrameState(
    @NotBlank String workspaceId,
    @NotNull @PositiveOrZero Long revision,
    @NotNull List<@NotNull ObjectNode> projects,
    @NotNull List<@NotNull ObjectNode> docs,
    @NotNull ObjectNode preferences) {}
