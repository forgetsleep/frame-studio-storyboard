// 团队版 Figma 版本历史 demo harness：VITE_DATA_MODE=demo 构建 + 本机快照种子，
// Playwright 截图抽屉/差异/批准检查单（1366 + 390），断言无横向溢出、pageerror 为 0。
// 用法：node tests/team-version-demo.mjs（截图写入 ../../../evidence/）
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const evidence =
  process.env.TEAM_VERSION_EVIDENCE ||
  fileURLToPath(new URL("../../../evidence/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = "/tmp/team-version-demo-dist";
console.log("building demo…");
execSync("npx vite build --outDir " + dist + " --emptyOutDir", {
  cwd: frontend,
  env: { ...process.env, VITE_DATA_MODE: "demo" },
  stdio: "inherit",
});
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(req.url.split("?")[0]));
  if (path === "/" || path === ".") path = "/index.html";
  const file = join(dist, path);
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
console.log("serving", base, "evidence", evidence);

// 本机只有完整 Chromium（无 headless shell）时用 executablePath 兜底。
const { readdirSync } = await import("node:fs");
const { homedir } = await import("node:os");
let executablePath = process.env.FRAME_BROWSER_PATH || undefined;
if (!executablePath) {
  try {
    const dir = join(homedir(), ".cache/ms-playwright");
    for (const name of readdirSync(dir).sort().reverse()) {
      const candidate = join(dir, name, "chrome-linux64/chrome");
      if (name.startsWith("chromium-") && existsSync(candidate)) {
        executablePath = candidate;
        break;
      }
    }
  } catch {}
}
const browser = await chromium.launch(
  executablePath ? { executablePath } : {},
);
const errors = [];
async function seed(page) {
  await page.goto(base + "/#/board/summer");
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const raw = JSON.parse(localStorage.getItem("huijing2"));
    const doc = raw.docs.find((d) => d.id === "summer");
    doc.version = 3;
    doc.status = "审阅中";
    doc.comments = [
      { id: "c-doc", text: "客户说结尾要再收一点", done: false, offset: null, version: 2 },
    ];
    doc.shots[0].comments = [
      { id: "c1", text: "第一镜旁白太干，需要画面感", done: false, offset: null, version: 2 },
      { id: "c2", text: "开场海浪声保留", done: true, offset: null, version: 2, resolvedInVersion: 3 },
    ];
    doc.shots[1].comments = [
      { id: "c3", text: "公路这镜节奏可以再慢一点", done: false, offset: null, version: 3 },
    ];
    localStorage.setItem("huijing2", JSON.stringify(raw));
    const clone = (v) => JSON.parse(JSON.stringify(v));
    const v1 = clone(doc);
    v1.version = 1;
    v1.status = "已批准";
    v1.shots = v1.shots.slice(0, 3);
    v1.shots[0].voice = "夏天，从第一班车开始。";
    v1.shots[0].sec = 2;
    const v2 = clone(doc);
    v2.version = 2;
    v2.status = "审阅中";
    v2.shots = v2.shots.slice(0, 4);
    v2.shots[0].voice = "一个人背着背包走出车站，阳光洒在站台上。";
    v2.shots[0].sec = 3.5;
    v2.shots[3].title = "日落告别";
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("huijing-history", 1);
      r.onupgradeneeded = () => {
        const s = r.result.createObjectStore("versions", {
          keyPath: ["data.id", "data.version"],
        });
        s.createIndex("document", "data.id");
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("versions", "readwrite");
      const store = tx.objectStore("versions");
      store.put({ data: v1, at: Date.now() - 86400000, note: "首版分镜", name: "首版分镜", authorName: "Julian" });
      store.put({ data: v2, at: Date.now() - 3600000, note: "按客户意见补结尾镜", name: "客户反馈修改", authorName: "阿哲" });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await page.waitForTimeout(800);
}
async function noOverflow(page, label) {
  const m = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    drawer: (() => {
      const el = document.querySelector(".tv-drawer");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    })(),
    dialog: (() => {
      const el = document.querySelector(".tv-dialog");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    })(),
  }));
  assert.ok(
    m.scrollWidth <= m.innerWidth + 1,
    label + " 横向溢出 scrollWidth=" + m.scrollWidth + " innerWidth=" + m.innerWidth,
  );
  if (m.drawer)
    assert.ok(
      m.drawer.left >= -1 && m.drawer.right <= m.innerWidth + 1,
      label + " 抽屉超框 " + JSON.stringify(m.drawer),
    );
  if (m.dialog)
    assert.ok(
      m.dialog.left >= -1 && m.dialog.right <= m.innerWidth + 1,
      label + " 弹窗超框 " + JSON.stringify(m.dialog),
    );
  console.log("no-overflow", label, JSON.stringify(m));
}
async function run(width, tag) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(tag + ": " + e.message));
  page.on("dialog", (d) => d.accept());
  await seed(page);
  // 胶囊 aria-label 为「版本」，按可见文案定位。
  const capsule = page.locator("button.version", { hasText: "版本历史 · v3" });
  try {
    await capsule.first().waitFor({ timeout: 10000 });
  } catch (e) {
    console.log("DEBUG url", page.url());
    console.log("DEBUG body", (await page.locator("body").innerText()).slice(0, 1500));
    await page.screenshot({ path: join(evidence, tag + "-debug.png") });
    throw e;
  }
  await page.screenshot({ path: join(evidence, tag + "-closed.png") });
  // 入口在顶栏右侧：胶囊中心应在视口右半（390 窄屏顶栏拥挤，只断言桌面）。
  if (width > 640) {
    const box = await capsule.first().boundingBox();
    assert.ok(box && box.x + box.width / 2 > width / 2, tag + " 版本入口应在顶栏右侧 " + JSON.stringify(box));
  }
  await capsule.first().click();
  await page.locator(".tv-drawer").waitFor();
  await page.waitForTimeout(400);
  if (width > 640) {
    // 面板 in-flow 占位：网格右缘不得伸进面板左缘（不遮挡镜头）。
    const geo = await page.evaluate(() => {
      const d = document.querySelector(".tv-drawer").getBoundingClientRect();
      const frames = [...document.querySelectorAll(".frame")].map((f) => f.getBoundingClientRect());
      const main = document.querySelector("main.board").getBoundingClientRect();
      return { drawerLeft: d.left, drawerWidth: d.width, mainRight: main.right,
        frameRight: Math.max(...frames.map((r) => r.right)) };
    });
    assert.ok(geo.mainRight <= geo.drawerLeft + 1, tag + " 网格区被面板覆盖 " + JSON.stringify(geo));
    assert.ok(geo.frameRight <= geo.drawerLeft + 1, tag + " 镜头卡被面板遮挡 " + JSON.stringify(geo));
    console.log("no-cover", tag, JSON.stringify(geo));
  }
  // 再点入口关闭、再点重开（toggle）；390 全宽覆盖时用面板关闭按钮。
  if (width > 640) await capsule.first().click();
  else await page.getByRole("button", { name: "关闭版本历史" }).click();
  await page.locator(".tv-drawer").waitFor({ state: "detached" });
  await page.screenshot({ path: join(evidence, tag + "-toggled-closed.png") });
  await capsule.first().click();
  await page.locator(".tv-drawer").waitFor();
  await page.getByText("客户反馈修改").first().waitFor();
  await page.getByText("演示模式").first().waitFor();
  await page.waitForTimeout(400);
  await noOverflow(page, tag + "-drawer");
  await page.screenshot({ path: join(evidence, tag + "-drawer.png") });

  // 差异：点 v2 的摘要胶囊展开清单
  const chip = page.locator(".tv-node.milestone .tv-chip").first();
  await chip.click();
  await page.locator(".tv-diffbox").waitFor();
  await page.waitForTimeout(300);
  await noOverflow(page, tag + "-diff");
  await page.screenshot({ path: join(evidence, tag + "-diff.png") });

  // 勾选两节点对比
  const picks = page.locator(".tv-pick");
  await picks.nth(0).click();
  await picks.nth(1).click();
  await page.locator(".tv-compare").first().waitFor();
  assert.match(await page.locator(".tv-compare").first().innerText(), /对比/);
  await page.getByRole("button", { name: "清除勾选" }).click();

  // 批准检查单（demo 可看、确认禁用）
  await page.getByRole("button", { name: "批准", exact: true }).first().click();
  await page.locator(".tv-dialog").waitFor();
  assert.match(await page.locator(".tv-dialog").innerText(), /批准前检查单/);
  assert.match(await page.locator(".tv-dialog").innerText(), /未解决评论/);
  assert.equal(
    await page.getByRole("button", { name: "确认批准" }).isDisabled(),
    true,
    "demo 确认批准应禁用",
  );
  await page.waitForTimeout(300);
  await noOverflow(page, tag + "-checklist");
  await page.screenshot({ path: join(evidence, tag + "-checklist.png") });
  await page.getByRole("button", { name: "取消" }).click();

  // 只读预览旧版 + 黄条 + 回到当前
  await page.getByRole("button", { name: "查看此版" }).first().click();
  await page.getByText(/正在查看旧版本 · 只读/).waitFor();
  await page.screenshot({ path: join(evidence, tag + "-preview.png") });
  // 固定抽屉覆盖黄条右侧按钮：关抽屉后点「回到当前版本」，再重开验评论跨版。
  await page.getByRole("button", { name: "关闭版本历史" }).click();
  await page.getByRole("button", { name: "回到当前版本" }).first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(evidence, tag + "-closed.png") });
  // 入口在顶栏右侧：胶囊中心应在视口右半（390 窄屏顶栏拥挤，只断言桌面）。
  if (width > 640) {
    const box = await capsule.first().boundingBox();
    assert.ok(box && box.x + box.width / 2 > width / 2, tag + " 版本入口应在顶栏右侧 " + JSON.stringify(box));
  }
  await capsule.first().click();
  await page.locator(".tv-drawer").waitFor();
  await page.waitForTimeout(400);
  if (width > 640) {
    // 面板 in-flow 占位：网格右缘不得伸进面板左缘（不遮挡镜头）。
    const geo = await page.evaluate(() => {
      const d = document.querySelector(".tv-drawer").getBoundingClientRect();
      const frames = [...document.querySelectorAll(".frame")].map((f) => f.getBoundingClientRect());
      const main = document.querySelector("main.board").getBoundingClientRect();
      return { drawerLeft: d.left, drawerWidth: d.width, mainRight: main.right,
        frameRight: Math.max(...frames.map((r) => r.right)) };
    });
    assert.ok(geo.mainRight <= geo.drawerLeft + 1, tag + " 网格区被面板覆盖 " + JSON.stringify(geo));
    assert.ok(geo.frameRight <= geo.drawerLeft + 1, tag + " 镜头卡被面板遮挡 " + JSON.stringify(geo));
    console.log("no-cover", tag, JSON.stringify(geo));
  }
  // 再点入口关闭、再点重开（toggle）；390 全宽覆盖时用面板关闭按钮。
  if (width > 640) await capsule.first().click();
  else await page.getByRole("button", { name: "关闭版本历史" }).click();
  await page.locator(".tv-drawer").waitFor({ state: "detached" });
  await page.screenshot({ path: join(evidence, tag + "-toggled-closed.png") });
  await capsule.first().click();
  await page.locator(".tv-drawer").waitFor();
  await page.waitForTimeout(300);

  // 评论跨版：来自 v2 标记 + 解决切换
  assert.match(await page.locator(".tv-comments").innerText(), /来自 v2/);
  await ctx.close();
  console.log("PASS", tag);
}
try {
  await run(1366, "1366");
  await run(390, "390");
} finally {
  await browser.close();
  server.close();
}
assert.deepEqual(errors, [], "pageerror 应为 0：" + errors.join("; "));
console.log("team-version demo harness PASS, pageerrors=0, evidence=" + evidence);
