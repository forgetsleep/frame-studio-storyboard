# 9E 测试报告（Muse VM，隔离实例）

环境：Temurin JDK 21、Maven 3.9.9（离线 ~/.m2，需 -Dmaven.repo.local）、Node 24、
Playwright Chromium（chromium-1208）。后端隔离 18959（内存 H2、临时上传目录、classpath 启动主类，
离线缺 spring-boot repackage 插件，mvn package 在该步失败，见 9D 同款问题）、前端生产构建 vite preview 5270。
未连接 5200/18950，未写正式库。

## 9E-1

基线：Muse-9E-START.zip（SHA256 2e740d581099b9b0e892d91057cb86f1b2732455f36de0a6620c832bdfaa6c79，
包内 SHA256SUMS 404/404 OK）。

### 新增测试

- 后端 `TeamPermissions9ETest` 5 项：归档只读（含子项目继承、负责人亦受限、恢复后可编辑）、
  已完成文档保护（编辑/负责人直接改 403、审批转回、版本恢复须审批且自动备份）、
  被移除成员与只读成员不可写、过期 revision 409 且服务端内容不变。5/5 通过。
- 浏览器 `frontend/tests/muse-9e1.mjs` 6 项：E1 只读/编辑者打开 0 镜不写入、
  E2 双上下文 409 保稿、E3 画布保存失败回滚且重试只加一次、E4 撤销重做含状态、
  E5 归档直达只读、E6 个人空间不受影响。6/6 通过（脚本 scripts/verify-9e1.sh）。

### 回归

- 前端 `npm run build`、`npm run test:unit` 通过。
- 后端 `mvn -o test` 全量 96 项：90 通过、4 跳过、1 失败、1 错误。
  失败 `FrameClientTest.vueClientAgainstSpringSecurity`（expected 0 was 1）与错误
  `StoryboardImagesTest.localTransport`（外网 Google 502）均为 9D 基线已知问题，与 9E-1 改动无关；
  其余 90 项含新增 `TeamPermissions9ETest` 5 项全部通过。
- 浏览器回归（scripts/verify-9e-regress.sh，隔离实例）：
  muse-9e1 6/6、muse-9b M1 通过、muse-9c 3/3、muse-9d 14/14、muse-9d2 8/8。
  studio9b 未在 VM 运行：其启动硬编码 `channel: "chrome"`，VM 无 Google Chrome，
  属既有环境限制，请 Mac 实机复跑。

## 9E-2

（待 9E-1 交付后填写。）

## 9E-2 版本管理与团队审片（进行中）

### 版本戳语义（注意）

评论的 version 戳 = 发表时 live 文档的版本号，与快照名差一位是设计一致的：
提交 v1（快照 v1）后文档变为 v2，此后发表的意见打 v2；提交 v2 后文档变为 v3，此后意见打 v3。
审阅页按文档版本分组：当前版在前，旧版在“以下为更早版本的意见”分隔线后，各带 v{n} 徽标。
恢复不改动评论：评论独立保存，不随快照回滚。

### 后端

- `ReviewVersion9ETest` 1/1 通过：v1/v2 评论版本戳区分、时间点评论 1.5s 合法 / 99s 拒绝、
  排序后评论跟镜头 id、审批人解决 v1 意见、恢复 v1 后意见仍在（版本戳不变）、回复打当前版本戳。

### 浏览器

- `frontend/tests/muse-9e2.mjs` **6/6 通过**（scripts/verify-9e2.sh，隔离实例，三账号）：
  E1 建组分工、E2 提交第一版、E3 审阅定位提意见、E4 退回修改→提交第二版→处理意见→审核通过、
  E5 历史恢复与排序、E6 个人空间不强制审批。
- 验收中修掉两个真问题：① 版本提交/恢复后 `Object.assign` 触发 store 深监听，450ms 后多发一次
  整空间 PUT（推高 revision，可 409 撞掉协作者）——`Version.vue` 提交后 `suppressNextSave()` 抑制，
  版本接口已落库；② 审阅页无状态入口，审批人无法退回/通过——`ReviewWorkspace` 加审阅状态控件
  （`maySetStatus` computed 门控，走 Pinia store 保存）。

### 回归

- 前端 `npm run build`、`npm run test:unit` 通过。
- 后端 `mvn -o test` 全量 97 项：91 通过、4 跳过、1 失败、1 错误。失败
  `FrameClientTest.vueClientAgainstSpringSecurity` 与错误 `StoryboardImagesTest.localTransport`
  均为 9D 基线已知问题（VM 环境 / 外网 Google 502），与 9E-2 改动无关；其余含新增
  `ReviewVersion9ETest` 全部通过。注意：新增 `version` 列后 `FrameIntegrationTest` 的硬编码
  迁移清单须同步加 V12（已加，复跑通过），否则 validate 模式报缺列。
- 浏览器全回归（scripts/verify-9e-regress.sh，隔离实例）：muse-9e2 6/6、muse-9e1 6/6、
  muse-9b M1 通过、muse-9c 3/3、muse-9d 14/14、muse-9d2 8/8，零 FAIL。
  studio9b 仍因 VM 无 Google Chrome 无法启动（硬编码 channel chrome），待 Mac 实机复跑。

## Mac 复核 9E · 2026-12-24
按 9E-1 再 9E-2 合入。隔离 Chrome 两组各 6 项通过，9D 14+8、9C、9B 回归通过，构建及单测通过，Maven 93 通过 4 跳过。证据 Code-Studio/review9e。下一步 docs/10-START.md。注意无版本戳的历史评论目前显示 v1，需改为未知。MySQL V12 未验。
