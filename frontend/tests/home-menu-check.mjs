// 首页/项目页视觉回归检查（2026-12-27 Julian 实机批评后新增）
// 跑法：cd frontend && node tests/home-menu-check.mjs
// 可选浏览器实测：HOME_CHECK_URL=http://127.0.0.1:5270/ node tests/home-menu-check.mjs
// 断言：菜单项字号写死 ≤15px、说明 13px、无白底白字、星标只在项目页标题旁。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const app = readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");
const hub = readFileSync(new URL("../src/components/workspace/StudioHub.vue", import.meta.url), "utf8");
const team = readFileSync(new URL("../src/components/workspace/TeamStart.vue", import.meta.url), "utf8");

// 1) 星标入口（2026-12-28 Julian 改定，推翻只在标题旁）：标题旁 + 项目架/合集封面右上，侧栏行仍无按钮
assert.equal((app.match(/@click="toggleStar\(/g) || []).length, 1, "App.vue toggleStar 标题旁一个");
assert.ok(!app.includes("hp-unstar"), "侧栏星标行不应有取消星标按钮");
assert.ok((hub.match(/coverStar/g) || []).length >= 4, "项目架与合集封面右上星标");
assert.ok(hub.includes("toggleStar(c.p)") && hub.includes("toggleStar(projectOf(d.parent)!)"), "封面星标接真实 toggleStar");
assert.ok(/\.coverStar\{[^}]*right:10px;top:10px/.test(hub), "星标在封面右上角");
assert.ok(/\.coverStar\.on/.test(hub), "已星标常显");
// 1b) 审计范围无原生 select（首页/合集/项目页/创建编辑对话框，2026-12-28 全换 DesignSelect）
assert.ok(!app.includes("<select"), "App.vue 不得残留原生 select");
assert.ok(!hub.includes("<select"), "StudioHub 不得残留原生 select");
const designSelect = readFileSync(new URL("../src/components/ui/DesignSelect.vue", import.meta.url), "utf8");
assert.ok(designSelect.includes("rgba(255,255,255,.94)") && designSelect.includes("backdrop-filter:blur(14px)"), "浅色玻璃菜单");
assert.ok(designSelect.includes("dsDot") && designSelect.includes("multiple"), "状态色点与多选");
assert.deepEqual([...new Set([...designSelect.matchAll(/font-size:(\d+)px/g)].map((m) => Number(m[1])))].sort((a,b)=>a-b), [12, 14], "DesignSelect 字号写死 12/14");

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
assert.match(team, /retakeDocId/, "打回应就地必填意见");
assert.match(team, /点文档行进项目页编辑与审阅/, "界面应明示编辑审阅在项目页");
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

// 16) 小团队分工（2026-12-27 Julian 授权大胆删除）：文档一行，无镜头级界面引用
assert.ok(!team.includes("view === 'board'") && !team.includes('view === "board"'), "团队管理不得有看板视图");
assert.ok(!team.includes(">看板</button>"), "团队管理不得有看板页签");
for (const banned of ["矩阵", "批量", "工种", "工作量", "shot-tasks", "ShotTask", "batchAssign", "selected.value", "batchCells"])
  assert.ok(!team.includes(banned), "小团队分工界面不得再引用: " + banned);
for (const [name, re] of [
  ["分工默认视图", /const view = ref<"docs" \| "todo" \| "notice">\("docs"\)/],
  ["文档一行", /class="docRow"/],
  ["真实镜头缩略图", /thumbOf\(d\)[\s\S]*?:src="src\(thumbOf\(d\)\)"/],
  ["镜头数", /\{\{ d\.shots\.length \}\} 镜头/],
  ["负责人头像换人", /toggleMenu\(d, 'owner'\)/],
  ["审阅人头像换人", /toggleMenu\(d, 'reviewer'\)/],
  ["头像带职位", /titleOf\(assignOf\(d\)\.owner\)/],
  ["状态待开始", /assignOf\(d\)\.owner \? "待开始" : "待分派"/],
  ["状态待审阅已打回", /"审阅中" \? "待审阅"[\s\S]*"要求修改" \? "已打回"/],
  ["提交通过打回动作", /label: "提交审阅"[\s\S]*label: "通过"[\s\S]*label: "打回"/],
  ["打回必填", /:disabled="!retakeText\.trim\(\) \|\| busyIds\.has\(d\.id\)"/],
  ["截止 DatePicker", /<DatePicker :model-value="assignOf\(d\)\.due"/],
  ["评论数", /commentCount\(d\)/],
  ["接文档级接口", /"\/frame\/doc-tasks", "PUT"/],
  ["保存失败不伪装", /本次修改未生效/],
  ["成员不分派说明", /分派只有所有者和管理员能做/],
  ["管理员不能通过", /不能通过——只有所有者能通过/],
  ["待办三组", /label: "被打回"[\s\S]*label: "待我审阅"[\s\S]*label: "我的任务"/],
  ["通知保留", /"\/frame\/inbox"/],
  ["字号写死标题", /\.docText strong \{ font-size: 15px; color: #242423;/],
  ["字号写死元信息", /\.docText small \{ font-size: 13px; color: #5f5f58;/],
  ["主按钮白字蓝底", /\.btn\.pri \{ background: #315bdb; border-color: #315bdb; color: #fff;/],
  ["窄屏堆叠", /@media \(max-width: 640px\)[\s\S]*\.docRow \{ grid-template-columns: minmax\(0, 1fr\);/],
]) assert.match(team, re, "小团队分工缺失: " + name);
console.log("team small division checks PASS");

// 17) 团队极简轮次版修正版（2026-12-27 Julian 确认）：删版本面板，版本/评论操作只在审阅模式，
// 编辑模式只留差异标记与未解决评论只读标记，左下角全局开关。防回归：面板/跳审阅/评论字段不得回来。
const minimal = readFileSync(new URL("../src/TeamVersionMinimal.vue", import.meta.url), "utf8");
const board = readFileSync(new URL("../src/Board.vue", import.meta.url), "utf8");
const review = readFileSync(new URL("../src/review/ReviewWorkspace.vue", import.meta.url), "utf8");
const grid = readFileSync(new URL("../src/components/storyboard/Grid.vue", import.meta.url), "utf8");
const commentsSrc = readFileSync(new URL("../src/Comments.vue", import.meta.url), "utf8");
assert.ok(!board.includes("<TeamVersionHistory"), "编辑模式不得渲染版本面板");
assert.ok(!board.includes("versionOpen"), "编辑模式无版本面板开关");
assert.ok(review.includes("<TeamVersionMinimal"), "版本胶囊只在审阅模式");
assert.ok(!board.includes("<TeamVersionMinimal"), "编辑模式无版本胶囊");
assert.ok(minimal.includes("提交新版") && minimal.includes("定格并提交审阅"), "提交新版合并动作");
assert.ok(minimal.includes("/submit") && minimal.includes("/milestones"), "提交即建版串联接口");
assert.ok(minimal.includes("等所有者批准"), "成员待审阅只见等待文案");
assert.ok(minimal.includes("全部版本") && minimal.includes("自动保存已开启 · 恢复到某个时间点"), "检查点藏全部版本页底部");
assert.ok(minimal.includes("分享此版本") && minimal.includes('"#/guest/"'), "分享此版本下拉菜单");
assert.ok(minimal.includes("批准 v") && minimal.includes("未解决评论"), "批准一屏差异+未解决评论");
assert.ok(minimal.includes("退回意见必填，会变成建版人的待办"), "退回必填变待办");
assert.ok(minimal.includes("max-width:calc(100vw - 28px)"), "下拉不超视口");
assert.ok(minimal.includes("prefers-reduced-motion"), "reduced-motion 支持");
assert.ok(minimal.includes(":focus-visible{outline:2px solid #315bdb"), "a11y 焦点环");
assert.deepEqual(
  [...new Set([...minimal.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])))].sort((a, b) => a - b),
  [11, 12, 13, 14, 15, 17],
  "极简版字号只允许写死 11/12/13/14/15/17",
);
assert.ok(!/background:\s*#000/.test(minimal), "无纯黑块");
console.log("team version minimal checks PASS");
// 差异清单筛选折叠：共用组件、胶囊筛选/按镜头折叠/搜索、字号写死不溢出。
const diffList = readFileSync(new URL("../src/TeamDiffList.vue", import.meta.url), "utf8");
assert.ok((minimal.match(/<TeamDiffList/g) || []).length >= 2, "差异清单复用同一组件（批准/看差异）");
for (const label of ["按修改类型筛选", "搜索镜头号或标题", "处修改", "全部"])
  assert.ok(diffList.includes(label), "差异清单缺：" + label);
assert.ok(diffList.includes("totalDetails.value <= 6"), "修改少默认展开、多默认折叠");
assert.ok(diffList.includes("aria-pressed"), "筛选胶囊选中态可读");
assert.ok(!diffList.includes("min-width: 320px"), "差异清单子元素不得撑溢出");
assert.deepEqual(
  [...new Set([...diffList.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])))],
  [13],
  "差异清单字号写死 13",
);
assert.ok(
  readFileSync(new URL("../src/teamVersion.ts", import.meta.url), "utf8").includes("export function diffGroups"),
  "差异按镜头分组与胶囊同口径",
);
console.log("team diff list checks PASS");
// 差异标记直接显示在分镜界面；评论修正版：编辑只读标记不跳审阅，左下角全局开关，历史已解决折叠。
assert.ok(grid.includes("diffDot") && !grid.includes("diffTag") && !grid.includes("frame.changed"), "差异降噪：小橙点无橙框大标签");
assert.ok(!grid.includes("shotNumber") && !grid.includes("shotBadge"), "左上角无镜头数字徽标，只留差异橙点");
assert.ok(grid.includes("diffHover") && board.includes("onDiffHover") && board.includes("closeDiffOutside") && board.includes("closeDiffEsc"), "差异弹窗 hover 显示移开消失、点击固定外部/Esc 关闭");
assert.ok(review.includes("onDiffHover") && review.includes("closeDiffOutside"), "审阅差异弹窗同规则");
assert.ok(/\.shotStatus\{[^}]*top:10px;right:10px/.test(grid), "状态标签在卡片右上角，与左上橙点分开");
assert.ok(!board.includes("差异标记 ·") && !review.includes("差异标记 ·"), "左下角差异标记开关已删");
assert.ok(review.includes("本轮改了") && review.includes("onlyChanged"), "审阅顶栏摘要只看改过");
assert.ok(readFileSync(new URL("../src/teamVersion.ts", import.meta.url), "utf8").includes("isAutoDuration"), "自动重算时长不计差异");
assert.ok(grid.includes("noteMark") && grid.includes("commentShot"), "编辑模式未解决评论小标记");
assert.ok(!grid.includes("emit('review'"), "编辑模式点评论不得跳审阅");
assert.ok(board.includes("boardToggles") && board.includes("条未解决"), "编辑模式左下角评论开关带未解决总数");
assert.ok(review.includes("reviewToggles"), "审阅模式左下角开关");
// 评论入口唯一（2026-12-27 Julian 截图）：顶栏待处理/评论计数入口删除，只留评论页签（带未解决徽标）+左下角开关。
assert.ok(!review.includes("pendingFilter") && !review.includes("待处理 "), "顶栏待处理入口不得回归");
assert.ok(!review.includes("panelVisible"), "顶栏评论计数/面板开关入口不得回归");
assert.ok(review.includes("tabBadge") && review.includes("条未解决"), "未解决数并入评论页签徽标");
assert.ok(review.includes("条未解决 ·"), "左下角开关保留未解决总数");
assert.ok(review.includes("diffDot"), "审阅模式差异橙点");
assert.ok(commentsSrc.includes("历史版本已解决") && commentsSrc.includes("versionFilter"), "评论绑版本、历史已解决折叠");
assert.ok(!board.includes("评论字段"), "评论不是字段");
const teamVersion = readFileSync(new URL("../src/teamVersion.ts", import.meta.url), "utf8");
assert.match(teamVersion, /canApprove = \(role\?: Role\) => role === "OWNER"/, "批准仅 OWNER");
assert.ok(minimal.includes("演示模式"), "demo 模式明示");
console.log("team diff/comment corrected checks PASS");

// 小团队删除防回归：界面文件不得再出现已删概念（后端镜头任务表保留，界面零引用）。
for (const banned of ["矩阵", "批量", "工种", "工作量", "shot-tasks"])
  assert.ok(!team.includes(banned), "已删界面概念不得回归: " + banned);
console.log("team small deletion checks PASS");

// 黑块防回归（2026-12-27 Julian 截图：分工页无法看清的黑块）
// 根因类：外壳 blanket `.teamManage button`/`.tm button` 颜色压子组件 + 纯黑选中块/toast。
// 断言：团队页无 blanket 按钮色、无纯黑背景块，选中态 accent 蓝白字，toast 白玻璃墨字。
const manageSrc = readFileSync(new URL("../src/TeamManage.vue", import.meta.url), "utf8");
for (const [name, src] of [["TeamStart.vue", team], ["TeamManage.vue", manageSrc]]) {
  assert.ok(!/\.(tm|teamManage) button \{[^}]*color:/.test(src), name + " blanket 按钮色会压子组件");
  assert.ok(!/background:\s*(#242423|#161617|rgba\(36,36,35,\.94\))/.test(src), name + " 纯黑背景块");
}
assert.match(team, /\.seg button\.on \{ background: #315bdb; color: #fff/, "分工选中页签 accent 白字");
assert.match(manageSrc, /\.tab\.on \{ background: #315bdb; color: #fff/, "团队选中页签 accent 白字");
assert.match(team, /\.toast \{[^}]*background: rgba\(255,255,255,\.92\)[^}]*color: #242423/, "toast 白玻璃墨字");
for (const cls of ["docMain", "personBtn", "notice"])
  assert.match(team, new RegExp("\\." + cls + " \\{\\n  color: #242423; font-size: 14px;"), cls + " 颜色字号写死");
console.log("team contrast static checks PASS");

// 服务器状态栏统一（2026-12-28 Julian：动态分镜右侧与播放条文案重复、样式未适配）：
// 唯一组件 SaveStatusPill，编辑页/聚焦（编辑器+动态分镜）/脚本/首页侧栏共用；
// 时间轴播放条与右侧镜头信息不得再出现保存文案；旧散落类名不得回归；三态+重试在组件内。
assert.ok(!app.includes("sync-state") && !app.includes("showSync"), "左下角同步浮层不得回归");
const styleSrc = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
assert.ok(!styleSrc.includes(".sync-state"), "浮层样式不得回归");
const pill = readFileSync(new URL("../src/components/ui/SaveStatusPill.vue", import.meta.url), "utf8");
const scriptSrc = readFileSync(new URL("../src/components/workspace/Script.vue", import.meta.url), "utf8");
const timelineSrc = readFileSync(new URL("../src/components/timeline/Timeline.vue", import.meta.url), "utf8");
// 单组件：各屏只引用同一胶囊（Board 网格顶栏+聚焦顶栏两处渲染、同一屏只一处可见）
assert.equal((board.match(/<SaveStatusPill/g) || []).length, 2, "Board 网格顶栏+聚焦顶栏共用胶囊");
assert.ok(board.includes('<SaveStatusPill v-if="!mode" />'), "聚焦打开时网格顶栏胶囊不重复渲染");
assert.equal((scriptSrc.match(/<SaveStatusPill \/>/g) || []).length, 1, "脚本顶栏胶囊一处");
// 首页固定常驻（home-save-pill-fixed 断言，Mac 检查文件曾滞后于 App 一并修正）：
assert.equal((app.match(/<SaveStatusPill \/>/g) || []).length, 1, "首页顶栏同一胶囊只一处");
assert.ok(app.includes('<header class="homeTopBar row">') && app.includes('<div class="homeScroll">'), "首页顶栏固定位+独立滚动区");
assert.ok(app.indexOf('<header class="homeTopBar row">') < app.indexOf("<SaveStatusPill />") && app.indexOf("<SaveStatusPill />") < app.indexOf('<div class="homeScroll">'), "胶囊在固定顶栏内、滚动区外");
assert.ok(!/alertOnly|alert-only|sideSavePill/.test(app + pill + styleSrc), "首页不得只异常出现（无隐藏开关/侧栏旧挂载）");
assert.ok(!timelineSrc.includes("<SaveStatusPill") && !timelineSrc.includes("saveLabel"), "时间轴播放条不得重复保存文案");
assert.ok(!board.includes("saveLabel"), "右侧镜头信息不得重复保存文案");
// 旧散落样式/类名清零
for (const [name, src] of [["Board", board], ["Script", scriptSrc], ["Timeline", timelineSrc], ["App", app], ["style", styleSrc]])
  assert.ok(!/boardSave|script-save|saveState|class="sideSave"|\.sideSave\{/.test(src), name + " 旧保存状态类名不得回归");
// 三态写死：保存中橙点呼吸/已保存绿勾/失败红+重试，字号颜色浅色玻璃，防黑块
assert.match(pill, /\.savePill\.pending \{[^}]*color: #8a4d0f/, "保存中橙字写死");
assert.match(pill, /\.savePill\.pending \.savePillDot \{[^}]*background: #d97b2f;[^}]*animation: savePillBreath/, "保存中橙点呼吸");
assert.match(pill, /color: #14663c/, "已保存绿字写死");
assert.ok(pill.includes("<Check"), "已保存绿勾");
assert.match(pill, /\.savePill\.failed \{[^}]*color: #9b2c1f/, "失败红字写死");
assert.ok(pill.includes("savePillRetry") && pill.includes("store.saveNow()"), "失败重试按钮接真实保存");
assert.match(pill, /\.savePillRetry \{[^}]*background: #ffffff;[^}]*color: #9b2c1f;[^}]*font-size: 12px/, "重试按钮白底红字 12px 防黑块");
assert.ok(pill.includes("backdrop-filter: blur(14px)"), "浅色玻璃");
assert.deepEqual([...new Set([...pill.matchAll(/font-size: (\d+)px/g)].map((m) => Number(m[1])))], [12], "胶囊字号全写死 12px");
assert.ok(!/background:\s*(#242423|#161617|black)/.test(pill), "胶囊无纯黑背景块");
assert.ok(pill.includes('role="status"') && pill.includes("prefers-reduced-motion"), "aria-live 与 reduced-motion");
console.log("save status pill checks PASS");

// 动态预览页专项（2026-12-28 Julian 追加验收）：聚焦顶栏一处胶囊、右侧镜头信息
// 按模式措辞且无同步文案、画布未保存只属编辑器、saveNow 不弹重复同步 toast；
// 运行时三态与截图见 tests/dynamic-preview-save-demo.mjs。
assert.ok(board.includes('mode === "动态分镜" ? "预览第" : "正在编辑第"'), "动态预览右侧不写正在编辑");
assert.ok(board.includes("mode === '编辑器' && editor?.dirty"), "画布尚未保存只在编辑器显示");
const focusAside = board.slice(board.indexOf('class="focusContext"'), board.indexOf("</aside>"));
assert.ok(!/已保存|服务器已同步|等待保存|正在保存|未保存到服务器|本地演示模式/.test(focusAside.replace("画布尚未保存", "")), "右侧镜头信息无散落同步文案");
const storeSrc = readFileSync(new URL("../src/store.ts", import.meta.url), "utf8");
assert.equal((storeSrc.match(/notify\("当前稿已保存"\)/g) || []).length, 1, "当前稿已保存 toast 只留 demo，正式模式只看顶栏胶囊");
assert.ok(!storeSrc.includes('notify("保存失败：'), "保存失败 toast 不与红胶囊重复");
console.log("dynamic preview save checks PASS");

// 第三批自定义表单（2026-12-28 原型验收）：景别/运镜可选可写、我的选项用户级真实接口、
// 菜单两组带标记我的可改删预置不可改删、自定义单选字段挂 Fields、说明进 prompt 与助手、
// 镜头卡/脚本面板显示一致。禁止 localStorage 伪装我的选项。
const combo = readFileSync(new URL("../src/components/ui/ComboField.vue", import.meta.url), "utf8");
const fieldOptions = readFileSync(new URL("../src/api/fieldOptions.ts", import.meta.url), "utf8");
const fieldsPanel = readFileSync(new URL("../src/components/Fields.vue", import.meta.url), "utf8");
const generate = readFileSync(new URL("../src/components/editor/Generate.vue", import.meta.url), "utf8");
const boardChat = readFileSync(new URL("../src/components/ai/BoardChat.vue", import.meta.url), "utf8");
const service = readFileSync(new URL("../src/service.ts", import.meta.url), "utf8");
assert.ok(fieldOptions.includes('"/frame/field-options"'), "我的选项走真实接口");
assert.ok(!/localStorage\.(getItem|setItem)/.test(fieldOptions), "我的选项禁止 localStorage 伪装");
assert.ok(combo.includes("我的选项 · 跨项目复用") && combo.includes("系统预置"), "菜单分我的选项/系统预置两组");
assert.ok(combo.includes("mineTag") && combo.includes(">预置<"), "两组带标记");
assert.ok(combo.includes("存为我的选项") && combo.includes("只用这一次"), "自写可存我的选项带说明");
assert.ok(combo.includes("确认删除") && combo.includes("已填镜头保留原值"), "我的可删且已填保留原值");
assert.ok(!/deleteMyOption\(p|updateMyOption\(p/.test(combo), "预置不可改删");
assert.match(combo, /\.optName \{[^}]*font-size: 14px; color: #242423/, "选项字号颜色写死");
assert.match(combo, /\.mineTag \{ background: #fff2db; color: #925715/, "我的标记暖黄写死");
assert.ok(service.includes("fieldPresets") && service.includes("customFields") && service.includes("customValues"), "预置与自定义字段模型");
assert.ok(fieldsPanel.includes("新建自定义字段（单选）") && fieldsPanel.includes("addCustomField"), "Fields 扩展新建自定义单选字段");
assert.ok(board.includes("<ComboField") && board.includes("customFields"), "脚本面板可选可写+自定义字段");
assert.ok(grid.includes("<ComboField") && grid.includes("fieldChips") && grid.includes("mineChip"), "镜头卡可选可写+chips 一致显示");
assert.ok(generate.includes('describeFieldValue("size"') && generate.includes('describeFieldValue("camera"'), "说明进生成 prompt");
assert.ok(boardChat.includes("shotFieldContext"), "说明进绘镜助手上下文");
assert.ok(fieldOptions.includes("shotFieldContext") && fieldOptions.includes("description"), "上下文拼装含选项说明");
console.log("custom fields checks PASS");

// 19) Agent 引擎接 BoardChat 抽屉（2026-12-28 第二批）：连接明示/回退不静默换
// 计费方、讨论只读、待确认拦截、提案确认前不写入、before 复检、停止/重试、
// 会话按 doc 持久化、分镜表预览勾选确认。核心逻辑断言见 tests/agent-core.mjs。
// boardChat 已由 Mac 版第三批段声明，此处复用不重声明。
assert.ok(boardChat.trimEnd().endsWith("</style>"), "BoardChat.vue 有 CSS 在 </style> 之后");
for (const [name, re] of [
  ["连接 restoreConnection", /restoreConnection\(\)/],
  ["头部当前模型", /connection\.value\.model/],
  ["共享额度明示", /共享连接·消耗服务端额度/],
  ["无连接明示未启用", /未启用 Agent · 使用账号 AI 设置对话/],
  ["无连接回退原路径", /"\/frame\/assistant\/tools"/],
  ["确认连接前不发送", /connection\.value === undefined/],
  ["Agent runAgent", /runAgent\(\{/],
  ["流式 text-delta 累加", /event\.type === "text-delta"[\s\S]*?liveText\.value \+= event\.delta/],
  ["讨论模式只读工具", /discuss\s*\n?\s*\? readOnlyTools\(guarded\)/],
  ["discussionOnly 判定", /discussionOnly\(prompt\)/],
  ["taskPlan ctx 带 update_task_plan", /taskPlan: \{/],
  ["待确认拦截 guard", /guardPendingTaskPlan\(rawTools, \(\) => c\.pendingTasks\?\.length \|\| 0\)/],
  ["待确认确认按钮", /@click="confirmPendingTasks"/],
  ["待确认拒绝按钮", /@click="rejectPendingTasks"/],
  ["草稿 staged 保护", /decideDraftUpdate\(c\.draft, withMeta/],
  ["staged 进 proposed", /c\.proposed = withMeta/],
  ["documentEdits 暂存不写文档", /c\.documentEdits = \{ \.\.\.c\.documentEdits, \[documentId\]: edit \}/],
  ["proposed 对照采用", /@click="adoptProposed"/],
  ["proposed 放弃", /@click="discardProposed"/],
  ["草稿逐镜预览", /chat\.draft\.rows[\s\S]*?row\.seconds[\s\S]*?row\.size/],
  ["脚本正文预览", /chat\.draft\.body/],
  ["脚本确认新建分镜关联", /created\.sourceScriptId = doc\.id/],
  ["替换前 archive 版本", /await archive\(target, "助手提案应用前"/],
  ["before 复检", /fingerprint\(target\) !== before/],
  ["已完成拒绝", /target\.status === "已完成"/],
  ["归档拒绝", /archivedProject\(target\.parent\)/],
  ["locked 传参守卫", /if \(props\.locked\) return/],
  ["touch 触发保存", /store\.touch\(target, event\)/],
  ["不宣称保存完成", /同步结果看顶栏保存状态/],
  ["停止 AbortController", /const ctrl = new AbortController\(\)/],
  ["停止按钮", /class="stopBtn" @click="stop"/],
  ["卸载 abort", /onUnmounted\(\(\) => \{\s*alive = false;\s*controller\?\.abort\(\)/],
  ["重试按消息 id 查找", /find\(\(m\) => m\.id === retryId\)/],
  ["会话 chat id 用 doc.id", /c\.id = props\.doc\.id/],
  ["会话持久化 saveChatsNow", /saveChatsNow\(\)/],
  ["projects/documents 来自 store", /store\.d\.projects\.map/],
  ["documents 来自 store", /store\.d\.docs\.map/],
  ["scope 当前项目可写", /p\.id === props\.doc\.parent \? "write" : "read"/],
  ["镜头带 id", /id: s\.id, title: s\.title/],
  ["分镜表预览工具", /makeTableTool\(c, conn, prompt\)/],
  ["pendingTable 存预览", /c\.pendingTable = pending/],
  ["pendingTable 逐格勾选组件", /<TableProposal/],
  ["pendingTable 确认 applyPlan", /applyPlan\(plan, projectOf\(board\.parent\)\)/],
  ["pendingTable planFromPending 复检", /planFromPending\(pending, store\.d\.docs, store\.d\.projects\)/],
  ["提案卡浅色玻璃", /\.proposalCard \{[^}]*background: rgba\(255, 255, 255, 0\.72\)[^}]*backdrop-filter: blur\(20px\)/],
]) assert.match(boardChat, re, "BoardChat Agent 接入缺失: " + name);
// 提案确认前不写入：applyDraft/stageDocument 只写 chat 草稿/暂存，不碰 store 文档；
// 文档写入只出现在确认函数（confirmDraft/applyEdit/applyTable）里。
const applyDraftBlock = boardChat.slice(boardChat.indexOf("applyDraft: (next)"), boardChat.indexOf("stageDocument:"));
assert.ok(!/store\.d\.docs|store\.touch|Object\.assign/.test(applyDraftBlock), "applyDraft 确认前不得写项目文档");
const stageBlock = boardChat.slice(boardChat.indexOf("stageDocument:"), boardChat.indexOf("taskPlan:"));
assert.ok(!/store\.touch|Object\.assign|docs\.unshift/.test(stageBlock), "stageDocument 只暂存方案，不得写项目文档");
assert.ok(!boardChat.includes("splice"), "重试不得用 splice 假设消息位置");
assert.ok(!boardChat.includes("web_search") && !boardChat.includes("loadActiveConnection"), "不提供 web_search、不使用旧连接入口");
assert.ok(!/buildAgentSystemPrompt\(\{[^}]*webSearch/.test(boardChat), "buildAgentSystemPrompt 不传 webSearch");
assert.deepEqual(
  [...new Set([...boardChat.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])))].sort((a, b) => a - b),
  [13, 15, 17],
  "BoardChat 字号只允许写死 13/15/17",
);
assert.ok(!/background:\s*(#000|#242423|#161617|black)/.test(boardChat), "BoardChat 无黑块");
assert.match(board, /<BoardChat[^>]*:locked="locked \|\| !!previewDoc"\/>/, "Board 应传 locked 给 BoardChat");
assert.ok(boardChat.includes('import { loadFieldOptions, shotFieldContext } from "../../api/fieldOptions"'), "BoardChat 接 fieldOptions（第三批）");
assert.ok(boardChat.includes("await loadFieldOptions();"), "发送前加载我的选项");
assert.ok(boardChat.includes("fields: shotFieldContext(d, s)"), "agent 工具 documents 上下文带 fields 说明");
assert.ok(boardChat.includes("fields: shotFieldContext(props.doc, s)"), "无连接回退上下文带 fields 说明");
console.log("boardchat agent drawer checks PASS");

// 20) 后台分批任务（2026-12-28）：TaskHub 只挂 App 根一处、逐格预览确认才写入、
// 收集时 before 复检不覆盖待确认预览；后端落库/暂停继续取消/权限复核见 TableTaskTest。
const appVue = readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");
assert.equal((appVue.match(/<TaskHub/g) || []).length, 1, "TaskHub 只挂 App 根一处");
const tableProposal = readFileSync(new URL("../src/agent/TableProposal.vue", import.meta.url), "utf8");
assert.ok(tableProposal.includes('v-model="entry.checked"'), "逐格勾选在 TableProposal");
assert.ok(boardChat.includes("tableSignature"), "收集时 before 指纹复检");
console.log("table task checks PASS");
// 21) ScriptSync 联动（2026-12-28 Julian 验收启用）：逻辑接入、UI 只留脚本页一入口且已启用、
// 版本恢复清 syncState/sourceScriptId 防残留。
const scriptVue = readFileSync(new URL("../src/components/workspace/Script.vue", import.meta.url), "utf8");
assert.ok(scriptVue.includes("SCRIPT_SYNC_UI_ENABLED = true"), "ScriptSync UI 已启用");
assert.equal((scriptVue.match(/<ScriptSync/g) || []).length, 1, "ScriptSync 只留脚本页一入口");
const scriptSyncLogic = readFileSync(new URL("../src/services/scriptSync.ts", import.meta.url), "utf8");
assert.ok(scriptSyncLogic.includes("assignRestoredDoc"), "恢复清字段逻辑在位");
console.log("script sync checks PASS");
