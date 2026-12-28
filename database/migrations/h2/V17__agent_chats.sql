-- V17 个人 Agent 对话记录（按账号 + 工作空间隔离）。H2 本地库由 Hibernate ddl-auto=update 自动建表，
-- 本文件供手工建库/校验使用。增量新表，不改现有数据。
-- 编号说明：原第二批 V15，与 Mac 并行第三批 V15 team_workflow/V16 field_options 冲突，
-- 三方合并时改号为 V17（表结构不变）。
create table if not exists agent_chats (
  id varchar(36) primary key, created_at timestamp(6) not null,
  account_id varchar(36) not null, workspace_id varchar(36) not null,
  title varchar(200) not null, content longtext not null,
  updated_at bigint not null,
  foreign key(workspace_id) references frame_workspaces(id),
  foreign key(account_id) references accounts(id)
);
create index agent_chat_account_workspace_updated
  on agent_chats(account_id, workspace_id, updated_at);
