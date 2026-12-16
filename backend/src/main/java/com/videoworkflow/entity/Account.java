package com.videoworkflow.entity;

import com.videoworkflow.enums.*;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import java.time.*;

@Entity(name = "Account")
@Table(name = "accounts")
public class Account extends Base {
  @Column(nullable = false, unique = true, length = 40)
  public String username;
  @JsonIgnore @Column(unique = true)
  public String email;
  @JsonIgnore @Column(columnDefinition="longtext")
  public String avatar;
  @Column(nullable = false, length = 60)
  public String displayName;
  @JsonIgnore
  @Column(nullable = false, length = 100)
  public String passwordHash;
  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  public Role role = Role.MEMBER;
}
