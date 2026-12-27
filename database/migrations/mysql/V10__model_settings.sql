CREATE TABLE IF NOT EXISTS studio_model_settings (
 account_id varchar(36) PRIMARY KEY,
 revision bigint,
 selected varchar(255),
 profiles longtext NOT NULL
);
