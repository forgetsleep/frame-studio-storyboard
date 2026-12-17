# 绘镜第四阶段
## 4A
- 已核对原工程与第三阶段记录，接口映射见 docs/api.md。baseline.tgz 与 baseline.sha256 为开发前独立源码备份和校验值。
- 复用 SecurityConfig、AuthController、AuthService，新增资料及密码 DTO、个人空间与仓库。前端 main.ts、Session.vue、AccountPanel.vue、api 和 Vite 同源代理接入登录、注册、退出、会话恢复和个人设置。
- npm ci --offline、npm run build、原后端 mvn -o compile 成功。认证联调、最终回归见下方。未迁移旧数据。
- 下一步为 4B 工作空间树及多文档持久化。

## 4B 与 4A 联调
- 完成个人工作空间、项目与子项目、脚本、分镜及镜头分表持久化。项目支持搜索、改名、编辑、移动、收藏、归档恢复与确认删除。服务端校验所有权、项目环、重复 ID 和版本。按稳定 ID 更新排序。工作区保存冲突保留内存修改，不降级为演示。
- 后端新增 FrameController、FrameService、FrameState、FrameItemRepository、FrameWorkspaceRepository、Frame 系列实体。配置独立 H2 路径和 MySQL 库，新增 database/migrations 两种空库基线。原回归用到工程外的 SQL 和离线备份工具，已放在 legacy 和 tests 并调整 PersistenceIntegrationTest 路径。原测试清理账户时发现新外键约束，个人空间增加账户删除级联后复测成功。
- 前端改动位于 api、Session、AccountPanel、main、store、App、Board、service、history、storage/media、services/backup、style、Vite 与测试入口。保留原组件和演示功能。服务端不自动读取旧浏览器数据。存在本地文件和历史的部分按账户区分浏览器存储。
- 已复核 baseline.sha256。npm run build 成功，npm test 单元部分成功，浏览器阶段被 macOS 拒绝，未通过。mvn test 与 mvn package 均构建成功，各运行 83 项，79 通过，4 个旧浏览器用例跳过。FrameIntegrationTest、FrameClientTest、SchemaExportTest 通过。真实 H2 文件库关闭重开、凭据更新、会话恢复、CSRF、跨账户访问拒绝、旧版本重复提交拒绝、项目移动及恢复、镜头排序均已验证。前端服务与 Spring 通过 MockMvc 调用，未验证真实网络。详见 tests 和 docs/acceptance.md。
- 启动脚本做过 bash 语法检查和无进程停止检查。独立运行 JAR 的 H2 建库和 JPA 校验成功，Tomcat 监听被沙箱拒绝。Chromium、监听端口和 Flyway 缓存写入的授权申请均未获准。沿用原 SQL 迁移方法。MySQL、完整启动和新版浏览器截图待实际环境验证。rebuild_check 针对原工作区预览，未覆盖独立工程。
- 当前停在 4B，等待用户验收。下一步先在允许本机监听和启动 Chromium 的环境完成界面检查。授权继续后才进入 4C 文件与版本持久化。

## 4C-1
- 开工快照 before-4C.tgz。FrameAsset、FrameAssetRepository、FrameFiles、FrameAssetService、FrameAssetController 复用 AssetStorage。新增双方言 V2 frame_assets。GET/POST assets、content、thumbnail 使用登录身份，写入校验空间。前端 api/assets、media、store、Library、Board、service 和 backup 接入批量队列及镜头多角色引用。
- mvn -o compile 通过。4B 实机补测 Chromium SIGTRAP，Tomcat bind Operation not permitted，提权请求被拒。引用历史查询待 4C-3，下一步画布与锁。

## 4C-2
- FrameImageService 在镜头行保存只能追加的修订元数据，校验锁与当前画面。FrameService 保护画布映射。CanvasEditor、Revisions、Board、api/workspace 增加 schemaVersion、确认保存、翻页和恢复。复用素材表及原镜头表，无额外 DDL。
- npm run build、mvn -o -Dtest=FrameClientTest test 通过。尚待图层重开实机测试。下一步文档历史。

## 4C-3
- 双方言 V2 增加 frame_versions，新增 FrameVersion、Repository、Service、Controller。GET/POST documents/{id}/versions，GET assets/{id}/references。history、Version、workspace、Library 接入。恢复与两次快照共用事务，沿用 Vue 差异比较。
- FrameIntegrationTest 已组合 V1 与 V2 校验。与 FrameClientTest 共两项通过。待补版本恢复专项、ZIP 历史兼容。下一步音轨及评论。

## 4C-4
- FrameReviewService 校验作者与轨道，评论归属原文档或稳定镜头。Comments、Script、Board、service、usePlayback、AudioMixer 支持回复、编辑、删除、解决、文档评论、时间点、音轨排序和 Range 播放。沿用 workspace revision 事务和原表，无单独副本。
- npm run build 通过。浏览器播放同步待验。下一步 4C-5 临时库全链路、升级、异常测试及文档。

## 4C-5 联调，待实机验收
- 新增 FrameMediaTest，扩展 FrameIntegrationTest、frontend/tests/server.mjs，增加 browser4c.mjs。修复 WAV/WebP 头标记偏移、V1 夹具列序、正式模式 ZIP 导入历史。新增 POST /api/frame/import，使用 V2 现有两张新表，无其他迁移。更新 scripts/start.sh 的默认 H2 升级前备份、README 和 docs。
- mvn test 与 mvn package 最终各 85 项，81 通过、4 项跳过。npm run build、npm run test:unit 通过。npm test 浏览器阶段、专项 Chromium 与回环监听被沙箱拒绝，授权申请未通过。rebuild_check 未识别整合目录。结果、日志、未完成项和复现命令见 docs/4C-report.md。
- baseline.tgz 和 before-4C.tgz 校验通过。交付源码 phase-4C.tgz 和同名 sha256，排除运行库、凭据、依赖和构建产物。下一步在允许 Chromium 和监听端口的环境复测 4A 至 4C，重点检查新浏览器恢复和截图。暂停在 4C，未进入 4D、4E。

## 4D-1 · 个人与团队工作空间
在 frame_workspaces 上增加团队归属、成员、限时邀请及项目参与人。个人历史 ID 沿用，分镜、评论、素材、版本按登录身份及空间校验。详见 docs/4D-1.md、docs/UI_BACKLOG.md 和 tests/files4d.txt。停在 4D-1 待验收。

## 4D-3
- 新增团队提醒、回复通知、镜头定位、近期在线与团队审阅动态。保存冲突时可导出本地草稿。V6 增加 frame_notifications。
- 四账号验收、迁移和适用范围见 [4D-3](docs/4D-3.md)。

## 4E
- 镜头编辑入口、可折叠面板、机位球、提示词模板、参考图、图片修订导航和多尺寸浏览器检查。沿用原有镜头数据和修订接口。见 [4E](docs/4E.md)。

## 4F
- 动态分镜支持滚动与波纹调时、镜头文本编辑、时间点评论聚合及定位。复用现有接口，未变更数据库。详见 [4F](docs/4F.md)。

## 4E-1 · 版本管理与只读预览

按原路线图恢复编号。早期文档 4E、4F 对应额外完成的单镜头编辑和动态分镜，继续保留。见 [验收说明](docs/4E-1.md)。后续依次为 4E-2 详细比较、4E-3 恢复增强、4F 外部分享与审阅。

## 4E-2 · 双版本比较

支持任意两版对照、筛选、交换及只读审批。修复两套团队验收脚本在关闭全部窗口后持续等待输入的问题。详见 [验收说明](docs/4E-2.md)。下一阶段为 4E-3 恢复与回滚保护。

## 4E-3 · 恢复与撤回保护

增加恢复前确认与影响预览，在线恢复记录来源和备份编号。补充无效目标、重复提交和跨页面冲突测试。见 [验收说明](docs/4E-3.md)。下一阶段为 4F 外部分享与审阅。

## 4F-1 · 免登录客户审阅链接

支持按客户创建固定版或当前稿链接、密码、期限、访问权限、反馈和撤销。保留账号授权。见 [使用与验收](docs/4F-1.md)。下一阶段 4F-2 补充单镜头大图、动态播放与评论定位。

## 4F-1R · 分享设置与客户预览

新增分客户设置、权限与外观自动保存、密码更换、单镜翻页和基础播放。见 [使用与验收](docs/4F-1R.md)。4F-2 继续完善客户逐镜评论及定位。

## 4F-2 · 外部客户逐镜讨论

支持大图定位、整版和逐镜讨论、团队回复、解决与重开、历史版本评论控制、客户活动汇总。见 [验收说明](docs/4F-2.md)。

## 5A · AI 分镜创作第一版

支持 4 类 8 种风格、独立提示词草稿、主题或脚本输入、离线模板和本机 Ollama 生成。预览后新建脚本与分镜。见 [操作和验收说明](docs/5A.md)。

## 5B · 新手分镜与样片

增加主题自动选风格、手机拍摄指导、本机构图示意、参照首镜批量绘图以及 WebM 导出。详见 [使用与限制](docs/5B.md)。

## 5B-2
- 增加默认关闭的绘图与改图接口，首镜试画、引用首镜补齐、限流停止及手动续画。仅本地模拟验证，详见 docs/5B-2.md。

## 5C-1
- [自动配时与字幕回退](docs/5C-1.md)，整组撤销与播放验证。

## 5C-2
- [旁白与字幕](docs/5C-2.md)。已验证本地 WAV 导入、配时、字幕下载、撤销和窄屏操作。

## 5C-3
- [动态分镜成片导出与音视频合成](docs/5C-3.md)。Chrome 已验证 720p 双音轨 MP4 和 1080p 无声 WebM。

## 6A
- [工作空间与分镜体验](docs/6A.md)。工作台项目入口、网格显示、审阅摘要与本地评论预览。
