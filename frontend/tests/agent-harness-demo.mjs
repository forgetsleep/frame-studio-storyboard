// Agent 验收 demo（2026-12-28，第二批）：真实 BoardChat 挂在 agent-harness 入口
// （脚本 doc，store 种子含脚本+项目，demo 构建），Playwright route mock
// /api/me/chat-connections 目录（个人连接 enabled，模型 test-model）、
// /api/auth/csrf 与 agent/stream SSE：第一轮 toolCall write_storyboard_draft
// （引用脚本生成 3 镜草稿），第二轮（tool 结果回送后）返回文本。
// 断言：提案卡预览出现且确认前 store 文档数/脚本内容未变；确认后新建分镜
// 3 镜、sourceScriptId 指向脚本、脚本原文不变；预置 chat.draft 用户内容后
// 再发一轮，新方案 staged 不覆盖原稿。1366/390 截图存 evidence-agent-batch2/，
// pageerror 0、无横向溢出。harness 文件保留在副本可复跑：
//   cd frontend && node tests/agent-harness-demo.mjs
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const evidence = fileURLToPath(new URL("../../evidence-agent-batch2/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = "/tmp/agent-batch2-dist";
execSync(
  "npx vite build --config vite.agent.config.mjs --outDir " + dist + " --emptyOutDir",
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

const SCRIPT_BODY = [
  "清晨，少女推开临海小屋的木门，海风卷起窗帘。",
  "她沿着礁石走向灯塔，手里攥着一封未寄出的信。",
  "夕阳沉入海面，她把信折成纸船，轻轻放进潮水里。",
].join("\n");
const SHOTS = [
  { text: "清晨，少女推开临海小屋的木门，海风卷起窗帘。", seconds: 3, size: "全景" },
  { text: "她沿着礁石走向灯塔，手里攥着一封未寄出的信。", seconds: 4, size: "中景" },
  { text: "夕阳沉入海面，她把信折成纸船，轻轻放进潮水里。", seconds: 5, size: "远景" },
];
const DRAFT_TITLE = "海边来信 · 分镜草稿";
const USER_ROWS = [
  { text: "用户原稿镜头：少女站在码头回望小屋。", seconds: 4, size: "中景" },
  { text: "用户原稿镜头二：信封被海风吹起。", seconds: 3, size: "近景" },
];

let assertions = 0;
const ok = (cond, msg) => { assertions++; assert.ok(cond, msg); };
const eq = (a, b, msg) => { assertions++; assert.equal(a, b, msg); };
const deepEq = (a, b, msg) => { assertions++; assert.deepEqual(a, b, msg); };
const errors = [];
const screenshots = [];

for (const w of [1366, 390]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.on("pageerror", (e) => errors.push(w + ": " + String(e)));
  const streamRequests = [];
  const unmocked = [];
  let csrfHits = 0;
  let catalogHits = 0;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/auth/csrf") {
      csrfHits++;
      return route.fulfill({ json: { token: "harness" } });
    }
    if (path === "/api/me/chat-connections" && req.method() === "GET") {
      catalogHits++;
      return route.fulfill({
        json: {
          connections: [{
            id: "conn-personal", name: "个人连接", protocol: "openai",
            baseUrl: "https://example.invalid/v1", model: "test-model",
            models: ["test-model"], shared: false, enabled: true,
          }],
          allowedBases: [], sharedEnabled: false,
        },
      });
    }
    if (/^\/api\/me\/chat-connections\/[^/]+\/agent\/stream$/.test(path)) {
      const body = req.postDataJSON();
      streamRequests.push({ path, body });
      const toolMsg = (body.messages || []).find((m) => m.role === "tool");
      const reply = toolMsg
        ? { text: "已生成 3 镜分镜草稿，预览在提案卡中，确认后才会新建分镜文档。", toolCalls: [], inputTokens: 10, outputTokens: 20 }
        : {
            text: "",
            toolCalls: [{
              id: "call-write-storyboard-1",
              name: "write_storyboard_draft",
              arguments: { title: DRAFT_TITLE, shots: SHOTS },
            }],
            inputTokens: 10, outputTokens: 20,
          };
      const sse =
        (toolMsg ? `event: text\ndata: ${JSON.stringify({ delta: reply.text })}\n\n` : "") +
        `event: done\ndata: ${JSON.stringify(reply)}\n\n`;
      return route.fulfill({ contentType: "text/event-stream", body: sse });
    }
    unmocked.push(req.method() + " " + path);
    return route.fulfill({ status: 404, json: { message: "unmocked " + path } });
  });

  const snapshot = () => page.evaluate(() => window.__agentHarness.snapshot());
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const sendPrompt = async (prompt) => {
    await page.locator('textarea[aria-label="发消息给绘镜助手"]').fill(prompt);
    const sendBtn = page.locator('button[aria-label="发送消息"]');
    ok(await sendBtn.isEnabled(), w + " 发送按钮可用");
    await sendBtn.click();
  };

  await page.goto(base + "/agent-harness.html");
  await page.locator(".boardChat").waitFor();
  await page.waitForFunction(() =>
    document.querySelector(".modelLine")?.textContent.includes("test-model"));
  const modelLine = await page.locator(".modelLine").innerText();
  console.log(w, "modelLine", modelLine.replace(/\s+/g, " "));
  ok(modelLine.includes("test-model") && modelLine.includes("个人连接"), w + " 个人连接 test-model 已启用");
  ok(catalogHits >= 1, w + " 连接目录已请求 " + catalogHits);
  const seed = await snapshot();
  eq(seed.projects.length, 1, w + " 种子项目数 1");
  eq(seed.docs.length, 1, w + " 种子文档数 1（仅脚本）");
  eq(seed.docs[0].type, "脚本", w + " 种子 doc 为脚本");
  eq(seed.docs[0].body, SCRIPT_BODY, w + " 脚本种子原文");
  const scriptId = seed.docs[0].id;
  const projectId = seed.projects[0].id;
  eq(seed.docs[0].parent, projectId, w + " 脚本属于种子项目");

  // —— 第一轮：toolCall 写草稿，第二轮文本；确认前不写入 ——
  await sendPrompt("请根据当前脚本生成3镜分镜草稿");
  const draftCard = page.locator('[aria-label="草稿提案"]');
  await draftCard.waitFor({ timeout: 15000 });
  await page.waitForFunction(() =>
    document.querySelector(".messages")?.textContent.includes("已生成 3 镜分镜草稿") &&
    !document.querySelector(".stopBtn"));
  eq(await draftCard.locator(".proposalRows li").count(), 3, w + " 提案卡预览 3 镜");
  const cardText = await draftCard.innerText();
  ok(cardText.includes(DRAFT_TITLE), w + " 提案卡标题");
  for (const s of SHOTS) ok(cardText.includes(s.text), w + " 提案卡含镜头：" + s.text.slice(0, 12));
  ok(cardText.includes("确认前不会写入项目"), w + " 提案卡明示确认前不写入");
  eq((await draftCard.locator("button.primary").innerText()).trim(), "确认新建分镜", w + " 确认按钮文案");
  await page.waitForFunction(() =>
    !document.querySelector('[aria-label="草稿提案"] button.primary')?.disabled);
  ok(await draftCard.locator("button.primary").isEnabled(), w + " 确认按钮已启用（非 busy 禁用态）");
  eq(streamRequests.length, 2, w + " SSE 两轮请求");
  eq(streamRequests[0].path, "/api/me/chat-connections/conn-personal/agent/stream", w + " stream 路径走个人连接");
  eq(streamRequests[0].body.model, "test-model", w + " 第一轮 model=test-model");
  ok(streamRequests[0].body.tools.some((t) => t.name === "write_storyboard_draft"), w + " 第一轮带 write_storyboard_draft 工具");
  ok(!streamRequests[0].body.messages.some((m) => m.role === "tool"), w + " 第一轮无 tool 结果");
  const toolResult = streamRequests[1].body.messages.find((m) => m.role === "tool");
  ok(toolResult && toolResult.name === "write_storyboard_draft", w + " 第二轮回送 tool 结果");
  const toolContent = JSON.parse(toolResult.content);
  eq(toolContent.status, "updated", w + " tool 结果 status=updated");
  eq(toolContent.shots, 3, w + " tool 结果 shots=3");
  ok(csrfHits >= 2, w + " CSRF 已取 " + csrfHits);
  const before = await snapshot();
  eq(before.docs.length, 1, w + " 确认前 store 文档数未变（1）");
  eq(before.docs[0].body, SCRIPT_BODY, w + " 确认前脚本内容未变");
  ok((await overflow()) <= 0, w + " 提案态无横向溢出");
  await page.evaluate(() => { const el = document.querySelector(".proposals"); if (el) el.scrollTop = 0; });
  await page.waitForTimeout(400); // 等全局按钮颜色过渡走完，截图不拍到禁用态中间色
  await page.screenshot({ path: evidence + w + "-01-proposal.png" });
  screenshots.push(w + "-01-proposal.png");

  // —— 确认：新建分镜 3 镜，sourceScriptId 指向脚本，脚本原文不变 ——
  await draftCard.locator("button.primary").click();
  await page.waitForFunction(() =>
    document.querySelector(".notice")?.textContent.includes("已新建分镜文档"));
  eq(await page.locator('[aria-label="草稿提案"]').count(), 0, w + " 确认后草稿卡消失");
  const after = await snapshot();
  eq(after.docs.length, 2, w + " 确认后 store 文档数 2");
  const created = after.docs.find((d) => d.id !== scriptId);
  ok(created, w + " 新建文档存在");
  eq(created.type, "分镜", w + " 新建为分镜");
  eq(created.name, DRAFT_TITLE, w + " 新建分镜标题");
  eq(created.parent, projectId, w + " 新建分镜在同项目");
  eq(created.shots.length, 3, w + " 新建分镜 3 镜");
  deepEq(created.shots.map((s) => s.desc), SHOTS.map((s) => s.text), w + " 3 镜画面与草稿一致");
  deepEq(created.shots.map((s) => s.sec), SHOTS.map((s) => s.seconds), w + " 3 镜时长一致");
  deepEq(created.shots.map((s) => s.size), SHOTS.map((s) => s.size), w + " 3 镜景别一致");
  eq(created.sourceScriptId, scriptId, w + " sourceScriptId 指向脚本");
  ok(!!created.sourceScriptHash, w + " sourceScriptHash 已记录");
  eq(after.docs.find((d) => d.id === scriptId).body, SCRIPT_BODY, w + " 确认后脚本原文不变");
  console.log(w, "confirmed docs", after.docs.map((d) => d.type + ":" + d.name + "(" + d.shots.length + "镜)"));
  ok((await overflow()) <= 0, w + " 确认态无横向溢出");
  await page.screenshot({ path: evidence + w + "-02-confirmed.png" });
  screenshots.push(w + "-02-confirmed.png");

  // —— staged：预置 chat.draft 用户内容后 reload，再发一轮不覆盖 ——
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem("huijing2") || "{}").docs?.length === 2);
  await page.waitForTimeout(500); // 等会话保存防抖落盘，避免覆盖预置草稿
  await page.evaluate(({ scriptId, projectId, rows }) => {
    localStorage.setItem("frame:chat:demo", JSON.stringify([{
      id: scriptId, title: "海边来信 · 脚本 · 助手", input: "",
      scope: { primary: projectId, grants: { [projectId]: "write" } },
      messages: [],
      draft: { title: "用户手写草稿", kind: "分镜", body: "", rows },
    }]));
  }, { scriptId, projectId, rows: USER_ROWS });
  await page.reload();
  await page.locator(".boardChat").waitFor();
  await page.waitForFunction(() =>
    document.querySelector(".modelLine")?.textContent.includes("test-model"));
  const userCard = page.locator('[aria-label="草稿提案"]');
  await userCard.waitFor({ timeout: 15000 });
  ok((await userCard.innerText()).includes("用户手写草稿"), w + " 预置用户草稿已加载");
  eq((await snapshot()).docs.length, 2, w + " reload 后文档数仍 2（种子未覆盖）");

  await sendPrompt("请再根据当前脚本生成一版3镜分镜草稿");
  const proposedCard = page.locator('[aria-label="暂存的新方案"]');
  await proposedCard.waitFor({ timeout: 15000 });
  await page.waitForFunction(() =>
    document.querySelector(".messages")?.textContent.includes("已生成 3 镜分镜草稿") &&
    !document.querySelector(".stopBtn"));
  const proposedText = await proposedCard.innerText();
  ok(proposedText.includes("已有草稿未被覆盖"), w + " staged 卡明示未覆盖");
  ok(proposedText.includes(DRAFT_TITLE), w + " staged 新方案标题");
  eq(await proposedCard.locator(".proposalRows li").count(), 3, w + " staged 新方案 3 镜");
  const draftAfter = await page.locator('[aria-label="草稿提案"]').innerText();
  ok(draftAfter.includes("用户手写草稿"), w + " 原稿标题保留");
  for (const r of USER_ROWS) ok(draftAfter.includes(r.text), w + " 原稿镜头保留：" + r.text.slice(0, 12));
  eq(await page.locator('[aria-label="草稿提案"] .proposalRows li').count(), 2, w + " 原稿仍 2 镜未被新方案替换");
  eq(streamRequests.length, 4, w + " staged 轮 SSE 共 4 次请求");
  const stagedTool = streamRequests[3].body.messages.find((m) => m.role === "tool");
  eq(JSON.parse(stagedTool.content).status, "staged", w + " tool 结果 status=staged");
  const stagedSnap = await snapshot();
  eq(stagedSnap.docs.length, 2, w + " staged 后 store 文档数未变（2）");
  eq(stagedSnap.docs.find((d) => d.id === scriptId).body, SCRIPT_BODY, w + " staged 后脚本原文不变");
  eq(stagedSnap.docs.find((d) => d.id === created.id).shots.length, 3, w + " 已建分镜仍 3 镜");
  ok((await overflow()) <= 0, w + " staged 态无横向溢出");
  await page.evaluate(() => { const el = document.querySelector(".proposals"); if (el) el.scrollTop = 0; });
  await page.waitForTimeout(400); // 等全局按钮颜色过渡走完，截图不拍到禁用态中间色
  await page.screenshot({ path: evidence + w + "-03-staged.png" });
  screenshots.push(w + "-03-staged.png");
  deepEq(unmocked, [], w + " 无未 mock 的 /api 请求");
  console.log(w, "PASS streamRequests=" + streamRequests.length, "csrf=" + csrfHits, "catalog=" + catalogHits);
  await page.close();
}
await browser.close();
server.close();
deepEq(errors, [], "pageerror 0: " + errors.join(" | "));
console.log("agent harness demo PASS assertions=" + assertions + " pageerrors=0 evidence=" + evidence);
console.log("screenshots: " + screenshots.join(", "));
