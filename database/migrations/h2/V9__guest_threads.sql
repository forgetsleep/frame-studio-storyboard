alter table frame_guest_responses add column shot_key varchar(64);
alter table frame_guest_responses add column parent_key varchar(36);
alter table frame_guest_responses add column resolved boolean default false not null;
