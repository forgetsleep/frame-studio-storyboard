-- Run once, offline, after paired backup and verification on restored copy.
-- Legacy type intentionally remains NULL (待确认); no member-count inference.
alter table content_projects add column project_type varchar(16);
alter table content_projects add column due_date date;
