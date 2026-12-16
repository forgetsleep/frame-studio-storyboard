-- Creation workflow: apply once to an OFFLINE verified backup copy first. Existing tables are unchanged.

create table creation_plans (
  id varchar(36) not null primary key,
  created_at datetime(6) not null,
  project_id varchar(36) not null,
  number integer not null,
  brief_revision integer not null,
  base_plan_id varchar(36),
  source varchar(20) not null,
  author_id varchar(36) not null,
  body longtext not null,
  stale boolean not null,
  script_id varchar(36),
  tasks_created boolean not null,
  approved_by varchar(36),
  approved_at datetime(6),
  unique(project_id,number)
);

create table creation_briefs (
  id varchar(36) not null primary key,
  created_at datetime(6) not null,
  project_id varchar(36) not null unique,
  revision integer not null,
  head_plan_id varchar(36),
  approved_plan_id varchar(36),
  body longtext not null
);

create table plan_task_sources (
  id varchar(36) not null primary key,
  created_at datetime(6) not null,
  project_id varchar(36) not null,
  plan_id varchar(36) not null,
  task_id varchar(36) not null unique,
  shot_id varchar(64)
);

create table plan_feedback (
  id varchar(36) not null primary key,
  created_at datetime(6) not null,
  project_id varchar(36) not null,
  plan_id varchar(36) not null,
  author_id varchar(36) not null,
  content varchar(2000) not null
);

create table plan_asset_references (
  id varchar(36) not null primary key,
  created_at datetime(6) not null,
  project_id varchar(36) not null,
  plan_id varchar(36) not null,
  shot_id varchar(64),
  asset_id varchar(36) not null,
  purpose varchar(500) not null
);

create table ai_jobs (
  id varchar(36) not null primary key,
  created_at datetime(6) not null,
  project_id varchar(36) not null,
  actor_id varchar(36) not null,
  request_key varchar(80) not null,
  status varchar(20) not null,
  provider varchar(40) not null,
  model varchar(120) not null,
  input_snapshot longtext not null,
  result_plan_id varchar(36),
  message varchar(500),
  unique(project_id,actor_id,request_key)
);

create table tool_outputs (
  id varchar(36) not null primary key,
  created_at datetime(6) not null,
  project_id varchar(36) not null,
  plan_id varchar(36) not null,
  tool_id varchar(40) not null,
  author_id varchar(36) not null,
  filename varchar(120) not null,
  content longblob
);

create table asset_scopes (asset_id varchar(36) not null primary key, shared boolean not null);

create index idx_creation_plans_lookup on creation_plans(project_id);

create index idx_plan_feedback_lookup on plan_feedback(plan_id);

create index idx_plan_asset_references_lookup on plan_asset_references(plan_id);

create index idx_plan_task_sources_lookup on plan_task_sources(project_id);

create index idx_ai_jobs_lookup on ai_jobs(project_id,status);
