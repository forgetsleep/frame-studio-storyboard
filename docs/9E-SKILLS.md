# 9E 技能落点记录（2026-12-24，Muse）

Julian 点名要装的四个技能如何落到 9E 执行中。只取与项目相符的部分；不相符的写明不取的理由，
不为“用技能”而改架构。

## rbac-designer：角色工程

- 落点：`docs/9E-PERMISSIONS.md`。角色只留四档（负责人/编辑/审阅/非成员），不建企业级角色目录；
  项目成员身份 + 归档/已完成/只读/被移除等状态属性作为第二层条件（RBAC + 属性），最小权限、
  角色生命周期（被移除即收回，`FrameProjectPolicy.removeMember` 清理并 403）。
- 职责分离按现有业务定：现有业务不强制“审批人不能批自己编的稿”，只在矩阵文档中写明现状并交
  Julian / Codex 裁决，不擅自收紧。

## spring-pro：后端权限校验三点

- `@Transactional` 服务层事务边界：已在用。`FrameService`、`FrameVersionService`、`DiscussionService`
  均为类级 `@Transactional`；`FrameProjectPolicy.check` 在服务事务内执行（9E-1 的归档/已完成保护、
  9E-2 的评论打版本戳与恢复自动保存都在同一事务内）。
- `@ControllerAdvice` 统一错误：已在用。`exception/ApiErrors.java`（`@RestControllerAdvice`）统一把
  `ResponseStatusException` 转为状态码 + `{message}`（403/409/400 均一致），校验失败转 400，
  数据完整性冲突转 409。
- DTO 边界校验 + 统一 403/409：控制器边界用 `@Valid`（如 `FrameVersionController.importDraft`、
  `AuthController`、`CollaborationController`）；权限/冲突一律 `ResponseStatusException`
 （403/409）抛出，由 `ApiErrors` 统一响应。
- **不取**：`@PreAuthorize` 方法级授权。现有授权边界是服务层策略
  （`FrameProjectPolicy.check` + `SpaceAccess.require`），在服务方法内按项目/文档/状态逐项校验，
  比注解更贴合“按项目成员身份 + 状态属性”的模型。引入 Spring 方法安全需另开授权机制并写
  自定义求值器，属架构改动，与“不做无关大规模架构重写”冲突，故不 retrofit；如 Codex 决定迁移，
  另立任务。
- **不取**：JWT/OAuth2 迁移、WebFlux 迁移、改登录方式（均与任务无关）。

## vue-pro：前端权限界面

- Composition API + Pinia 域 store：已在用。`useStudio` 为 Pinia 域 store（`store.ts`）；
  9E-2 审阅页状态控件直接调用 `useStudio().touch(doc)` 保存，不新建大 store、不把状态塞进一个 store。
- `computed` 派生只读状态：`Board.vue` 的 `locked`、`ReviewWorkspace.vue` 的 `canSetStatus`、
  `src/api/projectRoles.ts` 的 `rights()`/`maySetStatus()` 均为 computed/纯函数派生；`watch` 只做
  副作用（store 深监听调度保存），不拿 watch 算派生状态。
- 只读成员的按钮/输入按 computed 禁用：状态选项用 `:disabled="!maySetStatus(project, s)"`；
  审阅页状态控件只在 `canSetStatus` 为真时出现。**禁止仅靠前端隐藏防越权**：后端为准，
  伪造请求仍被 `FrameProjectPolicy` 403（`TeamPermissions9ETest` 覆盖编辑/审批越权）。

## e2e-testing-pro：9E 验收方法

- 每测试独立浏览器上下文：`frontend/tests/muse-9e*.mjs` 的 `account()` 为每个账号新建
  Playwright 上下文（cookie/storage 隔离），三账号同跑不串号。
- API 播种数据，不用 UI 反复登录：注册/邀请/建项目/播种分镜全部走 `page.request` API；
  UI 只测旅程本身（编辑、审阅、评论、恢复）。
- 按角色/标签定位：`getByRole` / `getByLabel` / `aria-label` 优先；`muse-9e2.mjs` 的
  失败场景自动截图（`scenario()` catch 内截图）。
- 条件等待不用固定 sleep：以 `waitForFunction` / `locator.waitFor` / `waitSaved`（等“已保存”
  文案）为准；截图前的短暂 settle 除外。
- **不取**：不把现有 `muse-9x.mjs` 验收脚本改写成 Playwright 测试框架——继续用现有 `.mjs`
  验收框架，只照搬方法论。
