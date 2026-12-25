// 9D-2 验收：动态分镜与时间轴 —— 调时长/播放定位/缩放/字幕同步/排序一致/
// 时长撤销/版本恢复后播放头归零、30 镜长项目。
// 仅隔离实例 18959/5270。FRAME_ISOLATED_TEST=yes node tests/muse-9d2.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse9d2-");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH
    ? { executablePath: process.env.FRAME_BROWSER_PATH }
    : process.env.FRAME_BROWSER_CHANNEL
      ? { channel: process.env.FRAME_BROWSER_CHANNEL }
      : {},
);
const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
p.setDefaultTimeout(15000);
const pageErrors = [];
p.on("pageerror", (e) => { pageErrors.push(e.message); console.log("pageerror", e.message); });
p.on("dialog", (d) => d.accept());
let actor = "";
async function call(path, data, method = data ? "POST" : "GET") {
  const headers = {};
  if (actor) headers["X-Actor"] = actor;
  if (method !== "GET") headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
  const r = await p.request.fetch("/api" + path, { headers, method, data, timeout: 60000 });
  if (!r.ok()) throw Error(path + " " + r.status() + " " + (await r.text()).slice(0, 200));
  return r.json();
}
const btn = (name) => p.getByRole("button", { name, exact: true }).first();
const snap = async (n) => { await p.waitForTimeout(400); await p.screenshot({ path: out + "/" + n + ".png" }); };
async function waitSaved(label) {
  await p.waitForTimeout(800);
  await p.waitForFunction(
    () => {
      const el = document.querySelector(".sync-state");
      return !el || el.textContent?.includes("已保存");
    },
    null, { timeout: 15000 },
  ).catch(() => { throw Error(label + " 未出现已保存，当前状态=" + document.querySelector(".sync-state")?.textContent); });
}
let boardDocId = "";
async function apiBoard() {
  const ws = await call("/frame/workspace");
  const d = ws.docs.find((x) => x.id === boardDocId);
  assert.ok(d, "API 应找到分镜文档");
  return d;
}
const uiCount = () => p.locator(".board .frame").count();
const clock = () => p.locator(".timeline .clock").innerText();
const results = [];
async function scenario(name, fn) {
  pageErrors.length = 0;
  try {
    await fn();
    assert.equal(pageErrors.length, 0, "不应有页面错误: " + pageErrors.join(" | "));
    results.push("PASS " + name);
    console.log("PASS " + name);
  } catch (e) {
    results.push("FAIL " + name + " :: " + e.message);
    console.log("FAIL " + name + " :: " + e.message);
    await snap("9d2-err-" + name.replace(/[^\w]+/g, "-")).catch(() => {});
  }
}
async function openTimeline() {
  if (await p.locator(".timeline").count()) return;
  await btn("动态预览").click();
  await p.locator(".timeline").waitFor();
  await p.waitForTimeout(600);
}
async function closeTimeline() {
  if (!(await p.locator(".timeline").count())) return;
  await p.getByTitle("退出聚焦").click();
  await p.locator(".timeline").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(600);
}
async function expandTimeTools() {
  const b2 = p.getByRole("button", { name: "配音与时长", exact: true });
  if ((await b2.getAttribute("aria-expanded")) !== "true") await b2.click();
  await p.locator(".timeline .timeTools").waitFor();
}

try {
  const username = "muse9d2" + Date.now();
  actor = (await call("/auth/register", {
    username, email: username + "@example.org", displayName: "9D2", password: crypto.randomUUID(),
  })).id;
  const lines = Array.from({ length: 30 }, (_, i) => `第${i + 1}镜：城市清晨的画面${i + 1}`);
  const script = lines.join("\n");
  await p.goto("/#/0");
  await p.locator(".hero, .metrics").first().waitFor();
  await btn("新建项目").click();
  await p.getByPlaceholder("项目名称").fill("9D-2 三十镜");
  await btn("导入脚本").click();
  await p.getByPlaceholder(/粘贴已有脚本/).fill(script);
  await btn("创建项目").click();
  await p.waitForURL("**/project/**");
  await p.waitForTimeout(1200);
  await p.locator(".docs article").first().click();
  await p.waitForURL("**/script/**");
  await p.locator(".paper textarea").last().waitFor();
  await btn("转为分镜").click();
  await p.locator(".script-preview").waitFor();
  assert.match(await p.locator(".script-preview").innerText(), /30 镜/);
  await btn("确认生成新分镜").click();
  await p.waitForURL("**/board/**");
  await p.waitForTimeout(1500);
  boardDocId = p.url().match(/board\/([\w-]+)/)?.[1] || "";
  assert.ok(boardDocId);
  assert.equal(await uiCount(), 30);
  assert.equal((await apiBoard()).shots.length, 30);
  await waitSaved("建板后");

  await scenario("B1 步进/精确输入/保持总长后刷新一致", async () => {
    const secs0 = (await apiBoard()).shots.map((s) => s.sec);
    const total0 = secs0.reduce((a, v) => a + v, 0);
    const fmt = (t) => {
      const cs = Math.max(0, Math.round(t * 100));
      return Math.floor(cs / 6000) + ":" + String(Math.floor(cs / 100) % 60).padStart(2, "0") + "." + String(cs % 100).padStart(2, "0");
    };
    console.log("B1 初始单镜秒数=" + secs0.slice(0, 3) + " 总长=" + total0);
    await openTimeline();
    await expandTimeTools();
    assert.equal(await clock(), "0:00.00 / " + fmt(total0));
    await p.getByTitle("延长半秒").click();
    assert.equal(await clock(), "0:00.00 / " + fmt(total0 + 0.5));
    const secInput = p.locator('.timeline input[aria-label="镜头秒数"]');
    await secInput.fill("5");
    await secInput.press("Enter");
    await p.waitForTimeout(300);
    assert.equal(await clock(), "0:00.00 / " + fmt(total0 - secs0[0] + 5), "精确输入 5 秒后总长应变");
    await btn("保持总长").click();
    await p.getByTitle("延长半秒").click();
    assert.equal(await clock(), "0:00.00 / " + fmt(total0 - secs0[0] + 5), "保持总长时总长不变");
    await waitSaved("B1");
    await p.reload();
    await p.waitForTimeout(1500);
    const secs = (await apiBoard()).shots.map((s) => s.sec);
    assert.deepEqual(secs.slice(0, 3), [5.5, secs0[1] - 0.5, secs0[2]], "刷新后前三镜秒数应为 5.5/次镜-0.5/原值，实测=" + secs.slice(0, 3));
    assert.equal(secs.reduce((a, v) => a + v, 0), total0 - secs0[0] + 5);
    await snap("9d2-b1-timing");
  });

  await scenario("B2 播放/暂停/定位/缩放/字幕同步", async () => {
    await p.locator(".board .frame textarea.voice").first().fill("第一镜旁白文字");
    await waitSaved("B2-voice");
    await openTimeline();
    await p.getByTitle("播放").first().click();
    await p.waitForTimeout(2000);
    const c1 = await clock();
    assert.ok(!c1.startsWith("0:00.00"), "播放 2 秒后播放头应前进，实测=" + c1);
    assert.match(await p.locator(".subtitle-line").innerText().catch(() => ""), /第一镜旁白文字/, "字幕应与当前镜旁白同步");
    await p.getByTitle("暂停").first().click();
    const c2 = await clock();
    await p.waitForTimeout(800);
    assert.equal(await clock(), c2, "暂停后播放头应静止");
    await p.locator('.timeline input[aria-label="播放位置"]').evaluate((el, v) => {
      el.value = String(v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, 30);
    await p.waitForTimeout(300);
    assert.match(await clock(), /^0:30\.00/, "拖动定位后应到 30 秒，实测=" + (await clock()));
    await p.getByTitle("放大时间轴").click();
    assert.match(await p.locator(".timeline").innerText(), /2×/);
    await p.getByTitle("缩小时间轴").click();
    assert.match(await p.locator(".timeline").innerText(), /1×/);
    await p.getByTitle("循环播放").click();
    assert.equal(await p.getByTitle("循环播放").getAttribute("aria-pressed"), "true");
    await waitSaved("B2-loop");
    await snap("9d2-b2-playback");
    await closeTimeline();
  });

  await scenario("B3 排序后时间轴顺序一致", async () => {
    if (await p.locator(".timeline").count()) await closeTimeline();
    const titles = p.locator(".board .frame textarea.title");
    await titles.nth(0).fill("甲");
    await titles.nth(1).fill("乙");
    await titles.nth(2).fill("丙");
    await waitSaved("B3-edit");
    const card = p.locator(".board .frame").nth(2);
    await card.locator(".pic").hover();
    await card.locator(".hover button").first().click();
    await p.locator(".popup button", { hasText: "上移" }).first().click();
    await waitSaved("B3-move");
    await openTimeline();
    const t1 = await p.locator(".timeline .track button").nth(1).getAttribute("title");
    assert.match(t1 || "", /2 · 丙/, "时间轴第 2 轨应为丙，实测=" + t1);
    await closeTimeline();
  });

  await scenario("B4 时长撤销/重做后刷新一致", async () => {
    await openTimeline();
    // 先定位到第 1 镜（前一场景结束时选中的是第 2 镜）
    await p.locator(".timeline .track button").first().click();
    await expandTimeTools();
    await p.getByTitle("延长半秒").click();
    await waitSaved("B4-step");
    const after = (await apiBoard()).shots[0].sec;
    assert.equal(after, 6, "延长后第 1 镜应为 6 秒，实测=" + after);
    await p.getByTitle("撤销时长调整").click();
    await waitSaved("B4-undo");
    assert.equal((await apiBoard()).shots[0].sec, 5.5, "撤销时长后应回 5.5 秒");
    await p.getByTitle("重做时长调整").click();
    await waitSaved("B4");
    await p.reload();
    await p.waitForTimeout(1500);
    assert.equal((await apiBoard()).shots[0].sec, 6, "刷新后重做结果应保留");
    await snap("9d2-b4-timing-undo");
  });

  await scenario("B5 版本恢复回滚镜数秒数且播放头归零", async () => {
    // 先在时间轴播一段，让播放头离开 0
    await openTimeline();
    await p.getByTitle("播放").first().click();
    await p.waitForTimeout(1500);
    await p.getByTitle("暂停").first().click();
    assert.ok(!(await clock()).startsWith("0:00.00"), "恢复前播放头应已离开 0，实测=" + (await clock()));
    await closeTimeline();
    // 保存版本 v1（30 镜，第 1 镜 6 秒）
    await p.getByTitle("版本").click();
    await p.locator(".history-box").waitFor();
    await p.locator(".history-box input").first().fill("9D2基线");
    await btn("保存并创建新版").click();
    await p.waitForTimeout(1500);
    // 改动：改秒数并删一镜
    await p.locator(".board .frame input[aria-label='时长']").first().fill("9");
    await p.locator(".board .frame input[aria-label='时长']").first().press("Enter");
    const card = p.locator(".board .frame").nth(5);
    await card.locator(".pic").hover();
    await card.locator(".hover button").first().click();
    await p.locator(".popup button", { hasText: "删除" }).first().click();
    await waitSaved("B5-edit");
    assert.equal((await apiBoard()).shots.length, 29);
    // 恢复 v1
    await p.getByTitle("版本").click();
    await p.locator(".history-box").waitFor();
    await p.locator(".history-box .revisions button", { hasText: "9D2基线" }).first().click();
    await p.getByRole("button", { name: /从 v\d+ 恢复为新稿/ }).click();
    await p.getByRole("button", { name: "确认恢复", exact: true }).click();
    await p.locator(".history-box .receipt").waitFor({ timeout: 15000 });
    await p.keyboard.press("Escape");
    const d = await apiBoard();
    assert.equal(d.shots.length, 30, "恢复后应为 30 镜");
    assert.equal(d.shots[0].sec, 6, "恢复后第 1 镜应回 6 秒");
    assert.deepEqual(d.shots.slice(0, 3).map((s) => s.title), ["甲", "丙", "乙"], "恢复后顺序应回甲丙乙");
    // 恢复后播放头归零
    await openTimeline();
    assert.match(await clock(), /^0:00\.00/, "恢复后播放头应归零，实测=" + (await clock()));
    await snap("9d2-b5-restored");
    await closeTimeline();
  });

  await scenario("B6 30 镜长项目加载与末镜编辑", async () => {
    const t0 = Date.now();
    await p.goto("/#/board/" + boardDocId);
    await p.locator(".board .frame").nth(29).waitFor();
    const loadMs = Date.now() - t0;
    console.log("30 镜加载耗时 " + loadMs + "ms");
    assert.ok(loadMs < 15000, "30 镜加载应在 15 秒内");
    const last = p.locator(".board .frame").nth(29);
    await last.scrollIntoViewIfNeeded();
    await last.locator("textarea.title").fill("末镜收尾");
    await waitSaved("B6");
    await p.reload();
    await p.waitForTimeout(1500);
    assert.equal((await apiBoard()).shots[29].title, "末镜收尾");
    await snap("9d2-b6-long");
  });

  await scenario("B7 拖右边缘调整时长后刷新一致", async () => {
    if (await p.locator(".timeline").count()) await closeTimeline();
    await openTimeline();
    await p.locator(".timeline .track button").first().click();
    const before = (await apiBoard()).shots[0].sec;
    const total = (await apiBoard()).shots.reduce((a, s) => a + s.sec, 0);
    const handle = p.locator(".timeline .track button").first().locator("b");
    const box = await handle.boundingBox();
    assert.ok(box, "应找到时长拖柄");
    const trackBox = await p.locator(".timeline .track").boundingBox();
    assert.ok(trackBox, "应找到轨道");
    const dx = 60;
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 10 });
    await p.mouse.up();
    await waitSaved("B7");
    const after = (await apiBoard()).shots[0].sec;
    const expected = Math.round((before + (dx * total) / trackBox.width) * 100) / 100;
    assert.ok(Math.abs(after - expected) < 0.06, `拖动后第 1 镜应约 ${expected} 秒，实测=${after}（原 ${before} 秒）`);
    await p.reload();
    await p.waitForTimeout(1500);
    assert.equal((await apiBoard()).shots[0].sec, after, "刷新后拖动结果应保留");
    await snap("9d2-b7-drag");
    await closeTimeline();
  });

  await scenario("B8 配音音轨上传后时间轴同步且刷新保留", async () => {
    if (await p.locator(".timeline").count()) await closeTimeline();
    await openTimeline();
    const input = p.locator(".mixer label.upload", { hasText: "配音" }).locator("input[type=file]");
    await input.setInputFiles("tests/fixtures/fixture-10s.wav");
    await p.locator(".mixer .wave").waitFor({ timeout: 20000 });
    await waitSaved("B8");
    let d = await apiBoard();
    assert.equal(d.tracks.length, 1, "应有 1 条音轨");
    assert.equal(d.tracks[0].kind, "配音");
    assert.ok(Math.abs(d.tracks[0].duration - 10) < 0.5, "音轨时长应约 10 秒，实测=" + d.tracks[0].duration);
    assert.match(await p.locator(".mixer .wave span").innerText(), /配音 · fixture-10s\.wav/);
    await p.reload();
    await p.waitForTimeout(1500);
    d = await apiBoard();
    assert.equal(d.tracks.length, 1, "刷新后音轨应保留");
    await snap("9d2-b8-audio");
    await closeTimeline();
  });

  console.log("== 9D-2 汇总 ==");
  for (const r of results) console.log(r);
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`9D-2 ${results.length - failed}/${results.length} 通过，截图=${out}`);
  if (failed) process.exitCode = 1;
} catch (e) {
  console.log("FAIL 9D-2 搭建", e.message);
  await snap("9d2-setup-err").catch(() => {});
  process.exitCode = 1;
} finally { await b.close(); }
