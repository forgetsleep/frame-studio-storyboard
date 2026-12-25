# 10.0-A 测试报告（Muse VM，隔离实例 18959/5270，临时 H2）
基线 Muse-10-START.zip SHA256 644a5f5e…add5，包内 SHA256SUMS 418/418 OK。
## 缺陷与修复
1. 历史评论无版本戳显示 v1。复现：后端 feed 对 version=null 不返回字段，前端 `c.version ?? 1`。修复 Comments.vue 显示“版本未知”并归入更早版本区。验证 DataSafety10ATest + muse-10a A1。
2. 提交快照 v1 与工作稿 v2 易混淆，评论徽标 v2 被误读为第二版意见。修复 Version.vue/Comments.vue 全面标注“提交快照 vN / 工作稿 vN”，保存说明写明递增关系；未用版本号减一推断。
## 新增测试
- DataSafety10ATest 1/1：无戳评论不补造 version、删镜后评论 shotId 不串位、跨团队 feed 403、被移除成员读写 403。
- muse-10a.mjs 5/5：A1 版本标签+任务分配、A2 断网保存失败重试不丢稿+刷新保留、A3 恢复历史后撤回再次回退、A4 归档只读/恢复+个人空间不串团队文档、A5 账号上下文隔离。
## 既有覆盖（本轮复跑见 FINAL_TEST_REPORT）
三账号审片闭环 muse-9e2 6/6；并发保稿 muse-9e1 E2；数据库重启/备份恢复/附件完整/旧库迁移 PersistenceIntegrationTest 5 项；时间点评论与定位 muse-9e2 E3。
## 无法验证
MySQL V12：VM 无 MySQL/Docker，未验证，不操作正式库。studio9b 需 Mac Chrome。
