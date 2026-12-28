// 服务器状态胶囊三态 demo（2026-12-28 Julian 状态栏统一+首页固定常驻纠正）：
// 前置：VITE_DATA_MODE=demo vite build --outDir dist-demo
//       vite build --config vite.save-pill.config.mjs --outDir dist-save-pill
// 跑法：cd frontend && node tests/save-pill-demo.mjs
// 断言：三态文案/颜色/字号量测、防黑块（对比度≥4.5）、失败重试真实保存回到已保存、
//       demo 首页顶栏胶囊常显且滚动不消失、编辑页/动态分镜/脚本同一屏只一处胶囊、
//       时间轴与右侧无重复文案、双尺寸无溢出。
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const evidence = fileURLToPath(new URL("../../evidence-save-pill/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
function serve(dist) {
  const server = createServer((req, res) => {
    let path = normalize(decodeURIComponent(req.url.split("?")[0]));
    if (path === "/" || path === ".") path = "/index.html";
    const file = join(dist, path);
    if (!existsSync(file) || !statSync(file).isFile()) { const idx = join(dist, "index.html"); res.writeHead(200, { "content-type": "text/html" }); res.end(readFileSync(idx)); return; }
    res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ server, base: "http://127.0.0.1:" + server.address().port })));
}
const harness = await serve(fileURLToPath(new URL("../dist-save-pill/", import.meta.url)));
const demoApp = await serve(fileURLToPath(new URL("../dist-demo/", import.meta.url)));
let executablePath;
try { for (const n of readdirSync(join(homedir(), ".cache/ms-playwright")).sort().reverse()) { const c = join(homedir(), ".cache/ms-playwright", n, "chrome-linux64/chrome"); if (n.startsWith("chromium-") && existsSync(c)) { executablePath = c; break; } } } catch {}
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const errors = [];
const contrast = (fg, bg) => {
  const lum = (c) => { const [r, g, b] = c.match(/\d+/g).slice(0, 3).map((v) => { v = Number(v) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};
async function measure(page, label) {
  const m = await page.locator(".savePill").first().evaluate((el) => {
    const cs = getComputedStyle(el);
    const retry = el.querySelector(".savePillRetry");
    const dot = el.querySelector(".savePillDot");
    return {
      text: el.textContent.trim(), cls: el.className, fontSize: cs.fontSize, color: cs.color,
      bg: cs.backgroundColor, radius: cs.borderRadius, width: el.getBoundingClientRect().width,
      dotBg: dot ? getComputedStyle(dot).backgroundColor : "", dotAnim: dot ? getComputedStyle(dot).animationName : "",
      hasCheck: !!el.querySelector("svg"),
      retry: retry ? { text: retry.textContent.trim(), color: getComputedStyle(retry).color, bg: getComputedStyle(retry).backgroundColor, fontSize: getComputedStyle(retry).fontSize } : null,
    };
  });
  console.log(label, JSON.stringify(m), "contrast", contrast(m.color, m.bg).toFixed(2));
  assert.equal(m.fontSize, "12px", label + " 字号写死 12px（不继承 28px 标题）");
  assert.ok(contrast(m.color, m.bg) >= 4.5, label + " 文字对比度防黑块/看不清");
  return m;
}
for (const w of [1366, 390]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(harness.base + "/save-pill-harness.html");
  await page.locator(".savePill").waitFor();
  // 已保存绿勾
  let m = await measure(page, w + " saved");
  assert.match(m.text, /已保存 · 服务器已同步/); assert.ok(m.hasCheck, "绿勾在位");
  assert.equal(m.color, "rgb(20, 102, 60)");
  await page.screenshot({ path: evidence + w + "-01-saved.png" });
  // 保存中橙点呼吸
  await page.evaluate(() => window.__setSaveState("pending"));
  await page.waitForTimeout(150);
  m = await measure(page, w + " pending");
  assert.match(m.text, /正在保存/); assert.equal(m.dotBg, "rgb(217, 123, 47)"); assert.match(m.dotAnim, /^savePillBreath/);
  await page.screenshot({ path: evidence + w + "-02-pending.png" });
  // 失败红+重试，长文案截断不溢出
  await page.evaluate(() => window.__setSaveState("failed"));
  await page.waitForTimeout(150);
  m = await measure(page, w + " failed");
  assert.match(m.text, /未保存到服务器/); assert.equal(m.color, "rgb(155, 44, 31)");
  assert.ok(m.retry && m.retry.text === "重试" && m.retry.fontSize === "12px", "重试按钮");
  assert.ok(contrast(m.retry.color, m.retry.bg) >= 4.5, "重试按钮对比度");
  await page.screenshot({ path: evidence + w + "-03-failed.png" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, w + " harness 无横向溢出 " + overflow);
  // 点重试走真实保存（接口拦截成功）回到已保存
  await page.locator(".savePillRetry").click();
  await page.waitForFunction(() => document.querySelector(".savePill")?.textContent.includes("服务器已同步"), null, { timeout: 10000 });
  console.log(w, "retry -> saved PASS");
  await page.close();

  // demo 应用：同一屏只一处胶囊
  const app = await browser.newPage({ viewport: { width: w, height: 900 } });
  app.on("pageerror", (e) => errors.push(String(e)));
  await app.goto(demoApp.base + "/");
  await app.waitForTimeout(800);
  // 首页固定常驻：已保存态（demo 为本地演示模式）也常显，顶栏内只一处
  assert.equal(await app.locator(".savePill:visible").count(), 1, w + " 首页胶囊常显只一处");
  assert.equal(await app.locator(".homeTopBar .savePill:visible").count(), 1, w + " 首页胶囊在固定顶栏");
  const pillBox1 = await app.locator(".homeTopBar .savePill").boundingBox();
  console.log(w, "home pill", await app.locator(".savePill:visible").first().innerText(), JSON.stringify(pillBox1));
  assert.ok(pillBox1 && pillBox1.y >= 0 && pillBox1.y + pillBox1.height <= 90, w + " 首页胶囊在顶栏高度内");
  await app.screenshot({ path: evidence + w + "-00-home.png" });
  // 内容区滚动后胶囊位置不变（不随滚动消失）
  const scrolled = await app.evaluate(() => {
    const sc = document.querySelector(".homeScroll");
    if (!sc) return -1;
    // demo 首页内容不足一屏时注入占位撑长，模拟真实项目多时滚动（仅测试 DOM）
    if (sc.scrollHeight <= sc.clientHeight) {
      const spacer = document.createElement("div");
      spacer.id = "save-pill-scroll-spacer";
      spacer.style.height = "1200px";
      sc.appendChild(spacer);
    }
    sc.scrollTop = sc.scrollHeight;
    return sc.scrollTop;
  });
  await app.waitForTimeout(300);
  const pillBox2 = await app.locator(".homeTopBar .savePill").boundingBox();
  console.log(w, "home scrolled", scrolled, JSON.stringify(pillBox2));
  assert.ok(scrolled > 0, w + " 首页内容区可滚动");
  assert.ok(pillBox2 && Math.abs(pillBox2.y - pillBox1.y) < 1 && Math.abs(pillBox2.x - pillBox1.x) < 1, w + " 滚动后胶囊固定不动");
  assert.equal(await app.locator(".savePill:visible").count(), 1, w + " 滚动后胶囊仍常显");
  await app.screenshot({ path: evidence + w + "-00-home-scrolled.png" });
  const homeOverflow = await app.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(homeOverflow <= 0, w + " 首页无横向溢出 " + homeOverflow);
  // 顶栏搜索仍可用且胶囊不消失
  await app.locator('.homeTopBar button[title="搜索"]').click();
  await app.locator(".homeTopBar .search").waitFor();
  assert.equal(await app.locator(".homeTopBar .savePill:visible").count(), 1, w + " 打开搜索后胶囊仍常显");
  await app.goto(demoApp.base + "/#/board/summer");
  await app.waitForTimeout(1200);
  assert.equal(await app.locator(".savePill:visible").count(), 1, w + " 编辑页胶囊只一处");
  console.log(w, "board pill", await app.locator(".savePill:visible").first().innerText());
  await app.screenshot({ path: evidence + w + "-04-board.png" });
  // 进动态分镜：聚焦顶栏一处，播放条与右侧镜头文本无重复文案
  await app.goto(demoApp.base + "/#/board/summer?play=1");
  await app.reload();
  await app.waitForTimeout(1200);
  const visiblePills = await app.locator(".savePill:visible").count();
  console.log(w, "dynamic visible pills", visiblePills);
  assert.equal(visiblePills, 1, w + " 动态分镜胶囊只一处");
  const timelineText = await app.locator(".timeline").first().innerText().catch(() => "");
  assert.ok(!/已保存|服务器已同步|本地演示模式/.test(timelineText), w + " 播放条无重复保存文案: " + timelineText.slice(0, 120));
  const focusCtx = await app.locator(".focusContext").first().innerText().catch(() => "");
  assert.ok(!/已保存|服务器已同步|本地演示模式/.test(focusCtx), w + " 右侧镜头信息无重复保存文案: " + focusCtx);
  await app.screenshot({ path: evidence + w + "-05-dynamic.png" });
  const ov2 = await app.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(ov2 <= 0, w + " demo 无横向溢出 " + ov2);
  // 脚本页同一胶囊只一处
  await app.goto(demoApp.base + "/#/script/story");
  await app.waitForTimeout(1000);
  assert.equal(await app.locator(".savePill:visible").count(), 1, w + " 脚本页胶囊只一处");
  console.log(w, "script pill", await app.locator(".savePill:visible").first().innerText());
  await app.screenshot({ path: evidence + w + "-06-script.png" });
  await app.close();
}
assert.deepEqual(errors, [], "pageerror 0: " + errors.join(" | "));
await browser.close();
harness.server.close(); demoApp.server.close();
console.log("save status pill demo PASS");
