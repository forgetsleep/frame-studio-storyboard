// 后台分批任务验收 demo（2026-12-28，§2.4）：真实 BoardChat + TaskHub 挂在
// agent-harness 入口（旗标 frame:table-tasks-demo 开启，demo 构建），
// Playwright route mock 连接目录 / agent/stream（toolCall preview_storyboard_table）
// 与任务 API（入队落 mock 服务端状态、暂停/继续/收集、ready 后详情 job）。
// 流程：发逐镜补齐 -> 入队后台 -> 进度卡暂停/继续 -> ready 后关页重开
// （reload）TaskHub+进度卡恢复 -> 查看预览收集 -> TableProposal 逐格取消勾选
// 一项 -> 确认应用只写勾选项，确认前分镜未变，收集后任务消失。
// 1366/390 截图存 evidence-table-task/，pageerror 0、无横向溢出。
// 运行：cd frontend && node tests/table-task-harness-demo.mjs
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const evidence = fileURLToPath(new URL("../../evidence-table-task/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = "/tmp/table-task-dist";
execSync(
  "npx vite build --config vite.table-task.config.mjs --outDir " + dist + " --emptyOutDir",
  { cwd: frontend, env: { ...process.env, VITE_DATA_MODE: "demo" }, stdio: "inherit" },
);
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(req.url.split("?")[0]));
  if (path === "/" || path === ".") path = "/agent-harness.html";
  const file = join(dist, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
let executablePath;
try { for (const n of readdirSync(join(homedir(), ".cache/ms-playwright")).sort().reverse()) { const c = join(homedir(), ".cache/ms-playwright", n, "chrome-linux64/chrome"); if (n.startsWith("chromium-") && existsSync(c)) { executablePath = c; break; } } } catch {}
const browser = await chromium.launch(executablePath ? { executablePath } : {});

const SCRIPT_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const BOARD_ID = "33333333-3333-4333-8333-333333333333";
const SCRIPT_BODY = [
  "清晨，少女推开临海小屋的木门，海风卷起窗帘。",
  "她沿着礁石走向灯塔，手里攥着一封未寄出的信。",
  "夕阳沉入海面，她把信折成纸船，轻轻放进潮水里。",
].join("\n");
const DESC = ["少女推开木门，海风卷起窗帘", "少女沿礁石走向灯塔", "纸船随潮水漂远"];
const SIZE = ["全景", "远景", "特写"];

let assertions = 0;
const ok = (cond, msg) => { assertions++; assert.ok(cond, msg); };
const eq = (a, b, msg) => { assertions++; assert.equal(a, b, msg); };
const errors = [];

function seed() {
  const shot = (i) => ({
    id: "shot-" + (i + 1), title: "镜头 " + (i + 1), voice: "", dialogue: "",
    desc: "", size: "", cast: "", sound: "", sub: "", sec: 3, comments: [],
    attachments: [], imageHistory: [], images: [], rev: 0, locked: false,
    prompt: "", mentions: {}, status: "", angle: "平视", negative: "",
    edit: "", custom: "", reference: "", camera: "固定", style: "手绘",
  });
  const doc = (id, name, type, shots, extra = {}) => ({
    id, name, parent: PROJECT_ID, type, shots, status: "制作中",
    time: Date.now(), comments: [], version: 1, versionName: "",
    timeline: { loop: false, captions: true, magnify: 1 }, tracks: [],
    body: "", dual: false, visual: "", sourceScriptId: "",
    sourceScriptHash: "", sourceShotHash: "", order: [], hidden: [],
    selected: shots[0]?.id || "", ...extra,
  });
  return {
    projects: [{
      participantIds: [], approverIds: [], leaderId: "me", creatorId: "me",
      id: PROJECT_ID, name: "海边来信", parent: "", brief: "",
      archived: false, favorite: false, coverAssetId: "", time: Date.now(),
    }],
    docs: [
      doc(SCRIPT_ID, "海边来信 · 脚本", "脚本", [], { body: SCRIPT_BODY }),
      doc(BOARD_ID, "海边来信 · 分镜", "分镜", [shot(0), shot(1), shot(2)],
        { sourceScriptId: SCRIPT_ID }),
    ],
    assets: [], scenes: {}, sources: {}, catalog: {}, folders: [],
    members: [], logs: [], welcome: false, view: 0, sort: 0,
  };
}

for (const w of [1366, 390]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.on("pageerror", (e) => errors.push(w + ": " + String(e)));
  // mock 服务端任务状态：reload 后仍在（模拟落库）。
  let task = null;
  let enqueued = null;
  const controls = [];
  let readyAt = 0;
  const summary = () => task && {
    id: task.id, chatId: task.chatId, projectId: task.projectId,
    title: task.title, status: task.status, failure: task.failure,
    revision: task.revision, completed: task.completed, total: task.total,
  };
  const maybeReady = () => {
    if (task && task.status === "running" && Date.now() >= readyAt) {
      task.status = "ready";
      task.completed = task.total;
      task.revision++;
      const job = task.job;
      job.completed = job.total;
      for (const field of job.fields) {
        field.entries = enqueued.shots.map((s, i) => ({
          id: s.id, no: s.no, label: s.label || "",
          before: field.key === "desc" ? s.desc : s.size,
          value: field.key === "desc" ? DESC[i] : SIZE[i],
          checked: true,
        }));
      }
    }
  };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/auth/csrf") return route.fulfill({ json: { token: "harness" } });
    if (path === "/api/me/chat-connections" && req.method() === "GET") {
      return route.fulfill({ json: {
        connections: [{
          id: "conn-personal", name: "个人连接", protocol: "openai",
          baseUrl: "https://example.invalid/v1", model: "test-model",
          models: ["test-model"], shared: false, enabled: true,
        }],
        allowedBases: [], sharedEnabled: false,
      } });
    }
    if (/^\/api\/me\/chat-connections\/[^/]+\/agent\/stream$/.test(path)) {
      const body = req.postDataJSON();
      const toolMsg = (body.messages || []).find((m) => m.role === "tool");
      const reply = toolMsg
        ? { text: "分镜表已转后台生成，完成后逐格勾选确认。", toolCalls: [], inputTokens: 10, outputTokens: 20 }
        : { text: "", toolCalls: [{
            id: "call-table-1", name: "preview_storyboard_table",
            arguments: { fields: [{ key: "desc" }, { key: "size" }], fill: true },
          }], inputTokens: 10, outputTokens: 20 };
      const sse =
        (toolMsg ? `event: text\ndata: ${JSON.stringify({ delta: reply.text })}\n\n` : "") +
        `event: done\ndata: ${JSON.stringify(reply)}\n\n`;
      return route.fulfill({ contentType: "text/event-stream", body: sse });
    }
    if (path === "/api/me/agent-chats/tasks" && req.method() === "GET") {
      maybeReady();
      return route.fulfill({ json: task ? [summary()] : [] });
    }
    if (path === "/api/me/agent-chats/tasks" && req.method() === "POST") {
      enqueued = req.postDataJSON();
      if (task) return route.fulfill({ status: 409, json: { message: "此对话已有待处理任务" } });
      task = {
        id: "task-1", chatId: enqueued.chatId, projectId: enqueued.projectId,
        title: enqueued.title, status: "running", revision: 0,
        completed: enqueued.job.completed, total: enqueued.job.total,
        job: JSON.parse(JSON.stringify(enqueued.job)),
      };
      readyAt = Date.now() + 60000; // 先手动暂停/继续，再放行 ready
      return route.fulfill({ json: { id: task.id } });
    }
    const m = path.match(/^\/api\/me\/agent-chats\/tasks\/([^/]+)(?:\/(\w+))?$/);
    if (m && task && m[1] === task.id) {
      if (req.method() === "GET") return route.fulfill({ json: task.job });
      const action = m[2];
      controls.push(action);
      if (action === "pause" && task.status === "running") task.status = "paused";
      else if (action === "resume" && ["paused", "failed"].includes(task.status)) {
        task.status = "running";
        readyAt = Date.now() + 2500;
      } else if (action === "collect" && task.status === "ready") task = null;
      else if (action === "cancel") task = null;
      else return route.fulfill({ status: 409, json: { message: "任务状态已变化，请刷新" } });
      if (task) task.revision++;
      return route.fulfill({ json: { id: m[1] } });
    }
    return route.fulfill({ status: 404, json: { message: "unmocked " + path } });
  });
  await page.addInitScript((seedJson) => {
    localStorage.setItem("frame:table-tasks-demo", "1");
    if (!localStorage.getItem("huijing2"))
      localStorage.setItem("huijing2", seedJson);
  }, JSON.stringify(seed()));

  const snapshot = () => page.evaluate(() => window.__agentHarness.snapshot());
  const boardShots = async () =>
    (await snapshot()).docs.find((d) => d.id === BOARD_ID).shots;
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  await page.goto(base + "/agent-harness.html");
  await page.locator(".boardChat").waitFor();
  await page.waitForFunction(() =>
    document.querySelector(".modelLine")?.textContent.includes("test-model"));
  eq((await boardShots()).every((s) => !s.desc && !s.size), true, w + " 种子分镜字段为空");

  // 发逐镜补齐 -> 入队后台
  await page.locator('textarea[aria-label="发消息给绘镜助手"]').fill("逐镜补齐动作和景别");
  await page.locator('button[aria-label="发送消息"]').click();
  const progress = page.locator('[aria-label="分镜表后台生成进度"]');
  await progress.waitFor({ timeout: 15000 });
  ok(enqueued, w + " 已入队后台任务");
  eq(enqueued.chatId, SCRIPT_ID, w + " 入队 chatId 为当前对话");
  eq(enqueued.projectId, PROJECT_ID, w + " 入队 projectId");
  eq(enqueued.job.total, 1, w + " 3 镜共 1 批");
  eq(enqueued.shots.length, 3, w + " 入队带 3 镜快照");
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="分镜表后台生成进度"]')?.textContent.includes("生成中"));
  ok((await page.locator(".taskHub .trigger").innerText()).includes("后台任务 1"),
    w + " TaskHub 入口显示 1 个任务");
  eq((await boardShots()).every((s) => !s.desc), true, w + " 生成中未写分镜");

  // 暂停 -> 继续
  await progress.getByRole("button", { name: "暂停" }).click();
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="分镜表后台生成进度"]')?.textContent.includes("已暂停"));
  ok(controls.includes("pause"), w + " 暂停已发后端");
  await progress.getByRole("button", { name: "继续生成" }).click();
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="分镜表后台生成进度"]')?.textContent.includes("待确认"),
    null, { timeout: 15000 });
  ok(controls.includes("resume"), w + " 继续已发后端");
  eq((await boardShots()).every((s) => !s.desc && !s.size), true, w + " ready 未自动写分镜");
  await page.screenshot({ path: join(evidence, `table-task-ready-${w}.png`) });

  // 关页重开（reload）：任务与待确认状态恢复
  await page.reload();
  await page.locator(".boardChat").waitFor();
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="分镜表后台生成进度"]')?.textContent.includes("待确认"),
    null, { timeout: 15000 });
  ok((await page.locator(".taskHub .trigger").innerText()).includes("1 待确认"),
    w + " 重开后 TaskHub 显示待确认");
  eq((await boardShots()).every((s) => !s.desc), true, w + " 重开后仍未写分镜");

  // 查看预览收集 -> 逐格取消勾选一项 -> 确认应用
  await page.locator('[aria-label="分镜表后台生成进度"]')
    .getByRole("button", { name: "查看预览" }).click();
  const proposal = page.locator('[aria-label="分镜表预览"]');
  await proposal.waitFor({ timeout: 15000 });
  for (let i = 0; i < 50 && !controls.includes("collect"); i++)
    await page.waitForTimeout(100);
  ok(controls.includes("collect"), w + " 收集已发后端");
  eq(await proposal.locator(".entry input[type=checkbox]").count(), 6,
    w + " 逐格预览 6 项（动作3+景别3）");
  eq((await boardShots()).every((s) => !s.desc && !s.size), true, w + " 预览确认前未写分镜");
  await proposal.locator('input[aria-label="动作 镜 2"]').uncheck();
  await page.screenshot({ path: join(evidence, `table-task-proposal-${w}.png`) });
  await proposal.getByRole("button", { name: /确认应用 5 项/ }).click();
  await page.waitForFunction(() =>
    !document.querySelector('[aria-label="分镜表预览"]'), null, { timeout: 15000 });
  const shots = await boardShots();
  eq(shots[0].desc, DESC[0], w + " 镜1动作已应用");
  eq(shots[1].desc, "", w + " 镜2动作取消勾选未应用");
  eq(shots[2].desc, DESC[2], w + " 镜3动作已应用");
  eq(shots.map((s) => s.size).join(","), SIZE.join(","), w + " 景别全部应用");
  eq(await page.locator(".taskHub").count(), 0, w + " 收集后 TaskHub 任务消失");
  ok((await overflow()) <= 0, w + " 无横向溢出");
  await page.close();
}

await browser.close();
server.close();
eq(errors.length, 0, "pageerror 0: " + errors.join("; "));
console.log("table-task harness demo PASS assertions=" + assertions + " pageerrors=0 evidence=" + evidence);
