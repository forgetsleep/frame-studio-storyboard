package com.videoworkflow.entity;

import jakarta.persistence.*;

@Entity
@Table(name="frame_versions",
    uniqueConstraints=@UniqueConstraint(columnNames={"workspace_id","doc_id","version_no"}))
public class FrameVersion extends Base {
  @ManyToOne(optional=false)
  @JoinColumn(name="workspace_id")
  public FrameWorkspace workspace;
  @Column(nullable=false,length=64)
  public String docId;
  public int versionNo;
  @Column(nullable=false,columnDefinition="longtext",updatable=false)
  public String snapshot;
}
