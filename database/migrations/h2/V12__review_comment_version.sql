-- 审阅评论记录发表时的文档版本，用于区分新旧版本的意见。
-- H2 本地库由 Hibernate ddl-auto=update 自动加列，本文件供手工建库/校验使用。
alter table frame_review_comments add column if not exists version int;
