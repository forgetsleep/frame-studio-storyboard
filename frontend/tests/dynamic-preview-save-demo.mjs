// 动态预览页保存状态专项验收（2026-12-28 Julian 追加）：
// 非 demo 构建 + 接口拦截种子工作空间，在动态预览页（mode=动态分镜）真实编辑驱动三态：
// 顶栏绿胶囊基准款式固定显示且只一处、右侧镜头信息与播放条零散落同步文案、
// 保存中橙点/失败红+重试/重试回已保存、1366/390 截图与无溢出。
// 跑法：cd frontend && node tests/dynamic-preview-save-demo.mjs（自带构建）
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const frontend = fileURLToPath(new URL("../", import.meta.url));
const evidence = fileURLToPath(new URL("../../evidence-dynamic-preview-save/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = "/tmp/dynamic-preview-save-dist";
execSync("npx vite build --outDir " + dist + " --emptyOutDir", { cwd: frontend, stdio: "inherit" });
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon" };
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(req.url.split("?")[0]));
  if (path === "/" || path === ".") path = "/index.html";
  const file = join(dist, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(200, { "content-type": "text/html" }); res.end(readFileSync(join(dist, "index.html"))); return; }
  res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
let executablePath;
try { for (const n of readdirSync(join(homedir(), ".cache/ms-playwright")).sort().reverse()) { const c = join(homedir(), ".cache/ms-playwright", n, "chrome-linux64/chrome"); if (n.startsWith("chromium-") && existsSync(c)) { executablePath = c; break; } } } catch {}
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const errors = [];
const shot = (i, title, voice) => ({
  id: "shot" + i, title, voice, dialogue: "", desc: "画面 " + i, size: "大远景", cast: "列车",
  sound: "浪声", sub: "", sec: 3, images: ["./coast/" + i + ".svg"], rev: 0, locked: false,
  comments: [], attachments: [], imageHistory: [], prompt: "", mentions: {}, status: "",
  angle: "平视", negative: "", edit: "", custom: "", reference: "", camera: "固定", style: "手绘",
});
const seed = {
  workspaceId: "ws-dynamic", revision: 1,
  projects: [{ id: "coast", name: "海岸线计划", parent: "", brief: "", archived: false, participantIds: [], approverIds: [], leaderId: "", creatorId: "me", coverAssetId: "", time: 1 }],
  docs: [{
    id: "summer", name: "下一站，夏天", parent: "coast", type: "分镜", status: "草稿", time: 1,
    comments: [], version: 1, versionName: "", timeline: { loop: false, captions: true, magnify: 1 },
    tracks: [], body: "", dual: false, visual: "", sourceScriptId: "", sourceScriptHash: "", sourceShotHash: "",
    order: ["title", "voice", "dialogue", "desc", "size", "cast", "sound", "sub"], hidden: [],
    selected: "shot0",
    shots: [shot(0, "沿海列车", "夏天，从第一班车开始。"), shot(1, "靠窗的座位", "我选了靠海的那一边。"), shot(2, "白色的翅膀", "海鸥陪我们飞了一站。")],
  }],
  preferences: { welcome: false },
};
const SYNC_COPY = /已保存|服务器已同步|等待保存|正在保存|未保存|尚未同步|本地演示模式|保存失败|当前稿已保存/;
async function residual(page, selector) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return "(missing " + sel + ")";
    const clone = root.cloneNode(true);
    clone.querySelectorAll(".savePill").forEach((el) => el.remove());
    return clone.innerText || "";
  }, selector);
}
async function assertClean(page, w, state) {
  assert.equal(await page.locator(".savePill:visible").count(), 1, w + " " + state + " 胶囊只一处");
  assert.equal(await page.locator(".focusbar .savePill:visible").count(), 1, w + " " + state + " 胶囊在聚焦顶栏");
  for (const [sel, name] of [[".focus .panel", "右侧镜头信息"], [".focus .timeline", "播放条"], [".focus", "动态预览整页"]]) {
    const text = await residual(page, sel);
    assert.ok(!SYNC_COPY.test(text), w + " " + state + " " + name + " 无散落同步文案，残留=" + (text.match(SYNC_COPY) || [])[0]);
  }
  const toast = await page.locator(".toast:visible").allInnerTexts().catch(() => []);
  assert.ok(!SYNC_COPY.test(toast.join(" ")), w + " " + state + " 无同步 toast 残留: " + toast.join(" | "));
}
async function pillInfo(page) {
  return page.locator(".focusbar .savePill").evaluate((el) => {
    const cs = getComputedStyle(el);
    const dot = el.querySelector(".savePillDot");
    return {
      text: el.textContent.trim(), cls: el.className, color: cs.color, bg: cs.backgroundColor,
      fontSize: cs.fontSize, radius: cs.borderRadius, hasCheck: !!el.querySelector("svg"),
      dotBg: dot ? getComputedStyle(dot).backgroundColor : "",
      dotAnim: dot ? getComputedStyle(dot).animationName : "",
      retry: !!el.querySelector(".savePillRetry"),
    };
  });
}
for (const w of [1366, 390]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  let putMode = "ok", revision = 1;
  await page.route("**/api/**", async (route) => {
    const url = route.request().url(), method = route.request().method();
    const json = (data, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
    if (url.includes("/api/auth/setup")) return json({ needsSetup: false });
    if (url.includes("/api/auth/me")) return json({ id: "me", username: "julian", displayName: "Julian", role: "OWNER" });
    if (url.includes("/api/auth/csrf")) return json({ token: "test" });
    if (url.includes("/api/workspaces") && url.includes("/members"))
      return json([{ id: "me", displayName: "Julian", email: "", role: "OWNER", job: "", joined: "" }]);
    if (url.includes("/api/workspaces"))
      return json([{ id: "ws-dynamic", name: "个人工作空间", role: "OWNER", type: "PERSONAL", revision, description: "", avatar: "" }]);
    if (url.includes("/api/me/invitations")) return json([]);
    if (url.includes("/api/frame/stars")) return json({ stars: [] });
    if (url.includes("/api/frame/workspace")) {
      if (method === "PUT") {
        if (putMode === "hang") await new Promise((r) => setTimeout(r, 1800));
        if (putMode === "fail") return json({ message: "服务暂时不可用" }, 500);
        return json({ revision: ++revision });
      }
      return json({ ...seed, revision });
    }
    return json({});
  });
  await page.goto(base + "/#/board/summer?play=1");
  await page.locator(".focus.animatic .focusbar .savePill").waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  // 基准款式：绿胶囊固定显示（已保存绿勾、12px、999 圆角、浅绿玻璃底）
  let m = await pillInfo(page);
  console.log(w, "saved", JSON.stringify(m));
  assert.match(m.cls, /\bsaved\b/, w + " 已保存态 class");
  assert.match(m.text, /^已保存/, w + " 已保存文案");
  assert.equal(m.color, "rgb(20, 102, 60)", w + " 绿字 #14663c");
  assert.ok(m.hasCheck, w + " 绿勾在位");
  assert.equal(m.fontSize, "12px"); assert.equal(m.radius, "999px");
  await assertClean(page, w, "saved");
  const focusCtx = await page.locator(".focusContext").innerText();
  console.log(w, "focusContext", focusCtx);
  assert.ok(!focusCtx.includes("正在编辑"), w + " 动态预览右侧不写正在编辑: " + focusCtx);
  await page.screenshot({ path: evidence + w + "-dynamic-preview.png" });
  // 保存中：真实编辑右侧镜头标题，PUT 挂起
  putMode = "hang";
  await page.getByLabel("镜头标题", { exact: true }).fill("沿海列车 · 改");
  await page.waitForFunction(() => document.querySelector(".focusbar .savePill")?.classList.contains("pending"), null, { timeout: 10000 });
  m = await pillInfo(page);
  console.log(w, "pending", JSON.stringify(m));
  assert.match(m.text, /等待保存|正在保存/); assert.equal(m.dotBg, "rgb(217, 123, 47)");
  await assertClean(page, w, "pending");
  await page.screenshot({ path: evidence + w + "-dynamic-pending.png" });
  putMode = "ok";
  await page.waitForFunction(() => document.querySelector(".focusbar .savePill")?.textContent.includes("服务器已同步"), null, { timeout: 15000 });
  await assertClean(page, w, "saved-again");
  // 失败：PUT 500，红胶囊+重试，右侧/播放条仍零文案
  putMode = "fail";
  await page.getByLabel("镜头标题", { exact: true }).fill("沿海列车 · 再改");
  await page.waitForFunction(() => document.querySelector(".focusbar .savePill")?.classList.contains("failed"), null, { timeout: 15000 });
  m = await pillInfo(page);
  console.log(w, "failed", JSON.stringify(m));
  assert.match(m.text, /未保存到服务器/); assert.equal(m.color, "rgb(155, 44, 31)"); assert.ok(m.retry, w + " 重试按钮");
  await assertClean(page, w, "failed");
  await page.screenshot({ path: evidence + w + "-dynamic-failed.png" });
  // 重试走真实保存回到绿胶囊，且不弹重复已保存 toast
  putMode = "ok";
  await page.locator(".savePillRetry").click();
  await page.waitForFunction(() => document.querySelector(".focusbar .savePill")?.textContent.includes("服务器已同步"), null, { timeout: 15000 });
  await page.waitForTimeout(400);
  m = await pillInfo(page);
  assert.match(m.cls, /\bsaved\b/); assert.equal(m.color, "rgb(20, 102, 60)");
  await assertClean(page, w, "retry-saved");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, w + " 无横向溢出 " + overflow);
  console.log(w, "dynamic preview save PASS overflow", overflow);
  await page.close();
}
assert.deepEqual(errors, [], "pageerror 0: " + errors.join(" | "));
await browser.close(); server.close();
console.log("dynamic preview save demo PASS evidence=" + evidence);
