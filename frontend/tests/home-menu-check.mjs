// 首页/项目页视觉回归检查（2026-12-27 Julian 实机批评后新增）
// 跑法：cd frontend && node tests/home-menu-check.mjs
// 可选浏览器实测：HOME_CHECK_URL=http://127.0.0.1:5270/ node tests/home-menu-check.mjs
// 断言：菜单项字号写死 ≤15px、说明 13px、无白底白字、星标只在项目页标题旁。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const app = readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");
const hub = readFileSync(new URL("../src/components/workspace/StudioHub.vue", import.meta.url), "utf8");
const team = readFileSync(new URL("../src/components/workspace/TeamStart.vue", import.meta.url), "utf8");

// 1) 星标唯一入口：模板里 toggleStar 只出现一次（标题旁），侧栏/卡片无星标按钮
assert.equal((app.match(/@click="toggleStar\(/g) || []).length, 1, "App.vue toggleStar 入口必须只有标题旁一个");
assert.ok(!app.includes("hp-unstar"), "侧栏星标行不应有取消星标按钮");
assert.ok(!hub.includes("starBtn") && !hub.includes("toggleStar"), "项目卡不应有星标按钮");

// 2) 菜单字号/颜色写死，不继承标题 28px
for (const [name, re] of [
  ["菜单项 15px", /\.hp-shareMenu button,\.hp-newMenu button\{[^}]*font-size:15px/],
  ["菜单说明 13px", /\.hp-shareMenu button small,\.hp-newMenu button small\{[^}]*font-size:13px/],
  ["菜单项颜色写死", /\.hp-shareMenu button,\.hp-newMenu button\{[^}]*color:#242423/],
  ["菜单白底", /\.hp-shareMenu,\.hp-newMenu\{[^}]*background:#fff/],
  ["顶栏按钮 15px", /\.homeLayout \.top \.soft,\.homeLayout \.top \.black\{font-size:15px\}/],
  ["对话框按钮 15px", /\.dialog button\{font-size:15px;color:#242423\}/],
]) assert.match(app, re, name + " 未写死");

// 3) 无白底白字：菜单/对话框按钮不得 color:#fff 配白底（.black 深底白字除外，单独断言）
assert.match(app, /\.dialog button\.black\{color:#fff\}/, "深色主按钮应白字");
assert.ok(!/\.hp-shareMenu button\{[^}]*color:#fff/.test(app), "菜单项白底白字");

// 4) StudioHub 卡片/工具栏字号写死
for (const re of [/\.capsules button\{font-size:14px/, /\.switch button\{font-size:14px/, /\.tabs button\{font-size:15px/, /\.listRow\{font-size:14px/, /\.infoGo\{font-size:14px;color:#fff\}/])
  assert.match(hub, re, "StudioHub 字号未写死: " + re);

console.log("home-menu static checks PASS");

// 5) 可选：浏览器实测 computed 字号与颜色
const url = process.env.HOME_CHECK_URL;
if (url) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const page = await browser.newPage({ viewport: { width: 1366, height: 880 } });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  const bad = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll(".hp-shareMenu button,.hp-newMenu button,.popup button")) {
      const cs = getComputedStyle(el);
      if (parseFloat(cs.fontSize) > 15) out.push(el.textContent.trim().slice(0, 20) + " " + cs.fontSize);
      if (cs.color === "rgb(255, 255, 255)" && cs.backgroundColor === "rgb(255, 255, 255)") out.push(el.textContent.trim() + " 白底白字");
    }
    return out;
  });
  await browser.close();
  assert.deepEqual(bad, [], "菜单实测不合格: " + bad.join("; "));
  console.log("home-menu browser checks PASS");
}

// 6) 看板拖拽防回归（2026-12-27）：Pointer 拖拽跟手/列高亮/松手保存/键盘改状态，不得退回原生 draggable
for (const [name, re] of [
  ["Pointer 按下", /@pointerdown="onCardPointerDown/],
  ["跟手幽灵", /dragGhost/],
  ["目标列高亮", /:class="\{ over: dragOver === s \}"/],
  ["松手保存", /if \(dragOver\.value\) dropOn\(dragOver\.value\)/],
  ["键盘左右改状态", /ArrowRight/],
  ["拖动抑制点击", /suppressClick/],
]) assert.match(hub, re, "看板拖拽缺失: " + name);
assert.ok(!hub.includes('draggable="true"'), "不得退回原生 HTML5 draggable");
console.log("board drag static checks PASS");

// 7) 项目页看板拖拽防回归（App.vue）：Pointer 拖拽/列高亮/松手保存/键盘
for (const [name, re] of [
  ["App Pointer 按下", /@pointerdown="onBoardPointerDown/],
  ["App 跟手幽灵", /boardGhost/],
  ["App 列高亮", /boardDragOver === s/],
  ["App 松手保存", /boardDrop\(boardDragOver\.value/],
  ["App 键盘改状态", /onBoardKey/],
]) assert.match(app, re, "项目页看板拖拽缺失: " + name);
console.log("project board drag static checks PASS");

// 8) 看板卡选区/封面防回归（2026-12-27 Julian 截图：拖动选文字、团队封面裁成一条）
// 根因曾是拖拽 CSS 追加在 </style> 之后从未生效——断言文件以 </style> 结尾且关键规则在 style 内
for (const [name, src] of [["App.vue", app], ["StudioHub.vue", hub], ["TeamStart.vue", team]])
  assert.ok(src.trimEnd().endsWith("</style>"), name + " 有 CSS 在 </style> 之后，不会生效");
for (const [name, src, re] of [
  ["App laneCard 不选文字", app, /\.docs\.view1 article\.laneCard\{[^}]*user-select:none;-webkit-user-select:none/],
  ["App laneCard 子元素不选", app, /\.docs\.view1 article\.laneCard \*\{user-select:none/],
  ["App 封面图不可拖", app, /<img draggable="false"[^>]*:src="src\(cover\(a\)\)"/],
  ["App pointerdown preventDefault", app, /onBoardPointerDown[\s\S]*?e\.preventDefault\(\); window\.getSelection\(\)\?\.removeAllRanges\(\)/],
  ["Hub laneCard 不选文字", hub, /\.laneCard\{[^}]*user-select:none;-webkit-user-select:none/],
  ["Hub laneCard 子元素不选", hub, /\.laneCard \*\{user-select:none/],
  ["Hub pointerdown preventDefault", hub, /onCardPointerDown[\s\S]*?e\.preventDefault\(\); window\.getSelection\(\)\?\.removeAllRanges\(\)/],
  ["Hub 看板封面 16/9", hub, /\.lane article img\{width:100%;aspect-ratio:16\/9/],
]) assert.match(src, re, name + " 缺失");
console.log("board card selection/cover static checks PASS");

// 9) 团队管理只做分工（2026-12-27 Julian）：无任务详情入口，点卡跳项目页，退回就地弹窗
assert.ok(!team.includes("TeamTaskDetail"), "团队管理不应再引用任务详情组件");
assert.ok(!team.includes("openDetail"), "团队管理不应有详情入口");
assert.match(team, /router\.push\("\/project\/" \+ p\.id\)/, "点卡应跳对应项目页");
assert.match(team, /retakeOpen/, "退回应在抽屉内必填意见");
assert.match(team, /编辑与审阅点镜头行进项目页/, "界面应明示编辑审阅在项目页");
console.log("team division-only checks PASS");

// 10) 行内邀请（2026-12-27 Julian 验收原型含受限成员）：替代大弹窗，按钮对比度，受限未接通明示
const members = readFileSync(new URL("../src/TeamMembers.vue", import.meta.url), "utf8");
assert.ok(members.trimEnd().endsWith("</style>"), "TeamMembers.vue 有 CSS 在 </style> 之后");
for (const [name, re] of [
  ["行内邀请区", /class="inviteBox"/],
  ["邮箱输入", /v-model\.trim="inviteEmail"/],
  ["角色胶囊", /class="rolePill"/],
  ["所有者禁用", /<button type="button" disabled>\s*<span>所有者<\/span>/],
  ["受限成员选项", /pickRole\('RESTRICTED'\)/],
  ["受限项目多选", /v-if="inviteRole === 'RESTRICTED'"/],
  ["受限未接通明示", /后端尚未支持此角色与项目级访问，暂不能发出受限邀请/],
  ["受限不真发", /inviteRole\.value !== "RESTRICTED"/],
  ["邀请按钮黑底白字", /\.members \.inviteBtn\{[^}]*background:#242423;color:#fff;font-size:15px/],
  ["邮箱合法才亮", /const canInvite = computed/],
  ["IME 安全回车", /if \(e\.isComposing\) return;/],
  ["岗位胶囊", /class="jobChip"/],
  ["职责表受限列", /<th>受限成员<\/th>/],
  ["待接受重发", /重新生成链接（重发）/],
  ["待接受撤销", /撤销邀请/],
]) assert.match(members, re, "行内邀请缺失: " + name);
assert.ok(!members.includes("dialog = '邀请成员'"), "成员页不应再打开邀请大弹窗");
console.log("team invite inline checks PASS");

// 11) 邀请角色菜单不超框（2026-12-27 Julian 截图：菜单项说明与勾选溢出边框）
for (const [name, re] of [
  ["角色菜单钳制视口", /\.roleMenu\{[^}]*box-sizing:border-box;width:min\(340px,calc\(100vw - 96px\)\);max-width:calc\(100vw - 96px\)/],
  ["角色菜单项盒模型", /\.roleMenu button\{[^}]*box-sizing:border-box;width:100%;min-width:0/],
  ["角色名不换行", /\.roleMenu button span\{flex:none;white-space:nowrap/],
  ["角色说明可换行收缩", /\.roleMenu button small\{flex:1;min-width:0;white-space:normal;overflow-wrap:anywhere/],
  ["角色菜单项不继承 nowrap", /\.roleMenu button\{white-space:normal;display:flex/],
  ["勾选图标不溢出", /\.roleMenu button>svg\{flex:none;margin-left:auto/],
  ["成员菜单钳制视口", /\.member-menu \{[^}]*box-sizing: border-box;[^}]*max-width: calc\(100vw - 96px\)/],
  ["成员菜单项可换行", /\.member-menu button \{[^}]*box-sizing: border-box;[^}]*white-space: normal;/],
  ["岗位胶囊不超框", /\.jobChip\{box-sizing:border-box;max-width:100%;white-space:normal;overflow-wrap:anywhere/],
]) assert.match(members, re, "菜单超框修复缺失: " + name);
console.log("team invite menu bounds checks PASS");

// 12) 团队页签不吸顶（2026-12-27 Julian：滚动时压住邀请区，不要 sticky）
// 根因：全局 style.css .tabs{position:sticky} 漏入 TeamManage，scoped 未覆盖 position
const manage = readFileSync(new URL("../src/TeamManage.vue", import.meta.url), "utf8");
assert.match(manage, /\.tabs \{ position: static; top: auto; z-index: auto;/, "团队页签必须取消吸顶");
assert.ok(!/\.tabs \{[^}]*position:\s*sticky/.test(manage), "团队页签不得 sticky");
console.log("team tabs non-sticky checks PASS");

// 13) 暂不收费不控席位（2026-12-27 Julian）：成员页无席位/计费文案，只留成员数与待接受数
assert.ok(!members.includes("席位") && !members.includes("计费"), "成员页不得有席位/计费文案");
assert.match(members, /\{\{ roster\.length \}\} 位成员 · 待接受 \{\{ outstanding\.length \}\}/, "应显示简单成员数与待接受数");
console.log("team no-seat-copy checks PASS");

// 14) 团队页无重复标题区（2026-12-27 Julian：顶部已有面包屑，下方重复面包屑/大标题/说明删除）
assert.ok(!manage.includes('class="crumb"') && !manage.includes("<h1>") && !manage.includes('class="sub"'), "团队页不得重复标题区");
assert.match(manage, /role="tablist" aria-label="团队页签"/, "页签应直接跟上");
console.log("team no-duplicate-header checks PASS");

// 15) 成员搜索页签工具栏（2026-12-27 Julian 验收原型）：一行搜索胶囊+分段页签滑块
for (const [name, re] of [
  ["一行工具栏", /class="memberToolbar"/],
  ["搜索胶囊", /class="memberSearch"/],
  ["搜索占位", /placeholder="搜索成员姓名或邮箱"/],
  ["清除搜索", /class="memberClear" :class="\{ show: query \}" aria-label="清除搜索"/],
  ["结果计数", /class="memberResultCount" aria-live="polite"/],
  ["页签 tablist", /class="memberTabs" v-if="manager" role="tablist" aria-label="成员列表"/],
  ["黑色滑块", /\.memberTabThumb\{[^}]*background:#242423/],
  ["滑块滑动", /\.memberTabThumb\.right\{transform:translateX\(100%\)\}/],
  ["计数徽标", /class="memberBadge"/],
  ["选中白字", /\.memberTab\[aria-selected="true"\]\{color:#fff;font-weight:600\}/],
  ["focus 光环", /\.memberSearch:focus-within input\{border-color:#315bdb;box-shadow:0 0 0 4px rgba\(49,91,219,\.14\)\}/],
  ["空状态", /class="memberEmpty"/],
  ["搜索过滤两页签", /\.filter\(\(m\) => m\.pending === waiting\.value\)[\s\S]*?includes\(query\.value\.toLowerCase\(\)\)/],
]) assert.match(members, re, "成员工具栏缺失: " + name);
assert.ok(!members.includes('placeholder="搜索成员"'), "旧搜索框应已替换");
console.log("member search tabs toolbar checks PASS");

// 16) Kitsu 矩阵分工（2026-12-27 Julian 验收）：团队管理删看板，矩阵默认+待办，权限三档
assert.ok(!team.includes("view === 'board'") && !team.includes('view === "board"'), "团队管理不得有看板视图");
assert.ok(!team.includes(">看板</button>"), "团队管理不得有看板页签");
for (const [name, re] of [
  ["矩阵默认", /const view = ref<"matrix" \| "todo">\("matrix"\)/],
  ["项目进度在首页看板", /项目进度在首页看板看，团队管理只分派任务/],
  ["镜头工种矩阵", /aria-label="镜头工种分工矩阵"/],
  ["四工种", /script[\s\S]*board[\s\S]*voice[\s\S]*preview/],
  ["五色状态", /unassigned[\s\S]*doing[\s\S]*review[\s\S]*retake[\s\S]*done/],
  ["接后端任务接口", /api<\{ role: Role; tasks: ShotTask\[\] \}>\("\/frame\/shot-tasks"\)/],
  ["批量分派接口", /"\/frame\/shot-tasks\/batch"/],
  ["保存失败不伪装", /未生效/],
  ["退回必填", /:disabled="!retakeText\.trim\(\) \|\| busy"/],
  ["成员不分派说明", /分派只有所有者和管理员/],
  ["管理员不能批准", /只有所有者能批准/],
  ["受限未接通明示", /受限成员角色后端尚未接通/],
]) assert.match(team, re, "Kitsu 矩阵缺失: " + name);
console.log("team kitsu matrix checks PASS");

// 17) 团队版 Figma 版本历史（2026-12-27 Julian 授权整合）
// 方案2：入口顶栏右侧、面板 in-flow 占右侧固定宽、网格让位不遮挡；窄屏全宽覆盖。
const drawer = readFileSync(new URL("../src/TeamVersionHistory.vue", import.meta.url), "utf8");
const drawerBase = drawer.split("@media (max-width: 640px)")[0];
assert.ok(!/\.tv-drawer \{[^}]*position: fixed/.test(drawerBase), "面板不得 fixed 浮层遮挡网格");
assert.ok(drawer.includes("flex: none"), "面板 in-flow 占位");
assert.ok(drawer.includes("width: 380px"), "面板固定宽 380px");
assert.ok(drawer.includes("@media (max-width: 640px)"), "窄屏全宽覆盖");
assert.ok(drawer.includes("prefers-reduced-motion"), "reduced-motion 支持");
assert.ok(drawer.includes("#315bdb"), "品牌蓝 #315bdb");
for (const label of ["全部", "只看里程碑", "只看已批准", "按成员筛选"])
  assert.ok(drawer.includes(label), "时间线筛选缺：" + label);
assert.ok(drawer.includes("自动检查点"), "检查点按天折叠组");
assert.ok(drawer.includes("保存到版本历史"), "保存到版本历史入口");
assert.ok(drawer.includes("批准前检查单"), "批准前检查单弹窗");
assert.ok(drawer.includes("退回意见（必填）"), "退回必填意见");
assert.ok(drawer.includes("评论跨版"), "评论跨版区");
assert.ok(drawer.includes("来自 v"), "跨版评论标来源版本");
assert.ok(drawer.includes("resolvedInVersion"), "解决记录 resolvedInVersion");
assert.ok(
  drawer.includes("width: min(230px, calc(94vw - 48px))"),
  "节点菜单不超框",
);
assert.ok(drawer.includes("width: min(460px, 94vw)"), "弹窗不超框");
const fontSizes = [...drawer.matchAll(/font-size:\s*(\d+)px/g)].map((m) =>
  Number(m[1]),
);
assert.ok(fontSizes.length > 0, "抽屉应写死字号");
assert.deepEqual(
  [...new Set(fontSizes)].sort((a, b) => a - b),
  [13, 15],
  "抽屉字号只允许写死 15/13，实际：" + [...new Set(fontSizes)].join(","),
);
console.log("team version drawer checks PASS");

// 权限与契约：批准仅 OWNER，恢复/删除/改名 OWNER+ADMIN，接口路径与后端契约一致。
const teamVersion = readFileSync(new URL("../src/teamVersion.ts", import.meta.url), "utf8");
assert.ok(
  teamVersion.includes("批准仅所有者（OWNER）可操作"),
  "批准仅 OWNER 文案",
);
assert.ok(
  teamVersion.includes("恢复、删除与改名仅所有者/管理员可操作"),
  "恢复/删除/改名 OWNER+ADMIN 文案",
);
assert.match(teamVersion, /canApprove = \(role\?: Role\) => role === "OWNER"/);
assert.match(
  teamVersion,
  /canManage = \(role\?: Role\) =>\s*role === "OWNER" \|\| role === "ADMIN"/,
);
for (const path of [
  "/timeline",
  "/milestones",
  "/approve",
  "/return",
  "/submit",
  "/info",
  "/restore-node",
  "/promote",
  "/copy-node",
  "/links",
  "/frame/shot-tasks?docId=",
])
  assert.ok(drawer.includes(path), "接口路径缺：" + path);
assert.ok(drawer.includes("commenting: true"), "分享链接允许评论");
assert.ok(drawer.includes("approval: false"), "分享链接不允许审批");
assert.ok(drawer.includes('"#/guest/"'), "分享链接拼 guest ticket");
assert.ok(drawer.includes("演示模式"), "demo 模式明示");
console.log("team version permission/contract checks PASS");

// Version 入口与自动检查点；Board 只读预览黄条。
const version = readFileSync(new URL("../src/Version.vue", import.meta.url), "utf8");
assert.ok(version.includes("版本历史 · v{{ doc.version }}"), "团队胶囊文案");
assert.ok(version.includes('emit("teamToggle")'), "团队入口 toggle 面板");
assert.ok(!version.includes("<TeamVersionHistory"), "面板由 Board in-flow 渲染，不在入口组件内浮层");
assert.ok(
  version.includes("15 * 60 * 1000"),
  "自动检查点每 15 分钟",
);
assert.ok(
  version.includes("collaborative.value || disabled || muted.value[kind]"),
  "团队模式不触发建版提醒",
);
const board = readFileSync(new URL("../src/Board.vue", import.meta.url), "utf8");
assert.ok(board.includes("正在查看旧版本 · 只读"), "旧版本只读黄条");
assert.ok(board.includes("<TeamVersionHistory"), "Board 渲染版本面板");
assert.ok(board.includes('@team-toggle="versionOpen = !versionOpen"'), "入口再点关闭面板");
assert.ok(board.includes('v-if="!collaborative"'), "个人版入口留在标题旁");
assert.ok(
  board.indexOf(':team-open="versionOpen"') > board.indexOf("审阅"),
  "团队入口在顶栏右侧（审阅切换之后）",
);
assert.ok(board.includes("回到当前版本"), "回到当前版本按钮");
assert.ok(board.includes(':doc="previewDoc ?? a"'), "Grid 预览旧版");
assert.ok(
  board.includes(':locked="locked || !!previewDoc"'),
  "预览时 Grid 只读",
);
assert.ok(
  readFileSync(new URL("../src/service.ts", import.meta.url), "utf8").includes("resolvedInVersion?: number"),
  "Feedback.resolvedInVersion",
);
console.log("team version entry/board checks PASS");
