// 团队极简轮次版修正版 demo harness（2026-12-27 Julian 确认）：
// 编辑模式无版本面板/胶囊、差异橙点标记、未解决评论左下小标记只读、左下角全局开关；
// 审阅模式 vN·状态胶囊+批准/退回、批准一屏、下拉、全部版本、提交新版合并。
// 1366/390 截图 + 菜单弹窗按钮逐类量测字号颜色（防黑块白字大字）+ 无横向溢出 + pageerror 0。
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const evidence =
  process.env.TEAM_VERSION_EVIDENCE ||
  fileURLToPath(new URL("../../../evidence-minimal/", import.meta.url));
mkdirSync(evidence, { recursive: true });
const dist = "/tmp/team-version-minimal-dist";
console.log("building demo…");
execSync("npx vite build --outDir " + dist + " --emptyOutDir", {
  cwd: frontend,
  env: { ...process.env, VITE_DATA_MODE: "demo" },
  stdio: "inherit",
});
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(req.url.split("?")[0]));
  if (path === "/" || path === ".") path = "/index.html";
  const file = join(dist, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;

let executablePath = process.env.FRAME_BROWSER_PATH || undefined;
if (!executablePath) {
  try {
    const dir = join(homedir(), ".cache/ms-playwright");
    for (const name of readdirSync(dir).sort().reverse()) {
      const candidate = join(dir, name, "chrome-linux64/chrome");
      if (name.startsWith("chromium-") && existsSync(candidate)) { executablePath = candidate; break; }
    }
  } catch {}
}
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const errors = [];
const measures = {};

async function seed(page) {
  await page.goto(base + "/#/board/summer");
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const raw = JSON.parse(localStorage.getItem("huijing2"));
    const doc = raw.docs.find((d) => d.id === "summer");
    const clone = (v) => JSON.parse(JSON.stringify(v));
    const manyShots = (n) =>
      Array.from({ length: n }, (_, i) => {
        const shot = clone(doc.shots[i % doc.shots.length]);
        shot.id = "seed-shot-" + (i + 1);
        shot.title = "海边段落" + (i + 1);
        shot.voice = "第" + (i + 1) + "镜原始旁白。";
        shot.sec = 5;
        shot.comments = [];
        return shot;
      });
    const v1 = clone(doc);
    v1.version = 1; v1.status = "已完成"; v1.shots = manyShots(10); v1.comments = [];
    const v2 = clone(doc);
    v2.version = 2; v2.status = "审阅中"; v2.shots = manyShots(12); v2.comments = [];
    for (let i = 0; i < 6; i++) v2.shots[i].voice = "第" + (i + 1) + "镜改后旁白，画面感更强。";
    for (let i = 0; i < 4; i++) v2.shots[i].sec = 6.5;
    v2.shots[6].size = "特写";
    v2.shots[7].sec = 5.41; // 自动重算时长（<1s）：不应标记
    v2.shots[8].sec = 7; // 手动时长（≥1s）：应标记
    doc.version = 2;
    doc.status = "审阅中";
    doc.shots = clone(v2.shots);
    doc.comments = [{ id: "c-doc", text: "客户说结尾要再收一点", done: false, offset: null, version: 1 }];
    doc.shots[0].comments = [
      { id: "c1", text: "第一镜旁白太干，需要画面感", done: false, offset: null, version: 1 },
      { id: "c2", text: "开场海浪声保留", done: true, offset: null, version: 1, resolvedInVersion: 2 },
    ];
    doc.shots[1].comments = [
      { id: "c3", text: "公路这镜节奏可以再慢一点", done: false, offset: null, version: 2 },
    ];
    localStorage.setItem("huijing2", JSON.stringify(raw));
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("huijing-history", 1);
      r.onupgradeneeded = () => {
        const s = r.result.createObjectStore("versions", { keyPath: ["data.id", "data.version"] });
        s.createIndex("document", "data.id");
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("versions", "readwrite");
      const store = tx.objectStore("versions");
      store.put({ data: v1, at: Date.now() - 86400000, note: "首版分镜", name: "首版分镜", authorName: "Julian", approvedByName: "Julian", approvedAt: Date.now() - 86000000 });
      store.put({ data: v2, at: Date.now() - 3600000, note: "", name: "客户反馈修改", authorName: "阿哲" });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await page.waitForTimeout(900);
}

async function noOverflow(page, label) {
  const m = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(m.scrollWidth <= m.innerWidth + 1, label + " 横向溢出 " + JSON.stringify(m));
  console.log("no-overflow", label, JSON.stringify(m));
}

async function measure(page, label, selector) {
  const value = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      fontSize: cs.fontSize, fontWeight: cs.fontWeight,
      color: cs.color, background: cs.backgroundColor,
      width: Math.round(r.width), height: Math.round(r.height),
      left: Math.round(r.left), right: Math.round(r.right),
    };
  }, selector);
  measures[label] = value;
  console.log("measure", label, JSON.stringify(value));
  return value;
}

async function run(width, tag) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(tag + ": " + e.message));
  page.on("dialog", (d) => d.accept());
  await seed(page);

  assert.equal(await page.locator(".tv-drawer").count(), 0, tag + " 编辑模式无版本面板");
  assert.equal(await page.locator(".tvm-capsule").count(), 0, tag + " 编辑模式无版本胶囊");
  await page.locator(".boardToggles").waitFor();
  assert.match(await page.locator(".boardToggles").innerText(), /评论 \d+ 条未解决/, tag + " 左下角未解决总数");
  const diffDots = await page.locator(".diffDot").count();
  assert.ok(diffDots >= 3, tag + " 差异橙点应出现，实际 " + diffDots);
  assert.equal(await page.locator(".frame.changed, .diffTag").count(), 0, tag + " 无橙框大标签");
  assert.equal(await page.getByText("差异标记 ·").count(), 0, tag + " 左下角差异开关已删");
  const noteMarks = await page.locator(".noteMark").count();
  assert.ok(noteMarks >= 1, tag + " 未解决评论小标记应出现");
  await measure(page, tag + " 编辑差异橙点", ".diffDot");
  // 橙点钉镜头号徽标右上角，不得与「审阅中」等状态标签交叠（Julian 2026-12-27 截图）。
  const overlaps = await page.evaluate(() => {
    let bad = 0, checked = 0;
    for (const dot of document.querySelectorAll(".diffDot")) {
      const status = dot.closest(".pic")?.querySelector(".shotStatus");
      if (!status) continue;
      checked++;
      const a = dot.getBoundingClientRect(), b = status.getBoundingClientRect();
      if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) bad++;
    }
    return { bad, checked };
  });
  assert.ok(overlaps.checked >= 3 && overlaps.bad === 0, tag + " 橙点与状态标签不得交叠 " + JSON.stringify(overlaps));
  await measure(page, tag + " 编辑评论标记", ".noteMark");
  await measure(page, tag + " 左下角开关", ".boardToggles .togglePill");
  await noOverflow(page, tag + "-edit");
  await page.screenshot({ path: join(evidence, tag + "-01-edit.png") });

  await page.locator(".noteMark").first().click();
  await page.locator(".markPop").waitFor();
  assert.match(await page.locator(".markPop").innerText(), /只读/);
  assert.equal(await page.locator(".review-space").count(), 0, tag + " 点评论不跳审阅");
  await page.screenshot({ path: join(evidence, tag + "-02-edit-comment-readonly.png") });
  await page.locator(".popClose").click();

  assert.equal(await page.locator(".shotNumber,.shotBadge").count(), 0, tag + " 左上角无镜头数字徽标");
  await page.locator(".diffDot").first().hover();
  await page.locator(".markPop").waitFor();
  assert.match(await page.locator(".markPop").innerText(), /与上一版比|与 v\d+ 比/);
  await page.screenshot({ path: join(evidence, tag + "-03-edit-diff-hover.png") });
  await page.mouse.move(5, 5);
  await page.locator(".markPop").waitFor({ state: "detached" });
  await page.locator(".diffDot").first().click();
  await page.locator(".markPop").waitFor();
  await page.mouse.move(5, 5);
  assert.equal(await page.locator(".markPop").count(), 1, tag + " 点击固定后移开不消失");
  await page.keyboard.press("Escape");
  await page.locator(".markPop").waitFor({ state: "detached" });

  await page.locator(".boardToggles .togglePill").first().click();
  assert.equal(await page.locator(".noteMark").count(), 0, tag + " 关评论开关标记消失");
  await page.locator(".boardToggles .togglePill").first().click();

  await page.getByRole("button", { name: "审阅", exact: true }).first().click();
  await page.locator(".review-space").waitFor();
  await page.locator(".tvm-capsule").waitFor();
  assert.match(await page.locator(".tvm-capsule").innerText(), /v2 · 待审阅/);
  await page.getByRole("button", { name: "批准", exact: true }).waitFor();
  await page.getByRole("button", { name: "退回", exact: true }).waitFor();
  assert.ok(await page.locator(".review-card .diffDot").count() >= 3, tag + " 审阅差异橙点默认显示");
  assert.equal(await page.locator(".review-card.changed").count(), 0, tag + " 审阅无橙框");
  await page.locator(".changedSummary").waitFor();
  assert.match(await page.locator(".changedSummary").innerText(), /本轮改了 \d+ 镜/);
  const cardsBefore = await page.locator(".review-card").count();
  await page.locator(".changedSummary").click();
  const cardsAfter = await page.locator(".review-card").count();
  assert.ok(cardsAfter < cardsBefore && cardsAfter >= 3, tag + " 只看改过 " + cardsBefore + "->" + cardsAfter);
  await page.locator(".changedSummary").click();
  assert.equal(await page.locator(".review-card").count(), cardsBefore, tag + " 再点恢复全部");
  await measure(page, tag + " 版本胶囊", ".tvm-capsule");
  await measure(page, tag + " 批准主按钮", ".tvm-primary");
  await noOverflow(page, tag + "-review");
  await page.screenshot({ path: join(evidence, tag + "-04-review.png") });

  await page.locator(".tvm-capsule").click();
  await page.locator(".tvm-dropdown").waitFor();
  assert.match(await page.locator(".tvm-dropdown").innerText(), /客户反馈修改/);
  assert.match(await page.locator(".tvm-dropdown").innerText(), /分享此版本/);
  assert.match(await page.locator(".tvm-dropdown").innerText(), /新建版本/);
  assert.match(await page.locator(".tvm-dropdown").innerText(), /全部版本/);
  await measure(page, tag + " 下拉行标题", ".tvm-row b");
  await measure(page, tag + " 下拉小按钮", ".tvm-mini");
  await measure(page, tag + " 状态pill", ".tvm-pill");
  await noOverflow(page, tag + "-dropdown");
  await page.screenshot({ path: join(evidence, tag + "-05-dropdown.png") });

  await page.getByRole("button", { name: "全部版本", exact: true }).click();
  await page.locator(".tvm-all").waitFor();
  assert.match(await page.locator(".tvm-all").innerText(), /Julian 已批准/);
  assert.match(await page.locator(".tvm-all").innerText(), /自动保存已开启 · 恢复到某个时间点/);
  await noOverflow(page, tag + "-all");
  await page.screenshot({ path: join(evidence, tag + "-06-all-versions.png") });
  await page.getByRole("button", { name: "← 回到分镜" }).click();

  await page.getByRole("button", { name: "批准", exact: true }).click();
  await page.locator(".tvm-dialog[open]").waitFor();
  const approveText = await page.locator(".tvm-dialog").innerText();
  assert.match(approveText, /批准 v2 前看一屏/);
  assert.match(approveText, /未解决评论 \d+ 条/);
  await measure(page, tag + " 弹窗标题", ".tvm-dialog h3");
  await measure(page, tag + " 弹窗按钮", ".tvm-dialogacts .tvm-btn");
  await noOverflow(page, tag + "-approve");
  await page.screenshot({ path: join(evidence, tag + "-07-approve.png") });
  await page.getByRole("button", { name: "确认批准并锁定" }).click();
  await page.waitForTimeout(600);
  assert.match(await page.locator(".tvm-capsule").innerText(), /v2 · 已批准/);

  await page.getByRole("button", { name: "提交新版", exact: true }).click();
  await page.locator(".tvm-dialog[open]").waitFor();
  assert.match(await page.locator(".tvm-dialog").innerText(), /不用先建版再提交/);
  await page.screenshot({ path: join(evidence, tag + "-08-submit.png") });
  await page.getByRole("button", { name: "定格并提交审阅" }).click();
  await page.waitForTimeout(900);
  assert.match(await page.locator(".tvm-capsule").innerText(), /v3 · 待审阅/);
  await page.screenshot({ path: join(evidence, tag + "-09-submitted.png") });

  await page.getByRole("button", { name: "退回", exact: true }).click();
  await page.locator(".tvm-dialog[open]").waitFor();
  assert.equal(await page.getByRole("button", { name: "确认退回" }).isDisabled(), true, tag + " 退回意见必填");
  await page.locator(".tvm-dialog textarea").fill("结尾镜再收一点");
  await page.getByRole("button", { name: "确认退回" }).click();
  await page.waitForTimeout(600);
  assert.match(await page.locator(".tvm-capsule").innerText(), /v3 · 已退回/);
  await page.screenshot({ path: join(evidence, tag + "-10-returned.png") });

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
console.log("MEASURES " + JSON.stringify(measures));
console.log("team-version minimal demo PASS, pageerrors=0, evidence=" + evidence);
