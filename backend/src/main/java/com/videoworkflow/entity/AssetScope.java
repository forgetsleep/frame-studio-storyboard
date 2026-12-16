package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity @Table(name = "asset_scopes")
public class AssetScope {
  @Id @Column(length = 36) public String assetId;
  @Column(nullable = false) public boolean shared;
}
