CREATE TABLE review_notes (
 id varchar(36) PRIMARY KEY, created_at timestamp(6) NOT NULL,
 project_id varchar(36) NOT NULL, version_id varchar(36) NOT NULL,
 parent_id varchar(36), author_id varchar(36) NOT NULL, author varchar(60) NOT NULL,
 content varchar(2000) NOT NULL, timecode_seconds integer, note_status varchar(16),
 event_type varchar(16) NOT NULL, request_id varchar(36) NOT NULL,
 UNIQUE(project_id,author_id,request_id)
);
CREATE INDEX idx_review_threads ON review_notes(project_id, note_status);
