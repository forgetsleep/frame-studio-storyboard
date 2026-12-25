// 10.0-B 验收：三示例项目 想法→脚本→拆镜→分镜→动态→导出→重开验收；
// 音轨参数、30 镜流畅度、390/740/1366 适配、控制台异常。仅隔离 18959/5270。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse10b-");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH
    ? { executablePath: process.env.FRAME_BROWSER_PATH }
    : process.env.FRAME_BROWSER_CHANNEL
      ? { channel: process.env.FRAME_BROWSER_CHANNEL }
      : {},
);
const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
p.setDefaultTimeout(20000);
const errors = [], failedReq = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
p.on("response", (r) => { if (r.status() >= 400) failedReq.push(r.status() + " " + r.url()); });
p.on("requestfailed", (r) => failedReq.push(r.url() + " " + (r.failure()?.errorText || "")));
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
async function poll(label, fn, timeout = 20000) {
  const start = Date.now();
  for (;;) {
    try { if (await fn()) return; } catch { /* retry */ }
    if (Date.now() - start > timeout) throw Error(label + " 超时");
    await new Promise((r) => setTimeout(r, 500));
  }
}
const cases = [
  ["旅行记录短片", "清晨的海边车站\n列车沿着海岸线出发\n夕阳下抵达小镇"],
  ["产品宣传短片", "清晨第一杯手冲咖啡\n水流缓缓注入滤杯\n香气升起开始新一天"],
  ["知识科普短片", "为什么天空是蓝色的\n阳光穿过大气层散射\n短波蓝光散射最强"],
];
const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push("PASS " + name); console.log("PASS", name); }
  catch (e) {
    results.push("FAIL " + name + ": " + e.message); console.log("FAIL", name, e.message);
    await snap("10b-fail-" + name.split(" ")[0]).catch(() => {});
    process.exitCode = 1;
  }
}
try {
  const username = "muse10b" + Date.now();
  actor = (await call("/auth/register", {
    username, email: username + "@example.org", displayName: "10B", password: crypto.randomUUID(),
  })).id;
  const boards = {};
  for (const [name, script] of cases) {
    await scenario("B-" + name + " 创建到分镜", async () => {
      await p.goto("/#/0");
      await p.locator(".hero, .metrics").first().waitFor();
      await btn("新建项目").click();
      await p.getByPlaceholder("项目名称").fill(name);
      await btn("导入脚本").click();
      await p.getByPlaceholder(/粘贴已有脚本/).fill(script);
      await btn("创建项目").click();
      await p.waitForURL("**/project/**");
      await p.waitForTimeout(1000);
      await p.locator(".docs article").first().click();
      await p.waitForURL("**/script/**");
      const body = p.locator(".paper textarea").last();
      await body.waitFor();
      await body.fill(script + "\n结尾回到开场画面");
      await p.waitForTimeout(1600);
      await btn("转为分镜").click();
      await p.locator(".script-preview").waitFor();
      assert.match(await p.locator(".script-preview").innerText(), /4 镜/);
      await btn("确认生成新分镜").click();
      await p.waitForURL("**/board/**");
      await p.locator(".board .frame").first().waitFor();
      const boardId = decodeURIComponent(new URL(p.url()).hash.split("/board/")[1]?.split("?")[0] || "");
      let board;
      await poll(name + " 分镜落库", async () => {
        const ws = await call("/frame/workspace");
        board = ws.docs.find((d) => d.id === boardId);
        return !!board;
      }).catch(() => { throw Error(name + " 分镜应落库 url=" + p.url() + " id=" + boardId); });
      assert.ok(board, name + " 分镜应落库");
      boards[name] = board.id;
      // 每镜时长压到 1 秒便于导出验证（走整空间 PUT，与 UI 保存同接口）。
      const ws2 = await call("/frame/workspace");
      const doc = ws2.docs.find((d) => d.id === board.id);
      doc.shots.forEach((s) => { s.sec = 1; s.sub = s.title || s.voice || ""; });
      const res = await p.request.fetch("/api/frame/workspace", {
        headers: { "X-Actor": actor, "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" },
        method: "PUT", data: { workspaceId: ws2.workspaceId, revision: ws2.revision,
          projects: ws2.projects.map(({ favorite, ...pr }) => pr),
          docs: ws2.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
          preferences: ws2.preferences ?? {} }, timeout: 60000 });
      assert.equal(res.status(), 200);
      await p.reload(); // API 改时长后刷新拿新鲜 revision，避免后续 UI 保存 409
      await p.locator(".board .frame").first().waitFor();
      await snap("10b-" + name + "-board");
    });
  }
  for (const [name] of cases) {
    await scenario("B-" + name + " 动态预览与视频导出重开", async () => {
      await p.goto("/#/board/" + boards[name] + "?play=1");
      await p.reload();
      await p.getByRole("button", { name: "导出视频" }).waitFor({ timeout: 20000 });
      await snap("10b-" + name + "-animatic");
      await p.getByRole("button", { name: "导出视频" }).click();
      const modal = p.locator("dialog[open]");
      await modal.waitFor();
      const pending = p.waitForEvent("download", { timeout: 120000 }).catch(() => null);
      await btn("导出并下载").click();
      await modal.locator("video,[role=alert]").first().waitFor({ timeout: 120000 });
      if (await modal.locator("[role=alert]").count())
        throw Error("导出报错：" + (await modal.innerText()).slice(0, 300));
      const file = await pending;
      assert.ok(file, "应触发下载");
      const path = await file.path();
      const size = fs.statSync(path).size;
      assert.ok(size > 5000, "导出文件过小 " + size);
      fs.copyFileSync(path, out + "/" + name + "-" + file.suggestedFilename());
      await p.waitForFunction(() => document.querySelector("dialog[open] video")?.readyState >= 1, null, { timeout: 30000 });
      const dur = await modal.locator("video").evaluate((v) => v.duration);
      assert.ok(Math.abs(dur - 4) < 0.6, name + " 导出时长应约 4 秒，实际 " + dur);
      console.log("EXPORT", name, file.suggestedFilename(), size, "dur", dur.toFixed(2));
      await snap("10b-" + name + "-exported");
      await btn("取消").click().catch(() => p.keyboard.press("Escape"));
    });
  }
  await scenario("B-音轨参数与自动配时入口", async () => {
    await p.goto("/#/board/" + boards["旅行记录短片"] + "?play=1");
    await p.reload();
    await p.getByRole("button", { name: "导出视频" }).waitFor();
    const wav = fs.readFileSync(new URL("./fixtures/fixture-10s.wav", import.meta.url));
    const inputs = p.locator(".mixer input[type=file]");
    await inputs.first().waitFor({ state: "attached", timeout: 15000 }).catch(async () => {
      const exp = p.getByRole("button", { name: /配音与时长|音轨/ }).first();
      if (await exp.count()) await exp.click();
    });
    await inputs.first().setInputFiles({ name: "music.wav", mimeType: "audio/wav", buffer: wav });
    await p.locator(".wave").first().waitFor({ timeout: 20000 });
    await p.locator(".params").first().waitFor({ timeout: 10000 }); // 上传后参数区自动展开
    for (const [k, v] of [["起始位置", "0"], ["裁入", "1"], ["淡入", "1"], ["淡出", "1"]]) {
      const f = p.locator(".params").getByLabel(k, { exact: true }).first();
      if (await f.count()) { await f.fill(v); await f.blur(); }
    }
    await p.waitForTimeout(1600);
    const ws = await call("/frame/workspace");
    const doc = ws.docs.find((d) => d.id === boards["旅行记录短片"]);
    assert.ok(doc.tracks.length >= 1, "音轨应落库");
    assert.equal(Number(doc.tracks[0].trim), 1, "裁入应保存");
    assert.equal(Number(doc.tracks[0].fadeIn), 1, "淡入应保存");
    await snap("10b-audio");
  });
  await scenario("B-30镜流畅度与三档宽度", async () => {
    const ws = await call("/frame/workspace");
    const proj = ws.projects[0];
    const shots = Array.from({ length: 30 }, (_, i) => ({
      id: "b30-" + i, title: "镜" + (i + 1), voice: "旁白" + (i + 1), dialogue: "", desc: "", size: "", cast: "",
      sound: "", sub: "字幕" + (i + 1), sec: 2, comments: [], attachments: [], imageHistory: [], images: [],
      rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "",
      reference: "", camera: "固定", style: "手绘",
    }));
    const doc30 = { id: "b30-board", name: "30镜长片", parent: proj.id, type: "分镜", shots, status: "草稿",
      time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 },
      tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc"], hidden: [],
      selected: shots[0].id, assignment: { owner: "", reviewer: "", due: "" } };
    const res = await p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": actor, "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" },
      method: "PUT", data: { workspaceId: ws.workspaceId, revision: ws.revision,
        projects: ws.projects.map(({ favorite, ...pr }) => pr),
        docs: [...ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })), doc30],
        preferences: ws.preferences ?? {} }, timeout: 60000 });
    assert.equal(res.status(), 200);
    const t0 = Date.now();
    await p.goto("/#/board/b30-board?play=1");
    await p.reload();
    await p.getByRole("button", { name: "导出视频" }).waitFor({ timeout: 20000 });
    console.log("30镜动态页就绪 ms", Date.now() - t0);
    for (const w of [390, 740, 1366]) {
      await p.setViewportSize({ width: w, height: 850 });
      await p.waitForTimeout(600);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, w + " 宽横向溢出 " + overflow);
      await snap("10b-width-" + w);
    }
    await p.setViewportSize({ width: 1366, height: 900 });
  });
  await scenario("B-控制台与失败请求", async () => {
    const bad4xx = failedReq.filter((u) => /^4\d\d /.test(u));
    const real = errors.filter((e) => !/favicon|ResizeObserver/.test(e)
      && !(e.includes("404") && !bad4xx.length)); // 无对应 4xx 记录的 404 为 favicon 类噪音
    // 10.1-B 注：此处只断言 4xx（原意「评论 feed 不应 404」）。实测证明：分镜页挂载
    // 即发 feed 请求，测试紧接着 reload 会把仍在途的请求以 net::ERR_ABORTED 取消
    // （实测：请求发出后 43ms 被 reload 中断，属导航时序竞态，与 10.0-B 修掉的
    // 「未落库分镜 feed 404」无关；基线同流程亦有 blob/asset 的 ERR_ABORTED）。
    // ERR_ABORTED 不是 404，产品无失败；真正的 4xx 仍由 bad4xx 捕获并使本断言失败。
    assert.ok(!bad4xx.some((u) => u.includes("/frame/reviews/")), "评论 feed 不应 404: " + failedReq.join(","));
    console.log("console errors", JSON.stringify(real.slice(0, 5)), "failed", JSON.stringify(failedReq.slice(0, 5)));
    assert.equal(real.length, 0, "不应有控制台异常");
  });
  console.log(results.join("\n"));
  console.log("DONE 10B screenshots=" + out);
} catch (e) {
  console.log("FAIL 10B", e.message);
  process.exitCode = 1;
} finally { await b.close(); }
