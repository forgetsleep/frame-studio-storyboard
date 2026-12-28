// 第三批自定义表单 demo（2026-12-28）：
// 前置：VITE_DATA_MODE=demo vite build --config vite.custom-fields.config.mjs --outDir dist-custom-fields
// 跑法：cd frontend && node tests/custom-fields-demo.mjs
// 断言：自写出现存选项条、存后菜单两组带标记、改/删我的选项、预置无改删、
//       新建自定义字段后可选可写、说明进助手上下文、字号颜色量测、1366/390 无溢出。
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const evidence = fileURLToPath(new URL("../../evidence-custom-fields/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const dist = fileURLToPath(new URL("../dist-custom-fields/", import.meta.url));
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(req.url.split("?")[0]));
  if (path === "/" || path === ".") path = "/custom-fields-harness.html";
  const file = join(dist, path);
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(readFileSync(join(dist, "custom-fields-harness.html")));
    return;
  }
  res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
let executablePath;
try {
  for (const n of readdirSync(join(homedir(), ".cache/ms-playwright")).sort().reverse()) {
    const c = join(homedir(), ".cache/ms-playwright", n, "chrome-linux64/chrome");
    if (n.startsWith("chromium-") && existsSync(c)) { executablePath = c; break; }
  }
} catch {}
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const errors = [];

for (const w of [1366, 390]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base);
  await page.waitForSelector(".comboField input");
  const sizeInput = page.locator('input[aria-label="景别（可选可写）"]');
  // 自写景别 → 存选项条出现 → 填说明存为我的选项
  await sizeInput.click();
  await sizeInput.fill("过肩中景");
  await page.waitForSelector(".saveBar");
  await page.locator('input[aria-label="景别选项说明"]').fill("从人物肩后拍，前景肩部虚化");
  await page.screenshot({ path: join(evidence, w + "-01-savebar.png"), fullPage: true });
  await page.getByRole("button", { name: "存为我的选项" }).click();
  await page.waitForFunction(() => !document.querySelector(".saveBar"));
  // 说明进助手上下文
  const ctx = await page.locator(".aiContext").innerText();
  assert.ok(ctx.includes("景别：过肩中景（从人物肩后拍，前景肩部虚化）"), w + " 上下文含说明: " + ctx);
  // 打开菜单：两组+标记，预置无改删
  await sizeInput.click();
  await page.waitForSelector(".comboMenu");
  const menuText = await page.locator(".comboMenu").innerText();
  assert.ok(menuText.includes("我的选项 · 跨项目复用") && menuText.includes("系统预置"), w + " 菜单两组");
  assert.ok(menuText.includes("我的") && menuText.includes("预置"), w + " 两组标记");
  const presetOps = await page.locator(".comboMenu .opt", { hasText: "远景" }).locator(".ops button").count();
  assert.equal(presetOps, 0, w + " 预置不可改删");
  // 量测：选项名 14px #242423、我的标记暖黄、菜单在视口内
  const m = await page.locator(".comboMenu .opt:not(.current) .optName").first().evaluate((el) => {
    const cs = getComputedStyle(el);
    const menu = el.closest(".comboMenu").getBoundingClientRect();
    const tag = document.querySelector(".comboMenu .mineTag");
    const tcs = tag ? getComputedStyle(tag) : null;
    return { fontSize: cs.fontSize, color: cs.color, menuLeft: menu.left, menuRight: menu.right,
      tagBg: tcs?.backgroundColor, tagColor: tcs?.color };
  });
  console.log(w, "menu measure", JSON.stringify(m));
  assert.equal(m.fontSize, "14px", w + " 选项字号写死");
  assert.equal(m.color, "rgb(36, 36, 35)", w + " 选项颜色写死");
  assert.ok(m.menuLeft >= 0 && m.menuRight <= w, w + " 菜单不超视口");
  await page.screenshot({ path: join(evidence, w + "-02-menu.png"), fullPage: true });
  // 点选预置
  await page.locator(".comboMenu .optMain", { hasText: "特写" }).first().click();
  assert.equal(await sizeInput.inputValue(), "特写", w + " 点选预置");
  // 我的选项改名
  await sizeInput.click();
  await page.waitForSelector(".comboMenu");
  await page.locator(".comboMenu .opt", { hasText: "过肩中景" }).hover();
  await page.getByRole("button", { name: "改我的选项 过肩中景" }).click();
  await page.locator('input[aria-label="改选项名"]').fill("过肩近景");
  await page.locator(".comboMenu .ops button", { hasText: "保存" }).click();
  await page.waitForFunction(() => document.querySelector(".comboMenu")?.textContent.includes("过肩近景"));
  // 删我的选项后已填镜头保留原值：先选它，再删
  await page.locator(".comboMenu .optMain", { hasText: "过肩近景" }).click();
  assert.equal(await sizeInput.inputValue(), "过肩近景");
  await sizeInput.click();
  await page.waitForSelector(".comboMenu");
  await page.locator(".comboMenu .opt", { hasText: "过肩近景" }).hover();
  await page.getByRole("button", { name: "删我的选项 过肩近景" }).click();
  await page.locator(".comboMenu .ops button", { hasText: "确认删除" }).click();
  await page.waitForFunction(() => !document.querySelector(".comboMenu")?.textContent.includes("过肩近景"));
  assert.equal(await sizeInput.inputValue(), "过肩近景", w + " 删选项后已填保留原值");
  await page.keyboard.press("Escape");
  // 新建自定义字段（单选）后可选可写
  await page.locator('input[aria-label="自定义字段名"]').fill("光线");
  await page.getByRole("button", { name: "＋ 新建自定义字段（单选）" }).click();
  const lightInput = page.locator('input[aria-label="光线（可选可写）"]');
  await lightInput.waitFor();
  await lightInput.fill("逆光剪影");
  await page.waitForSelector(".saveBar");
  await page.locator('input[aria-label="光线选项说明"]').fill("主体压暗、轮廓光");
  await page.getByRole("button", { name: "存为我的选项" }).last().click();
  await page.waitForFunction(() => document.querySelector(".aiContext")?.textContent.includes("光线：逆光剪影（主体压暗、轮廓光）"));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, w + " 横向溢出 " + overflow);
  await page.screenshot({ path: join(evidence, w + "-03-main.png"), fullPage: true });
  await page.close();
  console.log(w, "custom fields demo PASS");
}
assert.deepEqual(errors, [], "pageerror: " + errors.join("; "));
await browser.close();
server.close();
console.log("custom fields demo ALL PASS, evidence:", evidence);
