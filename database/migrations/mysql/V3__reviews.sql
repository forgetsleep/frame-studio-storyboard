create table frame_review_comments (
 id varchar(36) primary key, created_at datetime(6) not null,
 board_key varchar(255) not null,
 shot_id varchar(255),
 author_id varchar(255),
 name varchar(255),
 job varchar(255),
 message longtext,
 parent varchar(255),
 attachment longtext,
 team boolean not null,
 done boolean not null,
 cue double precision,
 sent bigint,
 legacy_id varchar(255),
 legacy_parent varchar(255),
 plain boolean not null
);
create index ix_frame_review_comments on frame_review_comments(board_key);
create table frame_review_events (
 id varchar(36) primary key, created_at datetime(6) not null,
 board_key varchar(255) not null,
 shot_id varchar(255),
 comment_id varchar(255),
 name varchar(255),
 job varchar(255),
 action_name varchar(255),
 team boolean not null,
 sent bigint
);
create index ix_frame_review_events on frame_review_events(board_key);
create table frame_review_grants (
 id varchar(36) primary key, created_at datetime(6) not null,
 board_key varchar(255) not null,
 account_id varchar(255),
 username varchar(255),
 job varchar(255)
);
create index ix_frame_review_grants on frame_review_grants(board_key);
