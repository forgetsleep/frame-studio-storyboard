-- ISOLATED REHEARSAL ONLY. Never apply after new business writes.
DROP TABLE retrospectives;
DROP INDEX uq_topic_retrospective;
ALTER TABLE topics DROP COLUMN source_project_id;
ALTER TABLE topics DROP COLUMN source_publication_id;
ALTER TABLE topics DROP COLUMN source_retrospective_id;
