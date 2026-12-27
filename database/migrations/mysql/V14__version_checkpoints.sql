-- 团队版自动检查点（Figma 式版本历史）。MySQL 为 validate 模式，部署新代码前先备份并执行本文件。
-- 增量新表，不改现有数据。
create table if not exists frame_version_checkpoints (
  id varchar(36) primary key, created_at timestamp(6) not null,
  workspace_id varchar(36) not null,
  doc_id varchar(64) not null,
  summary varchar(500) not null,
  author_id varchar(36) not null, author_name varchar(60) not null,
  at_ms bigint not null, snapshot longtext not null,
  foreign key(workspace_id) references frame_workspaces(id)
);
create index frame_version_checkpoint_doc on frame_version_checkpoints(workspace_id, doc_id);
