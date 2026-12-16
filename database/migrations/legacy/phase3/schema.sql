-- H2 2.x; additive only. Stop writes and take a paired backup before executing.
ALTER TABLE topics ADD COLUMN source_project_id VARCHAR(36);
ALTER TABLE topics ADD COLUMN source_publication_id VARCHAR(36);
ALTER TABLE topics ADD COLUMN source_retrospective_id VARCHAR(36);
CREATE UNIQUE INDEX uq_topic_retrospective ON topics(source_retrospective_id);
CREATE TABLE retrospectives (
 id VARCHAR(36) PRIMARY KEY, created_at TIMESTAMP(6) NOT NULL,
 project_id VARCHAR(36) NOT NULL, publication_id VARCHAR(36) NOT NULL,
 platform VARCHAR(40) NOT NULL, observed_at TIMESTAMP(6) NOT NULL,
 basis VARCHAR(20) NOT NULL, period_start TIMESTAMP(6),
 source VARCHAR(20) NOT NULL, source_note VARCHAR(1000),
 views BIGINT, likes BIGINT, comments BIGINT, favorites BIGINT, shares BIGINT, followers BIGINT,
 conclusion VARCHAR(2000), wins VARCHAR(2000), problems VARCHAR(2000), next_action VARCHAR(2000),
 correction_note VARCHAR(1000), author_id VARCHAR(36) NOT NULL, author VARCHAR(60) NOT NULL,
 deleted_at TIMESTAMP(6), topic_id VARCHAR(36),
 CHECK (basis IN ('CUMULATIVE','PERIOD')), CHECK (source IN ('MANUAL','SIMULATED')),
 CHECK (views BETWEEN 0 AND 1000000000000), CHECK (likes BETWEEN 0 AND 1000000000000),
 CHECK (comments BETWEEN 0 AND 1000000000000), CHECK (favorites BETWEEN 0 AND 1000000000000),
 CHECK (shares BETWEEN 0 AND 1000000000000), CHECK (followers BETWEEN 0 AND 1000000000000)
);
CREATE INDEX idx_retro_project_time ON retrospectives(project_id, observed_at);
