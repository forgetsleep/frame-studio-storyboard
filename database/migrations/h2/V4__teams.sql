alter table frame_workspaces alter column owner_id drop not null;
alter table frame_workspaces add column team_owner_id varchar(36);
alter table frame_workspaces add foreign key (team_owner_id) references accounts(id);
alter table frame_workspaces add column name varchar(255);
alter table frame_workspaces add column description varchar(255);
alter table frame_workspaces add column avatar longtext;
alter table accounts add column email varchar(255) unique;
alter table frame_projects add column creator_id varchar(36);
alter table frame_projects add column leader_id varchar(36);
update frame_projects set creator_id=(select owner_id from frame_workspaces w where w.id=frame_projects.workspace_id);
update frame_projects set leader_id=creator_id;
create table frame_members (
 id varchar(36) primary key, created_at timestamp(6) not null,
 workspace_id varchar(36) not null, account_id varchar(36) not null,
 permission varchar(255), job varchar(255),
 unique(workspace_id,account_id),
 foreign key(workspace_id) references frame_workspaces(id),
 foreign key(account_id) references accounts(id)
);
create table frame_invitations (
 id varchar(36) primary key, created_at timestamp(6) not null,
 workspace_id varchar(36) not null, email varchar(255),
 permission varchar(255), job varchar(255), status varchar(255),
 digest varchar(255), expires_at timestamp(6),
 foreign key(workspace_id) references frame_workspaces(id)
);
create index invitation_inbox on frame_invitations(email,status);
alter table accounts add column avatar longtext;
create table frame_project_members(
 project_id varchar(36) not null, account_id varchar(36) not null,
 primary key(project_id, account_id),
 foreign key(project_id) references frame_projects(id)
);
insert into frame_project_members(project_id,account_id) select id, creator_id from frame_projects;
insert into frame_workspaces(id, created_at, preferences, revision, owner_id)
select random_uuid(), current_timestamp, '{}', 0, a.id from accounts a
where not exists (select 1 from frame_workspaces w where w.owner_id=a.id);
