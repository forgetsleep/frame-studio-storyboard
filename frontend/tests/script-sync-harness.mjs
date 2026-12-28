// ScriptSync 原型验收（2026-12-28）：真实 ScriptSync 组件挂 harness 入口
// （demo 构建，种子：脚本改 2 处 + 镜头手动改 1 处），Playwright 断言：
// 入口单处且徽标=3；面板列出受影响镜头 2/3/4 与关联复核镜 1；
// pull（镜2旁白）/push（镜3旁白回写脚本）/keep（镜4画面保留）应用后
// 数据正确、变化清零；恢复旧快照后 syncState/sourceScriptId 不残留、入口消失。
// 截图存 evidence-script-sync/。复跑：cd frontend && node tests/script-sync-harness.mjs
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const evidence = fileURLToPath(new URL("../../evidence-script-sync/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = "/tmp/script-sync-dist";
execSync(
  "npx vite build --config vite.script-sync.config.mjs --outDir " + dist + " --emptyOutDir",
  { cwd: frontend, env: { ...process.env, VITE_DATA_MODE: "demo" }, stdio: "inherit" },
);
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(req.url.split("?")[0]));
  if (path === "/" || path === ".") path = "/script-sync-harness.html";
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
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => d.accept());
let assertions = 0;
const ok = (cond, msg) => { assertions++; assert.ok(cond, msg); console.log("PASS", msg); };

await page.goto(base + "/script-sync-harness.html");
await page.waitForSelector(".sync-entry");
ok((await page.locator(".sync-entry").count()) === 1, "入口只留脚本页一处");
await page.waitForFunction(
  () => document.querySelector(".sync-entry .badge")?.textContent === "3",
);
ok(true, "入口徽标=3（受影响 3 镜）");
await page.screenshot({ path: evidence + "01-script-page-entry.png" });

await page.click(".sync-entry");
await page.waitForSelector("dialog.sync[open] article");
const dialogText = await page.locator("dialog.sync").innerText();
ok(dialogText.includes("直接变化 3 镜"), "面板汇总直接变化 3 镜");
ok(dialogText.includes("关联复核 1 镜"), "面板汇总关联复核 1 镜");
for (const label of ["第 2 镜", "第 3 镜", "第 4 镜"])
  ok(dialogText.includes(label), "受影响镜头列出 " + label);
ok(dialogText.includes("与镜 2 共用角色 · 小满"), "镜1 关联复核提示");
ok(dialogText.includes("她沿礁石跑向灯塔"), "现在脚本原文可见");
ok(dialogText.includes("海鸥陪她飞了一站"), "当前镜头手动改动可见");

await page.screenshot({ path: evidence + "02-sync-panel-top.png" });
// pull 镜2旁白 / push 镜3旁白 / keep 镜4画面
const article = (no) =>
  page.locator("dialog.sync article", { hasText: "第 " + no + " 镜" }).first();
await article(2).getByRole("button", { name: "脚本 → 镜头" }).click();
await article(3).getByRole("button", { name: /镜头 → 脚本/ }).click();
await article(4).getByRole("button", { name: "保留镜头" }).click();
ok(
  (await page.locator("dialog.sync .primary").innerText()).includes("应用所选 3 项"),
  "已选 3 项 pull/push/keep",
);
await page.screenshot({ path: evidence + "03-sync-panel-choices.png" });

await page.click("dialog.sync .primary");
await page.waitForFunction(() =>
  document.querySelector("dialog.sync footer")?.textContent?.includes("已保存"),
);
ok(true, "应用后提示已保存（历史版本已存）");
const data = await page.evaluate(() => JSON.parse(localStorage.getItem("huijing2")));
const script = data.docs.find((d) => d.type === "脚本");
const board = data.docs.find((d) => d.type === "分镜");
ok(board.shots[1].voice === "她沿礁石跑向灯塔，信封被海风吹得猎猎作响。", "pull 生效：镜2旁白跟随脚本");
ok(script.body.split("\n")[2] === "海鸥陪她飞了一站，汽笛声越来越近。", "push 生效：镜3旁白回写脚本第3行");
ok(board.shots[3].desc === "纸船放进潮水，夕阳金光。", "keep 生效：镜4画面保留原样");
ok(
  board.syncState.links[3].protected?.includes("desc"),
  "keep 标 protected",
);
const summary = await page.locator("dialog.sync .summary").first().innerText();
ok(summary.includes("直接变化 0 镜"), "应用后变化清零: " + summary.trim());
await page.screenshot({ path: evidence + "04-after-apply.png" });

// 版本恢复不残留：旧快照无 syncState/sourceScript*，恢复后字段清掉、入口消失
await page.evaluate(() => window.__restoreLegacy());
await page.waitForFunction(() => {
  const d = JSON.parse(localStorage.getItem("huijing2"));
  const b = d.docs.find((x) => x.type === "分镜");
  return b && !b.syncState && !b.sourceScriptId;
});
ok(true, "恢复旧快照后 syncState/sourceScriptId 不残留");
await page.keyboard.press("Escape");
await page.waitForFunction(() => !document.querySelector(".sync-entry"));
ok(true, "关联清除后脚本页入口消失（无关联分镜不显示）");

const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
);
ok(!overflow, "无横向溢出");
ok(errors.length === 0, "pageerror 0" + (errors.length ? ": " + errors.join("; ") : ""));
await browser.close();
server.close();
console.log(`script-sync harness: ${assertions} assertions PASS, screenshots in ${evidence}`);
