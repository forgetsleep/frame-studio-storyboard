> 历史记录。任务路径和执行顺序对应原交付版本（Git 208a74a）。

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

## 7A–8E
- 精简与视觉优化、统一绘镜助手入口、画面设计与图层预览确认；AI 设置中心（Ollama/OpenAI/Gemini/DeepSeek/OpenRouter），文本默认本机 Qwen3 4B。
- 本地绘图接入 ComfyUI + SDXL：单镜头生成、批量补齐、框选局部重绘、首镜与角色参考、IP-Adapter 与构图控制。角色一致性与复杂动作仍未达专业级，单张约 35–60 秒。

## 9B · 个人与团队工作台正式整合
- [使用与验收](docs/9B.md)。9B 原型正式整合：个人助手首页、团队指标与待办队列、全部/星标项目、新建项目三种方式（想法/导入脚本/空白分镜）与平台、时长、截止日期、备用封面字段，项目详情概览条。整合前备份在 backups/9b-start。
- 前端构建与单元测试已验证；tests/studio9b.mjs 端到端验收待在隔离实例（5270）实跑。星标当时仍为团队共享字段，随后已改个人级（见下）。

## 9B 续 · 星标个人级（Muse，2026-12-24）
- 新增 frame_stars 表与 /api/frame/stars 接口，星标按账号隔离；只读成员可星标，切换不改共享数据、不递增空间 revision。个人空间旧共享星标首次读取迁移为本人星标并清除旧标记，团队旧共享星标不自动分配。双方言迁移 V11（MySQL 需备份后手工执行，H2 自动建表）。详见 HANDOFF.md。

## 2026-12-24 · 9B Mac 集成复核
已合入角色权限下的元数据校验、旧项目编辑保护、子项目汇总和个人星标回归。Mac Maven 87 通过、4 跳过；前端构建和单测、独立 Chrome 9B 联调通过。证据 docs/acceptance/9B。后续按 docs/FOUR-DAYS.md 进行，M1 由 Muse 独立补验收覆盖。

## 9C · 脚本创作与分镜工作流（Muse，2026-12-24，仅 VM）
- 脚本拆镜先预览确认，按项目目标时长依旁白量分配；分镜记录来源脚本与指纹，改脚本提示受影响镜头，可更新对应分镜并保留已编辑画面与历史版本。脚本编辑撤销/重做、本地草稿恢复、空状态下一步提示；AI 模型不可用明确降级，生成提纲可编辑后确认创建。M1 双账号验收与三类项目（旅行/产品/科普）浏览器实跑通过。详见 docs/TEST_REPORT.md、HANDOFF.md。

## 2026-12-24 Mac 复核 · 9C + M1 已合入，以下为最新状态

前端补丁与交付源码一致。进度文档基线有差异，仅追加新增段落。Codex 修复按序覆盖风险，只有同项目、单行变化、镜头数不变、未锁定且文本、时长及顺序与基线一致时可更新，更新时重新分配时长。其他情况生成独立新版。修复快速撤销和账号草稿隔离，强化隔离测试地址限制。
Mac npm run build、test:unit 通过。mvn -o test 91 项，87 通过、4 跳过。临时 H2 18959 + 5270，Chrome 实测 muse-9b、muse-9c、studio9b 均通过，包含删行保护、立即撤销、镜头 ID 及版本记录。证据在 Mac Code-Studio/review9c/screens 和 browser.log、mvn.log。未验证真实模型生成、MySQL、跨设备恢复或完整离线场景。未改后端和正式库。
下一步按 docs/9D-START.md 执行，Muse 主开发，Codex 审查合并。旧 M1 任务和仅 VM 状态已过期。

## Mac 9D 最终复核 · 2026-12-24
两包按序合入。Chrome 隔离 9D-1 14/14、9D-2 8/8、muse-9b、muse-9c、studio9b 通过。前端构建与 unit 通过，Maven 87 通过 4 跳过。测试音轨改用项目相对路径。证据 Code-Studio/review9d。下一步执行 docs/9E-START.md，优先处理权限、冲突保稿和画布失败重试。音轨精调、窄屏时间轴、视频导出未验。

## 9E-1 · 团队权限与数据可靠性（Muse，2026-12-24，仅 VM）

- 权限矩阵见 docs/9E-PERMISSIONS.md：后端 FrameProjectPolicy 为准，前端只做界面收敛。
  归档项目只读（含祖先继承，对所有人含管理员生效，仅允许恢复归档）；已完成文档正文只读，
  离开已完成须审批；版本恢复到已完成文档须审批且恢复前自动保存。
- 快照补 version 字段，恢复校验兼容无 version 的旧快照。
- 只读/编辑者打开 0 镜文档不产生写入（补空镜仅本地占位，深监听抑制当次保存）。
- 双上下文 409 保稿（横幅 + 下载草稿 + 加载最新版本，不静默覆盖）。
- 画布保存失败回滚追加修订，重试只加一次；未改动重复点击不建新修订。
- 撤销快照含镜头、状态与选中镜，状态切换进撤销栈。
- 验证：TeamPermissions9ETest 5/5；muse-9e1.mjs 6/6；前端 build/unit 通过；
  后端 mvn -o test 96 项 90 通过 4 跳过 1 失败 1 错误（两处为 9D 已知 VM/外网问题）；
  浏览器回归 muse-9b/muse-9c/muse-9d 14/14/muse-9d2 8/8；studio9b 因 VM 无 Chrome 未跑。
  交付 MUSE-9E-1-RETURN.zip。下一步 9E-2 基于本包状态继续。


## 9E-2 · 版本管理与团队审片（Muse，2026-12-24，仅 VM）

- 基于 9E-1 交付后状态。评论打版本戳（`ReviewComment.version` + V12 迁移），
  前端当前版在前、旧版分隔线与 v{n} 徽标；排序后评论按镜头 id 跟随，不错位。
- 审阅页加状态控件（审批人直接退回修改/审核通过）；版本提交后抑制冗余整空间 PUT。
- 四技能落点见 docs/9E-SKILLS.md（rbac 四档+属性、spring 三点、vue computed/Pinia、e2e 旅程方法）。
- 验证：ReviewVersion9ETest 1/1；muse-9e2.mjs 6/6（三账号）；前端 build/unit 通过；
  后端 mvn -o test 97 项 91 通过 4 跳过 1 失败 1 错误（两处 9D 已知问题）；
  浏览器全回归零 FAIL（studio9b 因 VM 无 Chrome 未跑）。交付 MUSE-9E-2-RETURN.zip。

## Mac 复核 9E · 2026-12-24
按 9E-1 再 9E-2 合入。隔离 Chrome 两组各 6 项通过，9D 14+8、9C、9B 回归通过，构建及单测通过，Maven 93 通过 4 跳过。证据 Code-Studio/review9e。下一步 docs/10-START.md。注意无版本戳的历史评论目前显示 v1，需改为未知。MySQL V12 未验。

## 11.1-R 数据安全返修（Muse，2026-12-25，仅 VM）
只修 A：草稿事务语义、恢复复检、个人归档、孤立镜头；T01-T20 与回归见
docs/muse111r/TEST_REPORT.md。C 视觉未带入。
