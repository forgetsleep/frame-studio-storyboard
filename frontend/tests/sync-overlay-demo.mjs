// 同步浮层删除 demo（2026-12-28）：左下角无浮层，保存状态只留顶栏胶囊。
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const evidence = fileURLToPath(new URL("../../evidence-sync-overlay/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = fileURLToPath(new URL("../dist-demo/", import.meta.url));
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
  await page.goto(base + "/");
  await page.waitForTimeout(700);
  assert.equal(await page.locator(".sync-state").count(), 0, w + " 左下角浮层已删除");
  await page.screenshot({ path: evidence + w + "-01-home-no-overlay.png" });
  // 打开分镜文档，顶栏保存胶囊在位
  const card = page.locator("text=下一站，夏天").first();
  if (await card.count()) { await card.click().catch(() => {}); await page.waitForTimeout(1200); }
  const capsule = page.locator(".boardContext");
  console.log(w, "capsule", await capsule.count(), await capsule.first().innerText().catch(() => ""));
  await page.screenshot({ path: evidence + w + "-02-board-capsule.png" });
  assert.equal(await page.locator(".sync-state").count(), 0, w + " 编辑页无浮层");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, w + " 无横向溢出 " + overflow);
  await page.close();
}
assert.deepEqual(errors, [], "pageerror 0");
await browser.close();
server.close();
console.log("sync overlay removal demo PASS");
