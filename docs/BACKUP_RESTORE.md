# 备份与恢复（10.0）
## 备份对象
数据库（H2 文件 storage/frame.mv.db 或 MySQL 全库）、上传目录 storage/uploads、项目配置。冷备：先停止服务，再复制数据库与上传目录到带日期目录，并记录 SHA256。热备 MySQL 用 mysqldump 逻辑备份。
## 恢复
停止服务 → 用备份替换数据库与上传目录（先把现库改名保留）→ 启动 → 登录抽查项目、版本、评论、素材。H2 旧库升级：启动时 ddl-auto=update 补列，历史评论 version 为空显示“版本未知”，不回填假版本。
## 迁移
MySQL validate 模式部署前按序手工执行 database/migrations/mysql/ 下未执行迁移（含 V11 个人星标、V12 评论版本戳），执行前先备份。V12 未在隔离 MySQL 验证（VM 无 MySQL），正式执行前请在隔离实例演练。
## 验证记录
PersistenceIntegrationTest 覆盖重启后数据、备份副本迁移、附件完整；10.0-A 复跑通过（见 FINAL_TEST_REPORT）。
