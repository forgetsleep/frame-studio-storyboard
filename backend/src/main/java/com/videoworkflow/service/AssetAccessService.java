package com.videoworkflow.service;

import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import com.videoworkflow.repository.ProjectRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AssetAccessService {
  private final com.videoworkflow.service.PipelineService pipeline;
  private final AssetRepository assets;
  private final AssetScopeRepository scopes;
  private final AccessService access;
  private final ProjectRepository projects;
  public AssetAccessService(com.videoworkflow.service.PipelineService pipeline,
      AssetRepository assets,
      AssetScopeRepository scopes,
      AccessService access,
      ProjectRepository projects) {
    this.pipeline = pipeline;
    this.assets = assets;
    this.scopes = scopes;
    this.access = access;
    this.projects = projects;
  }
  public boolean visible(Asset asset) {
    access.auth.current();
    return scopes.findById(asset.id).map(s->s.shared).orElse(false) || projects.findById(asset.projectId).map(access::visible).orElse(false);
  }
  public Asset read(String id) {
    var a = assets.findById(id).orElseThrow(WorkflowService::missing);
    if (!visible(a))
      throw WorkflowService.missing();
    return a;
  }
  public boolean shared(String id) {
    read(id);
    return scopes.findById(id).map(s->s.shared).orElse(false);
  }
  @Transactional public AssetScope scope(String id, boolean shared) {
    var a = assets.findById(id).orElseThrow(WorkflowService::missing);
    var p = access.lock(a.projectId);
    access.requireManager(p);
    pipeline.requireProductionOpen(p);
    var s = scopes.findById(id).orElseGet(AssetScope::new);
    s.assetId = id;
    s.shared = shared;
    return scopes.save(s);
  }
}
