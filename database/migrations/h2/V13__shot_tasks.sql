-- 镜头×工种分工任务（Kitsu 矩阵）。H2 本地库由 Hibernate ddl-auto=update 自动建表，
-- 本文件供手工建库/校验使用。增量新表，不改现有数据。
create table if not exists frame_shot_tasks (
  id varchar(36) primary key, created_at timestamp(6) not null,
  workspace_id varchar(36) not null,
  doc_id varchar(64) not null, shot_id varchar(64) not null,
  task_type varchar(16) not null,
  assignees varchar(512) not null, status varchar(16) not null,
  due varchar(10) not null, comments longtext not null,
  unique(workspace_id, doc_id, shot_id, task_type),
  foreign key(workspace_id) references frame_workspaces(id)
);
create index frame_shot_task_doc on frame_shot_tasks(workspace_id, doc_id);
