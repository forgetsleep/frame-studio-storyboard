-- ONLY on a rehearsal copy before new business writes. Normal rollback restores paired backup.
ALTER TABLE production_tasks DROP COLUMN category;
ALTER TABLE content_projects DROP COLUMN restored_by;
ALTER TABLE content_projects DROP COLUMN restored_at;
ALTER TABLE content_projects DROP COLUMN archived_by;
ALTER TABLE content_projects DROP COLUMN archived_at;
ALTER TABLE content_projects DROP COLUMN example;
ALTER TABLE topics DROP COLUMN example;
