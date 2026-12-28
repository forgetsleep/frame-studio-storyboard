-- 团队分工工作流：任务提交历史 + 任务通知字段。增量加列，不改现有数据。
-- H2 本地库由 Hibernate ddl-auto=update 自动加列，本文件供手工建库/校验。
alter table frame_shot_tasks add column if not exists history longtext not null default '[]';
alter table frame_notifications add column if not exists kind varchar(16) not null default '';
alter table frame_notifications add column if not exists actor varchar(64) not null default '';
alter table frame_notifications add column if not exists title varchar(255) not null default '';
alter table frame_notifications add column if not exists preview varchar(512) not null default '';
alter table frame_notifications add column if not exists shot_id varchar(64) not null default '';
alter table frame_notifications add column if not exists task_type varchar(16) not null default '';
