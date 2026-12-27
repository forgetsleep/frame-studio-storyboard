> 历史记录。任务路径和执行顺序对应原交付版本（Git 208a74a）。

# BUG_LIST（2026-12-24）

## 本轮发现并已修复（仅 VM）
1. 星标快速连点响应乱序覆盖最终状态。复现：muse-9b.mjs 连点 3 次后服务端状态与预期不符。修复：frontend/src/api/stars.ts 串行队列。验证：muse-9b PASS。
2. 脚本「转为分镜」无预览、每镜固定 3 秒、无来源关联，改脚本不提示受影响镜头。修复：services/scriptSplit.ts + Script.vue 预览/分配/指纹/更新保留画面。

## 已知未修复
1. 后端 FrameClientTest 在 VM 失败（expected 0 was 1，需 Mac 环境复核）；StoryboardImagesTest 需外网 Google 绘图，VM 502。Mac 上 Codex 已报 mvn -o test 87 通过 4 跳过，以 Mac 为准复跑。
2. AI 生成质量/角色一致性未验证（本地 Qwen/ComfyUI 在 Mac，暂缓绘图）。
3. 脚本撤销为会话内栈，刷新后不可撤销（历史版本仍可用）。

## 2026-12-24 Mac 复核 · 9C + M1 已合入，以下为最新状态

前端补丁与交付源码一致。进度文档基线有差异，仅追加新增段落。Codex 修复按序覆盖风险，只有同项目、单行变化、镜头数不变、未锁定且文本、时长及顺序与基线一致时可更新，更新时重新分配时长。其他情况生成独立新版。修复快速撤销和账号草稿隔离，强化隔离测试地址限制。
Mac npm run build、test:unit 通过。mvn -o test 91 项，87 通过、4 跳过。临时 H2 18959 + 5270，Chrome 实测 muse-9b、muse-9c、studio9b 均通过，包含删行保护、立即撤销、镜头 ID 及版本记录。证据在 Mac Code-Studio/review9c/screens 和 browser.log、mvn.log。未验证真实模型生成、MySQL、跨设备恢复或完整离线场景。未改后端和正式库。
下一步按 docs/9D-START.md 执行，Muse 主开发，Codex 审查合并。旧 M1 任务和仅 VM 状态已过期。

## 9E-1 本轮发现并已修复（仅 VM）

1. 归档项目可写：后端策略对归档项目无限制，编辑/负责人均可改归档项目下文档与项目元数据，
   前端直达编辑页亦挂载可编辑分镜板。修复：FrameProjectPolicy 归档只读（含祖先继承，对所有人含管理员生效，
   仅允许恢复归档）；App.vue 归档进只读视图。验证：TeamPermissions9ETest、muse-9e1 E5。
2. 已完成文档可直接改：负责人/管理员绕过策略早返，可直接改已完成文档正文；编辑可绕过审批把已完成
   文档恢复为制作中。修复：归档/已完成保护前移到管理员早返之前，离开已完成须审批。验证：同上。
3. 版本快照缺 version 字段：无 version 字段的旧文档做快照后，恢复校验 `0 != source` 误报 409。
   修复：FrameVersionService 快照补 version 字段，校验缺失时默认取行版本号。验证：TeamPermissions9ETest 版本恢复用例。
4. 只读/编辑者打开 0 镜文档产生写入：Board 0 镜 watcher 补空镜并 touch，经深监听触发 PUT。
   修复：补空镜仅本地占位，store 深监听抑制当次保存（有其他未保存修改时仍正常保存）。
   验证：muse-9e1 E1（PUT 计数为 0、服务端 revision 不变）。
5. 画布保存失败重复建修订：CanvasEditor 先本地追加修订再等服务端确认，失败重试又追加一个新修订。
   修复：失败回滚本次追加（修订、scenes/sources、rev），未改动时重复点击不建新修订。验证：muse-9e1 E3。
6. 撤销不含状态：撤销快照只存镜头，状态变更后撤销出镜头回退、状态未回退的错乱。
   修复：快照含镜头、状态与选中镜，状态切换进撤销栈，版本恢复同步状态基线。验证：muse-9e1 E4。

## 9E-1 已知未修复（交 Codex 裁决 / 9E-2 处理）

1. studio9b.mjs 硬编码 `channel: "chrome"`，VM 无 Google Chrome 未跑，待 Mac 实机复跑。
2. 纯审批人（非参与者）把已完成文档直接转回制作中仍被主循环拒绝（须编辑权限），
   退回应走“要求修改”；如需放行纯审批人直接转回，请 Codex 裁决。
3. 审阅评论无版本戳：评论只按文档+镜头关联，新旧版本意见会混在一起；9E-2 处理。
4. SPA 内跳转不刷新工作空间 revision/归档态：跨页协作需整页刷新或点“刷新查看”；
   测试侧已处理，产品侧是否加自动刷新请 Codex 裁决。
5. mvn package 离线缺 spring-boot repackage 插件（9D 已知），隔离验证用 classpath 启动主类。

## 9E-2 本轮发现并已修复（仅 VM）

1. 审阅评论无版本戳，新旧版本意见混淆。修复：`ReviewComment.version`（发表时文档版本）+
   V12 迁移（H2/MySQL）+ feed 暴露；前端当前版在前、旧版分隔线与 v{n} 徽标。
   验证：ReviewVersion9ETest、muse-9e2 E3/E4/E5。
2. 审批人在 UI 上无状态入口（只读审阅页不能退回/通过，后端却允许）。修复：
   `ReviewWorkspace` 加审阅状态控件（`maySetStatus` computed 门控，走 Pinia store 保存，
   后端为准）。验证：muse-9e2 E4。
3. 版本提交/恢复后多发一次整空间 PUT：`Object.assign(doc, draft)` 触发 store 深监听，
   450ms 后冗余 PUT 推高 revision，可 409 撞掉协作者的下一次保存。修复：
   `Version.vue` 正式路径提交后 `suppressNextSave()`（版本接口已落库）。验证：muse-9e2 E5。
4. 新增 `version` 列后 `FrameIntegrationTest` 的硬编码迁移清单（V1..V11）缺 V12，
   validate 模式报缺列。修复：清单加 V12。验证：复跑通过。

## 9E-2 已知未修复（交 Codex 裁决）

1. 职责分离不强制：审批人可批自己编的稿（现有业务），是否收紧见 docs/9E-PERMISSIONS.md。
2. `@PreAuthorize` 不 retrofit：授权边界是服务层策略，理由见 docs/9E-SKILLS.md。
3. studio9b.mjs 硬编码 `channel: "chrome"`，VM 无 Google Chrome 未跑，待 Mac 实机复跑（9E-1 遗留）。
4. 评论版本戳与快照名差一位（提交 v1 后意见打 v2）为设计一致语义，见 docs/9E-TEST-REPORT.md；
   如用户心智更认快照名，请 Codex 裁决是否改戳源。

## 11.1-R 本轮发现并已修复（仅 VM）
1. IDB put 成功后事务 abort 仍报本机已保存且无记录（Codex 探针）。修复：
   事务 complete 才确认，abort/error 进 localStorage 兜底并回读，双失败
   failed 且保留旧副本，串行队列+seq 守卫。
2. legacy 旧稿伪造基线可静默覆盖；离线新建文档找不回；恢复提示后编辑可被
   旧稿覆盖。修复：可信基线记录+恢复全量复检，无基线仅供导出。
3. 个人空间归档只读可直连 API 绕过。修复：checkArchived 个人空间同样执行。
4. 孤立镜头让整空间读取/policy NPE 500。修复：跳过下发/校验，行保留。
5. 「本机已保存」含已保存子串，断网/冲突误读；恢复横条拦截画布点击。
   修复：改「本机草稿已存」；横条 pointer-events:none、按钮 auto。
