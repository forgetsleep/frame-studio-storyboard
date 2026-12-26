# 数据库升级

[迁移目录](../database/migrations/) · [H2 实际建库测试](../backend/src/test/java/com/videoworkflow/FrameIntegrationTest.java) · [双方言文件检查](../scripts/contracts.mjs)

H2 与 MySQL 的 V1 基线二选一，不能连续运行或覆盖已有库。手工升级前先核实已应用版本，在停机备份的副本演练。Hibernate 自动升级过的库不要直接重放 SQL。H2 测试不能证明 MySQL 可上线。

[备份与恢复](BACKUP_RESTORE.md) · [MySQL 演练](muse111r/DATABASE_REVIEW.md)
