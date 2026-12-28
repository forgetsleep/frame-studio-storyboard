// 星标封面右上 + 状态自定义菜单 demo（2026-12-28）：截图两态/菜单打开 + 量测 + 无原生 select。
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const frontend = fileURLToPath(new URL("../", import.meta.url));
const evidence = fileURLToPath(new URL("../../evidence-star-status/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = "/tmp/star-status-dist";
execSync("npx vite build --config vite.star.config.mjs --outDir " + dist + " --emptyOutDir", { cwd: frontend, env: { ...process.env, VITE_DATA_MODE: "demo" }, stdio: "inherit" });
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(req.url.split("?")[0]));
  if (path === "/" || path === ".") path = "/index.html";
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
const errors = [];
for (const w of [1366, 390]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base + "/star-harness.html");
  await page.waitForTimeout(1200);
  const stars = page.locator(".coverStar");
  console.log(w, "stars", await stars.count(), "nativeSelect", await page.locator("select").count());
  assert.ok(await stars.count() >= 2, "项目架+合集封面星标");
  // hover 显示未星标，截图
  await page.locator(".shelf article").first().hover();
  await page.waitForTimeout(350);
  await page.screenshot({ path: evidence + w + "-01-star-hover.png" });
  // 点击星标 -> 实心常显
  await stars.first().click();
  await page.waitForTimeout(350);
  const on = await stars.first().evaluate((el) => ({ cls: el.className, pressed: el.getAttribute("aria-pressed"), opacity: getComputedStyle(el).opacity }));
  console.log(w, "starOn", on);
  assert.equal(on.pressed, "true");
  await page.mouse.move(10, 850);
  await page.waitForTimeout(300);
  await page.screenshot({ path: evidence + w + "-02-star-on.png" });
  // 打开状态菜单
  const pill = page.locator(".cards .design-select-button.pill").first();
  await pill.scrollIntoViewIfNeeded();
  await pill.click();
  await page.waitForTimeout(350);
  const menu = page.locator(".design-select-menu").first();
  assert.ok(await menu.isVisible(), "状态菜单打开");
  const m = await menu.evaluate((el) => { const cs = getComputedStyle(el); const b = el.querySelector("button"); const bs = getComputedStyle(b); return { bg: cs.backgroundColor, itemFont: bs.fontSize, itemColor: bs.color, items: el.querySelectorAll("button").length, dots: el.querySelectorAll(".dsDot").length }; });
  console.log(w, "menu", m);
  assert.equal(m.items, 5); assert.equal(m.dots, 5); assert.equal(m.itemFont, "14px");
  await page.screenshot({ path: evidence + w + "-03-status-menu.png" });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".design-select-menu").count(), 0, "Esc 关闭");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, "无横向溢出 " + overflow);
  await page.close();
}
// AI 设置中心两页签截图（接口路由 mock 仅供截图）
for (const w of [1366, 390]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/api/frame/assistant/settings/installed", (r) => r.fulfill({ json: ["qwen3:8b", "qwen3:4b"] }));
  await page.route("**/api/frame/assistant/settings", (r) => r.fulfill({ json: { selected: "ollama", defaultModel: "qwen3:4b", profiles: { ollama: { model: "qwen3:4b", hasKey: false } } } }));
  await page.route("**/api/ai/images/session", (r) => r.fulfill({ json: { server: false, custom: false, model: "gemini-2.5-flash-image" } }));
  await page.goto(base + "/star-harness.html?ai=1");
  await page.waitForTimeout(900);
  assert.ok(await page.locator(".mcModel.on").isVisible(), "模型卡片选中态");
  const btn = await page.locator(".mcBtn.primary").evaluate((el) => { const cs = getComputedStyle(el); return { bg: cs.backgroundColor, color: cs.color, font: cs.fontSize }; });
  console.log(w, "aiPrimary", btn);
  assert.equal(btn.bg, "rgb(49, 91, 219)"); assert.equal(btn.font, "15px");
  assert.equal(await page.locator("dialog select").count(), 0, "弹窗无原生 select");
  await page.screenshot({ path: evidence + w + "-04-ai-text.png" });
  await page.getByRole("tab", { name: /画面生成/ }).click();
  await page.waitForTimeout(450);
  assert.ok(await page.locator(".drawCurrent").isVisible(), "画面页签");
  await page.screenshot({ path: evidence + w + "-05-ai-image.png" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, "AI 弹窗无横向溢出 " + overflow);
  await page.close();
}
await browser.close(); server.close();
assert.deepEqual(errors, [], "pageerror " + errors.join(";"));
console.log("star-status demo PASS evidence=" + evidence);
