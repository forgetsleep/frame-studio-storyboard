package com.videoworkflow.dto;

import jakarta.validation.constraints.*;
import java.time.LocalDateTime;

public final class WorkspaceDtos {
  public record Profile(@NotBlank @Size(max=60) String name,
      @Size(max=240) String description,
      @Size(max=180000) @Pattern(regexp="data:image/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+|") String avatar) {}
  public record Person(String id, String displayName, String email, String role, String job,
      LocalDateTime joined, String avatar) {}
  public record Space(String id, String name, String type, String role, String avatar,
      String description, String ownerId, long revision) {}
  public record Assignment(@Pattern(regexp="ADMIN|MEMBER") @NotNull String role,
      @NotNull @Pattern(regexp="项目经理|制片人|导演|编剧|分镜师|摄影师|剪辑师|设计师|配音师|运营人员|其他") String job) {}
  public record Invite(@NotBlank @Email @Size(max=254) String email,
      @jakarta.validation.Valid @NotNull Assignment assignment) {}
  public record Ticket(String id, String workspaceId, String name, String email, String role,
      String job, LocalDateTime expiresAt, String token, String inviter, String avatar, LocalDateTime createdAt) {}
  public record Preview(String name, String avatar, String inviter, String email, String role,
      String job, LocalDateTime createdAt, LocalDateTime expiresAt, String status,
      String identity, String workspaceId, String accountEmail, String accountAvatar) {}
  public record Proof(@Size(max=64) String token, @Email @Size(max=254) String email) {}
}
