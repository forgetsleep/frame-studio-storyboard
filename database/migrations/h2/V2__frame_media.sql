create table frame_assets (
 id varchar(36) primary key, created_at datetime(6) not null,
 workspace_id varchar(36) not null, original_name varchar(255),
 mime varchar(255), bytes bigint not null, checksum varchar(255),
 thumbnail varchar(255), metadata longtext,
 foreign key(workspace_id) references frame_workspaces(id)
);
create index ix_frame_assets_space on frame_assets(workspace_id);
create table frame_versions (
 id varchar(36) primary key, created_at datetime(6) not null,
 workspace_id varchar(36) not null, doc_id varchar(64) not null,
 version_no integer not null, snapshot longtext not null,
 foreign key(workspace_id) references frame_workspaces(id),
 unique(workspace_id,doc_id,version_no)
);
