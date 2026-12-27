-- 审阅评论记录发表时的文档版本，用于区分新旧版本的意见。
-- MySQL 为 validate 模式，部署新代码前先备份并执行本文件。
alter table frame_review_comments add column version int;
