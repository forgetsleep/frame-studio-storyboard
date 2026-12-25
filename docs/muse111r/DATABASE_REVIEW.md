# DATABASE_REVIEW（11.1-R4）

## 事务与回滚
- `FrameService` 类级 @Transactional，整空间保存单事务：项目/文档/镜头 bind、
  删除、preferences、revision 递增同事务；任一校验失败（重复 ID、时长无效、
  权限、归档）整批回滚。DataSafety111RTest 验证重复 ID 400 后 revision 与
  内容不变。
- 空间行悲观锁串行化同空间写；revision 乐观校验在锁内，409 不产生部分写入。
- 版本提交/恢复（FrameVersionService）同走 saveVersion 单事务，快照与工作稿
  一致；恢复前自动保存由前端 flush 保证。

## 孤立与附件
- 11.1-R 修复：孤立镜头（所属文档不存在）此前让整空间 read 与 policy check
  NPE 500；现跳过下发/校验，行保留待人工清理，不自动删除（防误删）。
- 素材引用校验 `assets.validate` 在保存时执行；素材文件缺失时前端封面回退
  占位（9B 已做），导出缺素材报错而非生成坏文件（10B 验收）。
- 删除项目/文档时镜头、评论关联：删镜评论保留关联（10A 测试），星标失效
  读取时清理、成员移除时清理（9B）。

## 重启/备份/升级
- PersistenceIntegrationTest 覆盖重启后数据、备份副本迁移、附件完整（T20）。
- 备份恢复流程见 docs/BACKUP_RESTORE.md：冷备停服务复制 H2+uploads 并记
  SHA256；恢复先保留现库改名。
- H2 ddl-auto=update 自动补列；MySQL validate 模式须手工按序执行迁移。

## MySQL V12（未真实验证）
VM 无 MySQL/Docker，V12（review_comment.version 列）未在隔离 MySQL 验证，
不得标为通过。隔离演练步骤（Mac/Codex 执行）：
1. 起隔离 MySQL（独立库名 frame_test，勿连正式库），导入正式库结构副本或
   按 V2..V11 顺序建库。
2. 备份后执行 database/migrations/mysql/V12__review_comment_version.sql。
3. 以 application-mysql.yml（ddl-auto=validate）启动后端指向隔离库，
   确认无缺列/类型不匹配报错。
4. 跑 mvn test 中 ReviewVersion9ETest、FrameIntegrationTest（指向隔离库的
   等价配置）与浏览器 muse-9e2 评论版本戳场景。
5. 回滚演练：恢复备份，确认旧版本代码可启动（version 列可空，向后兼容）。

## 本轮未做
- 无破坏性迁移；未改表结构；未删正式数据；孤立行清理工具未做（需先出只读
  报告经 Julian/Codex 确认再删）。
