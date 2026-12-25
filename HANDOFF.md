# 绘镜协作者交接（HANDOFF）

面向 GPT 与后续协作者。谁改了项目，就更新本文件与 DEVELOPMENT_PROGRESS.md。

## 协作背景

- GPT 已把绘镜推进到 9B 原型正式整合主体（个人/团队工作台），Julian 已验收 9B 原型；GPT 在整合验收收尾前因额度中断，未留完成报告。
- Julian 让 Muse 接手：在能力范围内做到最好，能力外或需 Mac 实机验证的事项留给 GPT 额度恢复后处理，并明确记录（本文件）。
- 产品原则（不要推翻）：个人空间 AI 对话提速、团队重分工审阅；统一绘镜助手；生成先预览确认、可撤销；本地免费优先（文本 Qwen3 4B，绘图 ComfyUI + SDXL）；不推倒重来，保留 Spring Boot / Vue 3 / 数据库 / 分镜编辑器 / 版本 / 审阅。

## Muse 已完成（2026-12-24）

### 9B 审计

结论：9B 整合主体已完成并接线，不是半成品；缺验收收尾与文档。前端构建与单元测试在 Muse VM 通过。发现的主要问题：星标团队共享无权限门槛、studio9b.mjs 无实跑证据、交接文档停在 6A，及若干低风险前端问题。

### 低风险修复（已同步回 Mac）

备份：`backups/muse-9b-fixes-20261224/`（改动前原件）。改动文件：

- `frontend/src/App.vue`、`frontend/src/components/workspace/StudioHub.vue`、`frontend/src/components/workspace/PersonalStart.vue`
  - 团队指标筛选残留：筛选改由路由 query 承载，侧栏进「全部项目」恢复全部状态。
  - 导入脚本 brief 为空：新建时 brief 取脚本开头（上限 500 字），旧项目助手预填回退最新脚本正文；创建落点保留项目页（已验收流程，studio9b.mjs 依赖）。
  - 封面素材已回收/加载失败时回退备用封面或占位。
  - `?view=` 非法值、个人空间 `view=tasks` 归一化回退 home，面包屑修正。
- `docs/9B.md`（新）、`DEVELOPMENT_PROGRESS.md`（追加 7A–9B）、`README.md`（更新为 9B）
- 验证：`npm run build`、`npm run test:unit` 通过（Muse VM，Node 24）。

### 星标个人级（本轮，待父任务审核后同步回 Mac）

设计：新建 `frame_stars` 表（workspace + account + project clientId 唯一），星标按账号隔离；只读审阅者可星标自己关注的项目；切换只写星标表，不改共享项目数据、不递增工作空间 revision；无权空间/不存在项目一律 403。成员被移除时清理其星标；项目删除后失效星标在读取时清理。

迁移处理：个人空间旧共享 `favorite` 首次读取星标时迁移为空间主人的个人星标并清除旧标记（取消后不复活）；团队空间旧共享星标不自动分配给任何人，数据保留但忽略，成员自行重新星标。整空间保存与下发均剥离 `favorite`，旧客户端无法再写共享星标。MySQL 需备份后手工执行 `database/migrations/mysql/V11__personal_stars.sql`（validate 模式，含个人种子 SQL）；H2 本地库 ddl-auto=update 自动建表，种子由后端首次读取完成。

改动文件：

- 后端新增：`entity/FrameStar.java`、`repository/FrameStarRepository.java`、`service/FrameStarService.java`、`controller/FrameStarController.java`（GET /api/frame/stars，PUT /api/frame/stars/{projectId}）
- 后端修改：`service/FrameService.java`（剥离 favorite）、`service/FrameProjectPolicy.java`（移除成员清理星标）
- 前端新增：`frontend/src/api/stars.ts`（正式模式走接口、即时更新失败回滚；demo 沿用本地 favorite）
- 前端修改：`frontend/src/components/workspace/StudioHub.vue`、`frontend/src/App.vue`、`frontend/src/api/spaces.ts`（进入空间加载星标）、`frontend/src/api/workspace.ts`（保存剥离 favorite）、`frontend/src/service.ts`（注释）
- 迁移：`database/migrations/h2/V11__personal_stars.sql`、`database/migrations/mysql/V11__personal_stars.sql`
- 测试：新增 `backend/src/test/java/com/videoworkflow/FrameStarTest.java`；`FrameIntegrationTest.java` 补 V11 建库与 favorite 新语义断言
- 文档：`docs/9B.md`、`DEVELOPMENT_PROGRESS.md`、`README.md`、本文件

验证结果与未验证项：见本文件末尾「验证状态」。

## 留给 GPT 的事项

1. Mac 隔离实例实跑 `frontend/tests/studio9b.mjs`（5270 + FRAME_ISOLATED_TEST=yes + 本机 Chrome），确认个人/团队主链路与星标持久化；目前无实跑记录。
2. 后端 `mvn test` 全量回归（Muse VM 网络代理与 Maven/Gradle 不兼容，见验证状态）；重点 FrameStarTest、FrameIntegrationTest、TeamsTest。
3. 角色一致性与复杂动作准确性复核（8D/8E：帽子/服装细节、举相机等动作、参考图构图影响偏强，OpenPose 是否真正落地）。
4. 审计遗留问题 5/9/10：子项目文档不计入父项目卡片统计；编辑旧项目写入 platform/seconds 默认值且 seconds 无后端范围校验；助手在已有项目内生成不回写 platform/seconds。
5. 确认聊天记录中曾出现的 Google API Key 已撤销轮换（本文件不记录 key 值）；云端绘图仍未验证，用户暂不开通付费。
6. 后续原计划：动态分镜/时间轴深化、AI 配音字幕音效、成片导出与团队在线审片深化；独立工具库、发布、复盘为有意暂缓。

## 约定

- 后续谁改项目，都更新 HANDOFF.md 与 DEVELOPMENT_PROGRESS.md：改了什么、怎么验证、还剩什么。
- 改动前留备份（backups/ 下按日期命名），不直接覆盖无备份的原件。
- 不向正式账号/正式数据库写测试数据；验收用隔离实例。
- 密钥不进聊天、不进前端、不进文档。

## 验证状态

- 前端：`npm run build`、`npm run test:unit` 通过（Muse VM，2026-12-24，含星标改动）。
- 后端：Muse VM 装 Temurin 21 + Maven 3.9.9，依赖 curl 预取后离线运行；test-compile、FrameStarTest、FrameIntegrationTest、TeamsTest 通过。全量 `mvn -o test` 91 项：84 通过、4 跳过，5 失败 + 2 错误均为 VM 副本缺文件（tests/workflow.py、legacy 迁移、frontend/tests/server.mjs）或外网原因，与星标改动无关；Mac 上仍应跑一次全量 `mvn test` 确认。
- studio9b.mjs 端到端：未实跑（需 Mac 隔离实例）。

## 故障记录（2026-12-24）

- Julian 报告「星标保存失败：无法连接绘镜服务」。根因：Mac 上后端是当天 08:21 启动的旧实例（星标接口尚不存在，且运行中 jar 被重打包后出现 logback NoClassDefFoundError），前端已热更新到新代码，前后端版本不一致。修复方法：先停止旧实例（停止绘镜.command 或原终端 Ctrl+C），再双击启动绘镜.command 重新打包启动；不要只刷新前端。改后端代码后必须重启后端。

## 2026-12-24 15:08 Mac 最新验收，优先于上文旧状态

- 已对照 GPT-SYNC。Mac 缺少部分 VM 变更，本轮补入子项目统计、旧项目字段保护、日期与时长校验、助手回写限制。个人星标和封面回退保留。更新 server.mjs 的过时共享星标断言，实际切换星标、重新登录并重新读取。
- 临时源码副本中 npm run build、npm run test:unit、mvn -o test 通过。91 项中 87 通过，4 个 workflow.browser 选择性测试跳过。另用 scripts/verify-studio9b.sh 在临时 H2、18959、5270 生产构建和 Chrome 跑通 studio9b.mjs。见 docs/acceptance/9B。双账号星标后端覆盖见 FrameStarTest；浏览器额外场景交 M1。
- 旧服务已停止，H2 与上传目录冷备校验通过，位置 backups/handoff9b/clean-1798096023。正式版已重打包并启动在 5200，未向正式库写测试数据。脚本只能在无业务数据的副本内使用。MySQL 迁移与真实账号操作未实测。
- 四天计划见 docs/FOUR-DAYS.md，交接指令 docs/MUSE-START.md。Muse 任务包已准备，未直接发送。暂停 AI 绘图和付费接入。

## 2026-12-24 Muse D1：M1 + 9C（仅 VM，未同步 Mac）

分工更新：Muse 主力开发（约 85%），Codex 架构审查与 Mac 合并验收，Julian 产品负责人。四天：9C→9D→9E→10.0。
基线为 Codex 工作包 Muse-9B-M1（SHA256SUMS 388/388 OK 后开工）。
完成：M1 双账号浏览器验收 muse-9b.mjs PASS；9C 脚本工作流（拆镜预览确认、按目标时长分配、来源关联与受影响提示、更新分镜保留画面+历史版本、撤销/重做、本地草稿恢复、空状态、AI 降级提示、生成结果可编辑）；三类项目 muse-9c.mjs PASS。修复星标连点乱序。
测试：前端 build/unit 通过；后端 mvn test 91 项 85 通过 4 跳过 1 失败 1 错误（VM 环境/外网，见 docs/TEST_REPORT.md）。
文档：docs/SPRINT_STATUS.md、BUG_LIST.md、TEST_REPORT.md、NEXT.md、docs/muse/M1.md。交付 MUSE-RETURN.zip。
待 Codex：合并、Mac 复跑三套浏览器测试与 mvn 全量、正式验收。

## 2026-12-24 Mac 复核 · 9C + M1 已合入，以下为最新状态

前端补丁与交付源码一致。进度文档基线有差异，仅追加新增段落。Codex 修复按序覆盖风险，只有同项目、单行变化、镜头数不变、未锁定且文本、时长及顺序与基线一致时可更新，更新时重新分配时长。其他情况生成独立新版。修复快速撤销和账号草稿隔离，强化隔离测试地址限制。
Mac npm run build、test:unit 通过。mvn -o test 91 项，87 通过、4 跳过。临时 H2 18959 + 5270，Chrome 实测 muse-9b、muse-9c、studio9b 均通过，包含删行保护、立即撤销、镜头 ID 及版本记录。证据在 Mac Code-Studio/review9c/screens 和 browser.log、mvn.log。未验证真实模型生成、MySQL、跨设备恢复或完整离线场景。未改后端和正式库。
下一步按 docs/9D-START.md 执行，Muse 主开发，Codex 审查合并。旧 M1 任务和仅 VM 状态已过期。

## 2026-12-24 Muse D2：9D-1 进行中（仅 VM，未同步 Mac）

基线：Muse-9D-START.zip（SHA256 c0e53abbb61313113a5a1d9fd94d9beed4b7e54228d06e764c2d097fec4b1e53，包内 SHA256SUMS 399/399 OK），开发副本 ~/workspace/frame-studio-9d/，只读基线 ~/workspace/frame-studio-9d-baseline/。隔离环境：后端 18959（内存 H2 studio9d、临时上传目录、classpath 启动主类——离线缺 spring-boot repackage 插件，mvn package 失败，改用 ~/.m2 全部 jar 去重拼 classpath，antlr 须按语义版本取 4.13.0）、前端 5270（vite preview，Chromium chromium-1208）。
基线复现（muse-9d.mjs，14 场景）：仅 1/14 通过。确认 P0：无重做按钮、0 镜不补空镜、假按钮「脚本与运镜」无反应、时间轴内无保存状态；其余场景多为级联失败（卡片菜单定位器问题已修正：须 hover `.pic` 而非整卡）。
9D-1 修复（前端，未改接口/后端）：
- Board.vue：重做按钮（Redo2）；restore() 空快照补空白镜、对方栈截断 35；上移/下移排序 move()；apply() 越界跳过；⌘S 全局拦截（输入框内亦可，await saveNow + toast 反馈）；版本恢复后播放头归零（resetEditing pause + current=0）；0 镜 watcher 自动补空白镜；「脚本与运镜」接 panel=2；关联素材增删进撤销栈。
- Grid.vue：卡片菜单加 上移/下移；图片修订切换与锁定切换先进撤销栈；图片 loading="lazy"。
- store.ts：新增 saveNow()（正式 await flush + 通知，demo 写 localStorage）；touch() 同步置 pending，关页同 tick 也有警告。
- api/workspace.ts：versionCommand/importDraft 失败后 failed 不阻塞普通保存、pending 按操作期间有无编辑复位、有编辑则立即重排保存。
- Timeline.vue：时间轴内保存状态 saveState（含失败重试按钮）；drop 仅在拖拽时才跳镜；total=0 除零防护；precise 空镜防护。
- usePlayback.ts：seek/locate/retime/boundary 空镜防护。
验证：npm run build、test:unit 通过。muse-9d.mjs 重跑进行中。
待做：muse-9b/muse-9c 回归复跑；后端 mvn test；9D-1 打包 MUSE-9D-1-RETURN.zip；再做 9D-2。
遗留（未修，交 Codex 裁决）：整空间 PUT 粒度与 409 无合并；关页防抖窗口无 sendBeacon（CSRF 头无法随 beacon 发送）；画布保存半成品（先挂图后 flush）；rev/锁图外字段顺序/显隐/文档名不进撤销栈；Preview.vue 死代码未删；后端 Timeline API 仍无人调用。

## 2026-12-24 Muse D2：9D-1 已交付（仅 VM，未同步 Mac）

- muse-9d.mjs 14/14 通过（基线 1/14）；muse-9b/muse-9c 回归 PASS；npm run build、test:unit 通过；后端 mvn -o test 91 项 85 通过 4 跳过 1 失败（FrameClientTest VM 环境）1 错误（StoryboardImagesTest 外网 502），与 D1 一致。
- 交付：MUSE-9D-1-RETURN.zip（37 文件，SHA256 02a8992b55a555e70b12513f25d3ea9cf6b920c263f996980b166070ef9f2685），含补丁、变更源码、测试、截图、报告、遗留问题、续接说明、SHA256SUMS；基于 Muse-9D-START.zip（c0e53abb…b1e53）。
- 9D-2 继续：muse-9d2.mjs 已写好（30 镜，B1–B6），待实跑。

## 2026-12-24 Muse D2：9D-2 已交付（仅 VM，未同步 Mac）

- muse-9d2.mjs 8/8 通过（30 镜，B1–B8：步进/精确输入/保持总长、播放/暂停/定位/缩放/字幕同步、排序后时间轴一致、时长撤销重做、版本恢复回滚与播放头归零、30 镜加载 16ms、拖边缘、配音音轨上传同步）；muse-9d.mjs 回归 14/14；build/unit 通过。
- 9D-2 无源码改动：场景在 9D-1 代码上全过。新增仅 frontend/tests/muse-9d2.mjs 与文档。
- 交付：MUSE-9D-2-RETURN.zip（SHA256 见交付记录与本包 README 之外），含相对 9D-1 交付状态的补丁、测试、截图、报告、遗留问题、SHA256SUMS；基于 9D-1 交付后状态（MUSE-9D-1-RETURN.zip，SHA256 02a8992b…2685）。
- 下一步：9E 团队协作/版本/审片（见 docs/9D-START.md 与 FOUR-DAYS.md）；Mac 侧合并两包、Chrome 实机复跑 muse-9b/muse-9c/muse-9d/muse-9d2、mvn 全量。

## Mac 9D 最终复核 · 2026-12-24
两包按序合入。Chrome 隔离 9D-1 14/14、9D-2 8/8、muse-9b、muse-9c、studio9b 通过。前端构建与 unit 通过，Maven 87 通过 4 跳过。测试音轨改用项目相对路径。证据 Code-Studio/review9d。下一步执行 docs/9E-START.md，优先处理权限、冲突保稿和画布失败重试。音轨精调、窄屏时间轴、视频导出未验。

## 2026-12-24 Muse D3：9E-1 进行中（仅 VM，未同步 Mac）

基线：Muse-9E-START.zip（SHA256 2e740d581099b9b0e892d91057cb86f1b2732455f36de0a6620c832bdfaa6c79，包内 SHA256SUMS 404/404 OK），开发副本 ~/workspace/frame-studio-9e/，只读基线 baseline-9e/。隔离环境：后端 18959（内存 H2、临时上传目录、classpath 启动主类）、前端 5270（vite preview，Playwright Chromium chromium-1208）。
9E-1 后端已改（FrameProjectPolicy：归档项目只读含祖先继承、已完成文档须审批转回/正文只读，含管理员；FrameVersionService：快照补 version 字段、恢复校验兼容旧快照）；新增 TeamPermissions9ETest 5/5 通过。前端已改（App.vue 归档进只读视图；Board.vue 0 镜补空仅本地不触发保存、撤销快照含状态/选中镜、状态切换进栈；store/workspace 抑制当次保存；CanvasEditor 保存失败回滚追加修订、未改动不重复保存）。前端 build + test:unit 通过。浏览器 muse-9e1.mjs 待实跑。

## 2026-12-24 Muse D3：9E-1 浏览器验收通过（仅 VM，未同步 Mac）

- muse-9e1.mjs 6/6 通过（E1 只读/编辑者打开 0 镜不写入、E2 双上下文 409 保稿、E3 画布保存失败回滚且重试只加一次、E4 撤销重做含状态、E5 归档直达只读、E6 个人空间不受影响）。隔离环境同上，截图在当次 /tmp 验证目录 screens/。
- 测试过程发现并修复：测试 helper waitSaved 的 catch 在 Node 侧引用 document 会掩盖真实超时；E2/E5 需整页刷新拿新鲜 revision/归档态（SPA 跳转不刷新工作空间数据，属既有行为，测试侧处理）。
- 待做：后端 mvn 全量回归、muse-9b/9c/9d/9d2/studio9b 浏览器回归、9E-1 打包交付，然后直接继续 9E-2。

## 2026-12-24 Muse D3：9E-1 已交付（仅 VM，未同步 Mac）

- 交付：MUSE-9E-1-RETURN.zip（36 文件，SHA256 8d4ac41eed2385a5f04ef99d097dca9076ef8ccf39d739f3f91ee1c4bed11a86），基于 Muse-9E-START.zip（2e740d58…c79）。
- 改动：后端 FrameProjectPolicy（归档只读含祖先继承、已完成文档须审批转回/正文只读，含管理员）、
  FrameVersionService（快照补 version 字段、恢复校验兼容旧快照）；前端 App.vue（归档进只读视图）、
  Board.vue（0 镜补空仅本地不触发保存、撤销快照含状态/选中镜、状态切换进栈）、store.ts/workspace.ts
  （抑制当次保存）、CanvasEditor.vue（保存失败回滚追加修订、未改动不重复保存）。
  新增 docs/9E-PERMISSIONS.md、docs/9E-TEST-REPORT.md、TeamPermissions9ETest、muse-9e1.mjs、
  scripts/verify-9e1.sh、scripts/verify-9e-regress.sh。
- 验证：后端 TeamPermissions9ETest 5/5；muse-9e1.mjs 6/6；前端 build/unit 通过；
  后端 mvn -o test 96 项 90 通过 4 跳过 1 失败 1 错误（FrameClientTest VM 环境、StoryboardImagesTest 外网 502，
  与 9D 基线一致）；浏览器回归 muse-9b/muse-9c/muse-9d 14/14/muse-9d2 8/8 通过；
  studio9b 因 VM 无 Chrome 未跑，待 Mac 实机复跑。
- 遗留见包内 KNOWN_ISSUES.md（纯审批人直接转回制作中、评论无版本戳、SPA 不刷新 revision、mvn package 缺插件）。
- 下一步：9E-2 直接继续，基于 9E-1 交付后状态。

## 2026-12-24 Muse D3：9E-2 进行中（仅 VM，未同步 Mac）

基线依赖：基于 9E-1 交付后状态（MUSE-9E-1-RETURN.zip，SHA256 8d4ac41e…11a86），
不再用 Muse-9E-START.zip。开发副本仍为 ~/workspace/frame-studio-9e/。
9E-2 审计结论：评论 ReviewComment 无版本戳，新旧版本意见会混淆，须补版本戳；
时间点评论（cue）已有校验与定位；排序后评论按镜头 id 关联，不错位；恢复前自动保存
后端已有；已批准版本保护由 9E-1 已完成文档规则覆盖；个人空间无审批负担已有
（collaborative 仅团队空间为真，状态过滤掉审阅中/要求修改）。

## 2026-12-24 Muse D3：9E-2 进行中（仅 VM）+ 四技能落点

- 9E-1 已交付：MUSE-9E-1-RETURN.zip（SHA256 8d4ac41e…11a86），见上条。
- 四技能已读全文并落点（详见 docs/9E-SKILLS.md）：
  rbac-designer：角色四档 + 属性第二层写入 docs/9E-PERMISSIONS.md，职责分离按现有业务定（不强制批自己编的稿，交裁决），
  生命周期被移除即收回；spring-pro：@Transactional 服务层边界与 @ControllerAdvice 统一错误已在用并核对，
  DTO @Valid 在边界；@PreAuthorize 不 retrofit（服务层策略即授权边界，另开机制属架构重写，见 9E-SKILLS.md），
  不迁 JWT/OAuth2/WebFlux、不改登录；vue-pro：审阅页状态控件用 computed 派生（canSetStatus）+ Pinia 域 store 保存，
  只读按钮按 computed 禁用，后端为准；e2e-testing-pro：muse-9e2.mjs 按关键旅程方法写（独立上下文、API 播种、
  角色定位、条件等待、失败截图），不改写现有 .mjs 框架。
- 9E-2 已做：ReviewComment 加 version 列（实体 + H2/MySQL V12 迁移），发表时按文档版本打戳，
  feed 返 version；Comments.vue 当前版在前、旧版分隔线 + v{n} 徽标；ReviewWorkspace 审阅页加状态控件
  （审批人可直接退回修改/审核通过，走 store 保存）；后端 ReviewVersion9ETest 1/1 通过；
  前端 build + test:unit 通过。待：muse-9e2.mjs 浏览器验收、全量回归、打包。

## 2026-12-24 Muse D3：9E-2 已交付（仅 VM，未同步 Mac）

- 交付：MUSE-9E-2-RETURN.zip（SHA256 见本条目后补行）。基线依赖：基于 9E-1 交付后状态
  （MUSE-9E-1-RETURN.zip，SHA256 8d4ac41e…11a86），不用 Muse-9E-START.zip 旧基线。
- 改动：后端 ReviewComment.version（实体 + H2/MySQL V12 迁移）、DiscussionService 发表打戳/feed 暴露；
  前端 Comments.vue 当前版在前+旧版分隔+v{n} 徽标、service.ts/useDiscussion.ts 类型、
  ReviewWorkspace 审阅页状态控件（审批人直接退回/通过）、Board/ReadOnlyDocument/App 传 project、
  Version.vue 提交后抑制冗余整空间 PUT；新增 docs/9E-SKILLS.md、ReviewVersion9ETest、muse-9e2.mjs、
  scripts/verify-9e2.sh；FrameIntegrationTest 迁移清单加 V12。
- 验证：ReviewVersion9ETest 1/1；muse-9e2.mjs 6/6（三账号）；前端 build/unit 通过；
  后端 mvn -o test 97 项 91 通过 4 跳过 1 失败 1 错误（两处 9D 已知问题）；
  浏览器全回归零 FAIL（muse-9e1/muse-9b/muse-9c/muse-9d 14/14/muse-9d2 8/8）；
  studio9b 因 VM 无 Chrome 未跑，待 Mac 实机复跑。
- 遗留见包内 KNOWN_ISSUES.md（职责分离、@PreAuthorize、评论戳语义、studio9b）。
- 下一步：10.0 测试修复交付（Mac 复核两包后定）。

## Mac 复核 9E · 2026-12-24
按 9E-1 再 9E-2 合入。隔离 Chrome 两组各 6 项通过，9D 14+8、9C、9B 回归通过，构建及单测通过，Maven 93 通过 4 跳过。证据 Code-Studio/review9e。下一步 docs/10-START.md。注意无版本戳的历史评论目前显示 v1，需改为未知。MySQL V12 未验。

## 2026-12-24 Muse D4：10.0-A 进行中（仅 VM，未同步 Mac）
基线 Muse-10-START.zip（SHA256 644a5f5e53075d03d246d67de0ba6ee617db2c23de920f3eb1687dc08756add5，包内 418/418 OK），副本 ~/workspace/frame-studio-10/，只读基线 frame-studio-10-baseline/。
已修：历史评论无版本戳误显示 v1（Comments.vue 改“版本未知”并归入更早版本区）；提交快照与工作稿标签区分（Version.vue 顶栏“工作稿 vN · 版本历史”、列表“提交快照 vN”、保存说明写明快照/工作稿递增与评论戳语义；评论徽标“工作稿 vN”）。未用版本号减一推断。
新增测试：backend DataSafety10ATest（无戳评论 feed 不补造 version、删镜评论关联、跨团队 403、被移除成员 403）1/1 通过；frontend muse-10a.mjs 5/5（版本标签、断网重试不丢稿、恢复后再次回退、归档只读/恢复+个人空间隔离、账号上下文隔离），截图 docs/muse/screenshots-10a/。
MySQL：VM 无 MySQL/Docker，V12 未在隔离 MySQL 验证（不操作正式库），待 Mac/Codex。
待：后端全量、9B–9E 浏览器回归、打包 MUSE-10-A-RETURN.zip 并同步 Mac（若唤醒），然后直接 10.0-B。
10.0-A 验证汇总：前端 build/unit 通过；后端全量 98 项 92 通过 4 跳过 1 失败（FrameClientTest VM 已知）1 错误（StoryboardImagesTest 外网 502）；浏览器 muse-10a 5/5、9B–9E 回归 73 PASS 0 FAIL（studio9b VM 无 Chrome 跳过，待 Mac）。

## 2026-12-24 Muse D4：10.0-A 已交付并同步 Mac
MUSE-10-A-RETURN.zip（SHA256 f75d06d2749b4227d966f58f8777ed8f383a5b2153eca9d805be28dc09660607，32 文件）已同步 /Users/julian/Code-Studio/ 给 Codex；正式项目未直接改。随后直接 10.0-B，基于 A 交付状态。
## 2026-12-24 Muse D4：10.0-B 完成（仅 VM，待打包同步）
muse-10b.mjs 9/9：三示例项目全流程导出 MP4 重开时长 4.00 秒、音轨参数落库、30 镜约 0.7 秒就绪、三档宽度无溢出、控制台无异常。修复 feed 首载 404 竞态与 390 时间轴标签挤压。设计评审用 Impeccable/Taste/UI UX Pro Max/Emil 原则作清单，未引入 React 生态/新框架、未装第三方仓库。Juice 未接入，待 Julian 登录/费用/API key 确认，试用清单见 FINAL_TEST_REPORT。

## Mac 10.0 RC1 最终复核
A 后 B。Chrome 10A 5/5、10B 9/9、9B–9E 通过。三份导出 MP4 从磁盘解码，1280×720 各 4 秒。浏览器套件启动后将计时器改为等价全局写法，最终 build、unit 与 mvn -o test 通过，98 项 94 通过 4 跳过。见 Code-Studio/review10。MySQL V12、真实 AI、数百镜未验。390 宽密集编号仍有裁切。下一阶段执行 docs/10.1-START.md。

## Mac 10.6 已合入
详见 docs/NIGHT-REVIEW.md，证据 Code-Studio/night/evidence。studio9b 修正操作步骤后单独通过。

## 2026-12-25 Muse 11.1-R 数据安全返修（仅 VM，未同步 Mac 正式项目）
基线 11.1-START + 11.1-A（不含 C 视觉，C 保持预览独立），独立副本
~/workspace/frame-studio-111r/。Codex 返修指令：11.1 暂缓合并，只修 A。
R1 drafts.ts 事务 complete 才确认、abort/error 关连接进兜底、双失败明确
未保存不删旧副本、串行队列+seq 守卫、保存时间=落盘时刻、标签区分
本机草稿已存/服务器已同步/未保存；探针 muse-111r-abort.mjs 红→绿 6/6
（VM Chromium 等价，Mac 用 FRAME_BROWSER_CHANNEL=chrome 复跑）。
R2 恢复复检（账户/空间/权限/归档/已完成/基线/提示后编辑）、无基线旧稿
仅供导出、离线新建可找回、冲突快照、有界重试、旧响应守卫；设计见
docs/muse111r/CONFLICT_STRATEGY.md。
R3 个人空间归档绕过已修（FrameProjectPolicy.checkArchived）、孤立镜头防
500；审计见 BUSINESS_LOGIC_REVIEW.md。
R4 数据库审查见 DATABASE_REVIEW.md；MySQL V12 未真实验证（给演练步骤）。
验证：T01-T20 见 docs/muse111r/TEST_REPORT.md；浏览器 muse-111r/111/
9b/9c/9d/9d2/9e1/9e2/10a/10b/studio9b 全过；build/unit 过；mvn 全量
100 项 94 过 4 跳 1 失败 1 错误（已知基线）。交付 R1-R4 + FINAL 包同步
Mac Code-Studio 待 Codex 检查，未发消息、未改正式库/视觉。
