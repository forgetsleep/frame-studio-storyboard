-- H2 2.3 / MySQL 8. Run once, offline, after a paired backup.
ALTER TABLE topics ADD COLUMN example BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE content_projects ADD COLUMN example BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE content_projects ADD COLUMN archived_at TIMESTAMP NULL;
ALTER TABLE content_projects ADD COLUMN archived_by VARCHAR(36) NULL;
ALTER TABLE content_projects ADD COLUMN restored_at TIMESTAMP NULL;
ALTER TABLE content_projects ADD COLUMN restored_by VARCHAR(36) NULL;
ALTER TABLE production_tasks ADD COLUMN category VARCHAR(30) NOT NULL DEFAULT 'OTHER';
