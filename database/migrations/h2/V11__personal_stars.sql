-- 个人星标：按账号隔离。H2 本地库由 Hibernate ddl-auto=update 自动建表，
-- 本文件供手工建库/校验使用；个人空间旧共享星标也可由后端首次读取时迁移。
create table if not exists frame_stars (
  id varchar(36) primary key, created_at timestamp(6) not null,
  workspace_id varchar(36) not null, account_id varchar(36) not null,
  project_id varchar(64) not null,
  unique(workspace_id, account_id, project_id),
  foreign key(workspace_id) references frame_workspaces(id),
  foreign key(account_id) references accounts(id)
);
create index frame_star_account on frame_stars(account_id, workspace_id);
-- 个人空间旧共享星标视为空间主人的个人星标；团队空间不自动分配。
insert into frame_stars(id, created_at, workspace_id, account_id, project_id)
select random_uuid(), current_timestamp, w.id, w.owner_id, p.client_id
from frame_projects p join frame_workspaces w on w.id = p.workspace_id
where w.team_owner_id is null and w.owner_id is not null and p.favorite = true
  and not exists (select 1 from frame_stars s where s.workspace_id = w.id
    and s.account_id = w.owner_id and s.project_id = p.client_id);
update frame_projects set favorite = false
where favorite = true and workspace_id in
  (select id from frame_workspaces where team_owner_id is null);
