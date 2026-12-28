-- 团队分工工作流：任务提交历史 + 任务通知字段。增量加列，不改现有数据。
-- MySQL validate 模式部署前先备份再执行。
alter table frame_shot_tasks add column history longtext not null default '[]';
alter table frame_notifications add column kind varchar(16) not null default '';
alter table frame_notifications add column actor varchar(64) not null default '';
alter table frame_notifications add column title varchar(255) not null default '';
alter table frame_notifications add column preview varchar(512) not null default '';
alter table frame_notifications add column shot_id varchar(64) not null default '';
alter table frame_notifications add column task_type varchar(16) not null default '';
