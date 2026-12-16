-- H2/MySQL additive migration. Apply only after offline paired backup and copy validation.
ALTER TABLE project_members ADD COLUMN project_role varchar(30) NOT NULL DEFAULT 'COLLABORATOR';
ALTER TABLE project_members ADD COLUMN duties varchar(120) NOT NULL DEFAULT '';
