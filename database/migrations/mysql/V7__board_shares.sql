create table frame_board_shares (
  id varchar(36) primary key, created_at timestamp(6) not null,
  document_key varchar(36) not null, ticket varchar(64) not null unique,
  label varchar(255), password_hash varchar(255), pinned integer,
  expires bigint not null, revoked boolean not null, commenting boolean not null,
  approval boolean not null, downloads boolean not null
);
create index idx_board_share_doc on frame_board_shares(document_key);
create table frame_guest_responses (
  id varchar(36) primary key, created_at timestamp(6) not null,
  link_id varchar(36) not null, guest_name varchar(255), decision varchar(255),
  message varchar(2000), revision_no integer not null
);
create index idx_guest_share on frame_guest_responses(link_id);
