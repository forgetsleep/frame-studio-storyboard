-- V18 后台分镜表分批任务（2026-12-28 选择性整合 §2.4）。增量新表，不改现有数据。
-- 编号说明：基准副本迁移到 V14+V17，V15 team_workflow / V16 field_options 在 Mac
-- 正式树并行存在，本表顺延 V18，三方合并时勿改 V15/V16 登记。
-- H2 本地库由 Hibernate ddl-auto=update 自动建表，本文件供手工建库/校验；
-- MySQL 为 validate 模式，部署新代码前先备份并执行本文件。
create table if not exists frame_table_tasks (
  id varchar(36) primary key, created_at timestamp(6) not null,
  account_id varchar(36) not null, workspace_id varchar(36) not null,
  chat_id varchar(36) not null unique, project_id varchar(36),
  title varchar(240), status varchar(16), failure varchar(240),
  completed int not null, total int not null, revision bigint,
  payload longtext not null
);
create index frame_table_task_account_workspace
  on frame_table_tasks(account_id, workspace_id);
