-- 我的选项：用户级持久化（按账号隔离，跨镜头跨项目复用）。
-- H2 本地库由 Hibernate ddl-auto=update 随启动自动建表，本文件供手工建库/校验使用。
create table if not exists frame_field_options (
  id varchar(36) primary key, created_at timestamp(6) not null,
  account_id varchar(36) not null, field_key varchar(120) not null,
  option_value varchar(120) not null, description varchar(500),
  unique(account_id, field_key, option_value),
  foreign key(account_id) references accounts(id)
);
create index frame_field_option_account on frame_field_options(account_id, field_key);
