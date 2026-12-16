create table frame_notifications (
  id varchar(36) primary key,
  created_at timestamp(6) not null,
  membership_id varchar(36) not null,
  document_key varchar(36) not null,
  comment_id varchar(36) not null,
  reason varchar(32) not null,
  seen boolean default false not null
);
create index frame_notice_inbox on frame_notifications(membership_id,created_at);
