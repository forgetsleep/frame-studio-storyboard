# 绘镜 Storyboard · 4C-R 验收记录

2026 年 12 月 15 日，停在 4C-R。已完成代码整合、生产构建和隔离测试。**尚未完成真实浏览器验收，也没有本轮运行截图。**

## 从哪里打开

正式工程为 `/Users/julian/frame-studio-storyboard/app/frame-studio-fullstack`。上一级还有独立的 src、dist、package.json 和 node_modules，本轮没有修改或启动它们。构建产物为本工程的 frontend/dist 和 backend/target/video-workflow-0.6.0.jar。服务未能在当前沙箱内启动，以下均为配置地址。

- 正式使用时双击本工程的「启动绘镜.command」，前端为 http://127.0.0.1:5200/，后端为 http://127.0.0.1:18950/ 。启动器从脚本位置进入整合工程，使用严格端口检查。正式库中没有插入验收账号。
- **隔离验收**可双击本工程的「验收4C-R.command」。选择 1 会尝试在三个独立 Chromium 窗口登录，回到终端按回车结束。选择 2 会尝试运行自动验收和截图。两个选项都重新构建，使用临时 H2 文件、独立上传目录及会话，前端为 http://127.0.0.1:15204/，后端为 http://127.0.0.1:19874/ 。需要本机已安装的 Maven、Java、Node、项目依赖和 Playwright Chromium。脚本语法已检查，图形启动未验证。
- 三个临时账号分别为 producer（周予，项目负责人）、editor（李然，剪辑师）、client（王明，客户），密码均为 `isolated-4cr-test`。账号仅在本次隔离实例中创建。负责人从分镜进入审阅，另两位使用登录后有效的授权链接。正式项目通过「分享设置」填写已注册账号，选择岗位并复制链接，撤销后再次请求会被拒绝。

## 参考图与实现

附件目录只有早先的 29 张图片，没有找到可对应本轮四张新截图的完整文件组。核对了旧图 picture-9.png、picture-21.jpg、picture-22.jpg 和 picture-24.jpg。以下区分可见参考和按需求作出的实现选择。

1. 单镜头参考可见左侧约三分之二画布、右上导航、信息、评论及底部输入区。采用暖灰底、等比完整显示、固定导航和独立内容滚动，头像使用姓名首字。输入框下方注明公开或团队范围。
2. 问题页依据代码核对。原 Grid 将数量放在悬停层，原 Board 共用创作工具和评论侧栏。已移出角标，拆分审阅工作区，隐藏创作面板及其键盘焦点。
3. 没有找到展开状态的新下拉截图。按需求实现全部分镜、带标题的有序列表、当前项背景和前后按钮。弹层最高 48% 视口，超出可滚动，Esc 收起或返回，输入中屏蔽切镜快捷键。
4. 旧图 picture-22 可见按镜头分组的右栏和整板输入框。实现总览默认评论页，分组按镜序排列，隐藏空组，筛选与输入不随列表滚动。顶栏高 62 像素，侧栏宽度为视口的 33%，限制在 384 至 620 像素，导航高 56 像素。以上为代码尺寸，尚无实机测量。

## 功能交付

- 独立审阅布局保留返回、文档名、版本、模式切换、缩放、全屏。分享链接只开放审阅。总览默认展示文档及镜头评论，提供全部、未解决、已解决、与我相关、仅团队可见，以及姓名或正文搜索和当前结果 JSON 导出。
- 角标位于画面左上，包含回复和已解决评论，零条隐藏。点击图片或角标进入详情。通过空间、文档、镜头、评论 ID 定位。详情展示非空且启用的字段，支持前后镜、键盘、下拉切换、定位高亮。返回保留原选中镜头、滚动位置和筛选。带时间点的评论可由负责人跳入动态分镜。分享页不开放时间线编辑和播放入口。
- 评论、回复显示姓名、岗位、相对时间、完整时间提示、范围和解决状态。可回复、取消、编辑或删除自己的评论，内部成员可处理讨论，外部成员可处理自己的评论。支持 PNG、JPEG、WebP 图片附件，单张限 2 MB，发送失败保留内容并可重试。草稿按当前文档和镜头在内存中隔离，切镜保留，刷新或关闭文档后不持久化。未加入录音和标注按钮。
- 活动按时间倒序，包括创建分镜、增删镜头、重排、内容与画面更新、评论与回复、解决与重开、创建与恢复版本、状态变化。可定位现存镜头和评论，已删除镜头显示为不可跳转。旧的纯文本日志没有可靠 ID，不按名字推断或回填。
- 本人操作成功后重新读取评论和活动，其他会话在前台每 3 秒轮询，窗口重新获得焦点时刷新。没有使用推送。图片以随评论受限的内嵌数据保存，大量图片或长讨论下的性能尚未压测。

## 权限及数据库

- 新增 frame_review_comments、frame_review_events 和 frame_review_grants 表及索引。H2 默认由现有 Hibernate update 增表，也提供 [H2 V3](../database/migrations/h2/V3__reviews.sql)。启动器在首次升级默认已有 H2 库前备份数据库和上传目录。MySQL 使用 validate，升级已有 V2 库前应备份并单次执行 [MySQL V3](../database/migrations/mysql/V3__reviews.sql)。没有在用户库或 MySQL 上执行迁移，测试只使用临时 H2。
- 旧 JSON 评论在首次读取或保存时于事务内迁移。保留原文、回复关系、镜内时间、解决状态和可用时间，旧 ID 保留为兼容字段。旧服务有自动填入拥有者的行为，无法核验的作者统一标为历史评论、未知作者。历史数据默认仅团队可见。正常保存不再回写讨论，旧客户端提交的整份列表不能覆盖已有文档的讨论。
- 个人工作空间只向本人提供兼容投影。新版本快照不写入活动讨论，旧版本原样保留，恢复时按稳定 ID 重新关联当前讨论。仅存在旧快照里的历史讨论不会自动加入当前讨论。导入备份按保守范围重新建档。
- 授权绑定真实注册账号与单份分镜。个人空间所有者担任项目负责人，制片人、导演、编剧、分镜师、剪辑师、团队成员为内部岗位，客户和外部审阅者为外部岗位。系统管理员身份和原有团队文本名单均不自动授予访问权。没有匿名链接。分享接口只返回当前允许的画面和字段，服务端过滤评论、回复及活动，搜索、数量与导出均基于该结果。客户端提交 authorId 会被拒绝，内部回复不能扩大范围。
- 未清库、未替换旧版本、未更改正式用户素材。原模板及旧独立前端未恢复或打包进整合工程。

## 验证与证据

[前端日志](../tests/ui4cr.log) · [后端打包日志](../tests/build4cr.log) · [专项联测日志](../tests/render4cr.log) · [浏览器启动日志](../tests/browser4cr.log) · [rebuild_check 返回](../tests/rebuild4cr.json)

前端 vue-tsc、Vite、单元测试通过。后端 Maven package 共 86 项，82 通过、4 个已有浏览器测试跳过、0 失败。最后再跑 FrameClientTest 与 DiscussionTest 均通过，属于前述套件的复测。Vue 内存渲染器通过 Node 传输桥调用 Spring Security、控制器和 JPA，能验证组件事件与数据，不能测量浏览器像素或真实键盘和鼠标行为。

隔离 H2 创建八镜头分镜及三个真实注册账号。整个分镜 1 条，镜头 1、3、5、8 各 2、1、3、1 条。内部共 8 条，客户共 5 条。包含历史、团队、公开、回复、已解决及镜内时间。重排、版本创建和恢复、关闭再打开 Spring 上下文及同一文件库后复查。

|验收项|本轮结论|
|---|---|
|1 常驻角标|内存组件初始渲染有角标，未验证实际悬停、触控和遮挡|
|2 评论分组|组件分组已测，八镜头完整界面未实测|
|3 点击镜头 5 评论|组件测试验证点击进入对应镜头，八镜头场景的第 5 镜点击待实测|
|4 滚动和高亮|已验证目标节点收到滚动调用并出现高亮类，视觉效果待实测|
|5 上一镜、下一镜|组件点击切镜和草稿隔离通过，实体键盘待测|
|6 镜头下拉|已实现，浏览器待测|
|7 恢复总览|组件返回通过，滚动像素和筛选保持待测|
|8 身份、岗位和时间|服务端岗位、作者校验通过，显示和悬停待测|
|9–11 内部评论、接口和数量|客户不可见内部正文、回复和相关活动，工作空间、共享数据、版本、越权提交和撤销授权已测。浏览器文件下载待测|
|12 评论和活动同步|提交后读取和 Vue 角标更新通过，跨窗口轮询待测|
|13 页面刷新|会话重读通过，真实刷新待测|
|14 后端重启|关闭重开 Spring 上下文和文件库通过，独立进程重启待测|
|15 重排|镜头 5 移至首位后 3 条评论、时间点、解决状态和内部回复保持|
|16 版本|新快照不含内部正文，创建和恢复后内部 8 条、客户 5 条|
|17 编辑、导出、动态分镜、素材|保存、CSV、PDF、备份导入、图像修订、音轨、素材等自动测试通过，完整浏览器工作流待测|
|18 多人提交|三账号先后提交和过期列表回写后评论未丢失，未进行高并发压测|

Chromium 在 macOS MachPort 初始化时报 Permission denied，本机回环端口监听返回 EPERM。沙箱外执行申请返回 approval request failed。1280、1440、1920 三种宽度的遮挡、水平溢出、截断及输入位置均未实测。rebuild_check 对指定目录返回缺少 craft.json，未使用父目录的旧站点作为替代。

**截图交付缺口**为 01 全部分镜审阅、02 镜头评论常驻角标、03 全部评论分组、04 单镜头审阅详情、05 镜头选择下拉菜单、06 评论身份与角色、07 评论可见范围、08 活动时间线、09 外部审阅权限验证。九张均未生成。[浏览器脚本](../frontend/tests/browser4cr.mjs) 配置了截图及三档宽度检查，成功运行时输出到本工程 tests/browser4cr-时间戳 目录。没有使用旧截图代替。

## 文件清单

以下为代码、测试、迁移与启动脚本。构建输出、报告及测试日志另列在上文。

```text
backend/src/main/java/com/videoworkflow/controller/DiscussionController.java
backend/src/main/java/com/videoworkflow/entity/ReviewComment.java
backend/src/main/java/com/videoworkflow/entity/ReviewEvent.java
backend/src/main/java/com/videoworkflow/entity/ReviewGrant.java
backend/src/main/java/com/videoworkflow/repository/FrameWorkspaceRepository.java
backend/src/main/java/com/videoworkflow/repository/ReviewCommentRepository.java
backend/src/main/java/com/videoworkflow/repository/ReviewEventRepository.java
backend/src/main/java/com/videoworkflow/repository/ReviewGrantRepository.java
backend/src/main/java/com/videoworkflow/service/DiscussionService.java
backend/src/main/java/com/videoworkflow/service/FrameAssetService.java
backend/src/main/java/com/videoworkflow/service/FrameReviewService.java
backend/src/main/java/com/videoworkflow/service/FrameService.java
backend/src/main/java/com/videoworkflow/service/FrameVersionService.java
backend/src/test/java/com/videoworkflow/DiscussionTest.java
backend/src/test/java/com/videoworkflow/FrameIntegrationTest.java
database/migrations/h2/V3__reviews.sql
database/migrations/mysql/V3__reviews.sql
frontend/src/App.vue
frontend/src/Board.vue
frontend/src/Comments.vue
frontend/src/Session.vue
frontend/src/Version.vue
frontend/src/api/workspace.ts
frontend/src/components/storyboard/Grid.vue
frontend/src/main.ts
frontend/src/review/ActorLine.vue
frontend/src/review/CommentBadge.vue
frontend/src/review/CommentComposer.vue
frontend/src/review/ReviewAccess.vue
frontend/src/review/ReviewWorkspace.vue
frontend/src/review/SharedReview.vue
frontend/src/review/useDiscussion.ts
frontend/src/services/backup.ts
frontend/src/style.css
frontend/tests/browser4c.mjs
frontend/tests/browser4cr.mjs
frontend/tests/review-render.mjs
frontend/tests/server.mjs
scripts/start.sh
验收4C-R.command
```
