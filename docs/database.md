# 数据库

accounts 与 frame_workspaces 按 owner_id 一对一。frame_projects 通过 parent_id 自关联，空值表示顶层。frame_documents 通过 project_id 指向项目，kind 区分脚本和分镜。frame_shots 通过 document_id 指向文档。各层以 workspace_id 与 client_id 唯一定位，数据库内部使用独立主键和外键。排序使用 sort_index 与父级组合索引。

项目归档时间、收藏、名称、封面引用、文档类型与镜头时长可单独查询。说明、脚本双栏、镜头字段与第三阶段扩展信息以各行 content JSON 保存。workspace 的 preferences 保存视图、动态与本地素材索引，revision 用于写入校验。4B 原有本机文件引用保持不变。

沿用原工程按方言管理 SQL 的方式。V1__H2.sql 和 V1__MySQL.sql 是两个独立的空库基线，不能连续运行或覆盖已有库。legacy 目录仅用于原后端迁移回归。SchemaExportTest 可在 backend/target 重新生成基线供比对。开发 H2 模式使用 Hibernate update，MySQL 使用 validate。没有启用 Flyway，后续结构升级需在备份副本上验证增量 SQL。

## 4C 增量

- database/migrations/h2/V2__frame_media.sql 与 mysql/V2__frame_media.sql 在各自 V1 之后使用，二选一。均仅新增表和索引。默认 H2 仍用 Hibernate update，已自动升级的库不要重复执行 SQL。手工升级请先在停机备份的副本上验证。
- frame_assets.workspace_id 指向 frame_workspaces.id，通过 owner_id 唯一确定所有人。id 同时是原件存储键，thumbnail 是缩略图键。mime、bytes、checksum（SHA-256）和 original_name 由上传产生。metadata 是可修改的显示与分类属性。
- frame_versions 通过 workspace_id 外键归属空间，doc_id 是绘镜文档的 client_id。版本号与这两列联合唯一。snapshot 保存文档、镜头、音轨、评论、图层引用和生成时信息。删除工作稿不级联清除文件或历史。
- frame_documents.content 保存文档评论、音轨、播放偏好及业务版本号。frame_shots.content 保存镜头评论和图片修订。关联键不依赖 sort_index。工作空间 preferences 保存文件夹、场景及源图映射。无文件二进制列。
