// M1 双账号验收：星标隔离、子项目统计、旧项目兼容、三种创建入口、390/1366 遮挡。
// 仅隔离实例：后端 18959 + 前端 5270 + 临时 H2。运行：FRAME_ISOLATED_TEST=yes node tests/muse-9b.mjs
// VM 适配：默认 Playwright Chromium；Mac 可设 FRAME_BROWSER_CHANNEL=chrome。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270", "禁止连接正式端口");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse9b-");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH
    ? { executablePath: process.env.FRAME_BROWSER_PATH }
    : process.env.FRAME_BROWSER_CHANNEL
      ? { channel: process.env.FRAME_BROWSER_CHANNEL }
      : {},
);
async function account(n) {
  const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => console.log("pageerror", n, e.message));
  // 10.2：归档/恢复改为先 confirm（与删除项目一致），测试接受确认后归档照常执行，断言不变。
  p.on("dialog", (d) => d.accept());
  let actor = "", space = "";
  async function call(path, data, method = data ? "POST" : "GET") {
    const headers = {};
    if (actor) headers["X-Actor"] = actor;
    if (space) headers["X-Workspace"] = space;
    if (method !== "GET") headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
    const r = await p.request.fetch("/api" + path, { headers, method, data, timeout: 60000 });
    if (!r.ok()) throw Error(path + " " + r.status() + " " + (await r.text()).slice(0, 200));
    return r.json();
  }
  const username = "muse" + n + Date.now();
  actor = (await call("/auth/register", {
    username, email: username + "@example.org", displayName: n, password: crypto.randomUUID(),
  })).id;
  return {
    p, ctx, call, actor, email: username + "@example.org",
    set: async (id) => {
      space = id;
      await p.addInitScript(([id, actor]) => sessionStorage.setItem("frame-space-" + actor, id), [id, actor]);
    },
    space: () => space,
  };
}
const snap = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: out + "/" + name + ".png" }); };
const btn = (p, name) => p.getByRole("button", { name, exact: true }).first();
async function createProject(p, name, mode, script) {
  await btn(p, "新建项目").click();
  await p.getByPlaceholder("项目名称").fill(name);
  await btn(p, mode).click();
  if (mode === "导入脚本") await p.getByPlaceholder(/粘贴已有脚本/).fill(script);
  await btn(p, "创建项目").click();
  await p.waitForURL("**/project/**");
  await p.waitForTimeout(1200);
}
try {
  const a = await account("owner"), m = await account("viewer");
  const team = await a.call("/workspaces", { name: "M1验收组", description: "", avatar: "" });
  const inv = await a.call("/workspaces/" + team.id + "/invitations", {
    email: m.email, assignment: { role: "MEMBER", job: "其他" },
  });
  await m.call("/invitations/" + inv.id + "/accept", { token: inv.token, email: m.email });
  await a.set(team.id); await m.set(team.id);
  await a.p.goto("/#/0"); await a.p.locator(".metrics").waitFor();

  // 三种创建入口（团队空间）
  await createProject(a.p, "M1导入脚本", "导入脚本", "海边迎接日出\n列车驶向远方");
  await a.p.goto("/#/0"); await a.p.locator(".metrics").waitFor();
  await createProject(a.p, "M1空白分镜", "空白分镜");
  await a.p.goto("/#/0"); await a.p.locator(".metrics").waitFor();
  await createProject(a.p, "M1想法项目", "从想法开始");
  await snap(a.p, "m1-created");

  // 双账号星标隔离
  await a.p.goto("/#/0"); await a.p.locator(".metrics").waitFor();
  await btn(a.p, "全部项目").click();
  const cardA = a.p.locator(".cards article", { hasText: "M1导入脚本" }).first();
  await cardA.waitFor();
  const revBefore = (await a.call("/frame/workspace")).revision;
  await cardA.locator(".cover9 button").click();
  await a.p.waitForTimeout(800);
  assert.equal((await a.call("/frame/workspace")).revision, revBefore, "星标不得递增共享 revision");
  await m.p.goto("/#/0"); await m.p.locator(".metrics").waitFor();
  await btn(m.p, "全部项目").click();
  const cardM = m.p.locator(".cards article", { hasText: "M1导入脚本" }).first();
  await cardM.waitFor();
  assert.equal(await cardM.locator(".cover9 button").getAttribute("title"), "添加星标", "B 不应看到 A 的星标");
  await cardM.locator(".cover9 button").click(); // B 只读成员收藏自己
  await m.p.waitForTimeout(800);
  await cardA.locator(".cover9 button").click(); // A 取消
  await a.p.waitForTimeout(800);
  await m.p.reload(); await btn(m.p, "星标项目").click();
  await m.p.locator(".cards article", { hasText: "M1导入脚本" }).first().waitFor();
  await a.p.reload(); await btn(a.p, "星标项目").click();
  await a.p.waitForTimeout(600);
  assert.equal(await a.p.locator(".cards article", { hasText: "M1导入脚本" }).count(), 0, "A 取消后不应再有");
  // 重复点击最终服务端状态一致
  await btn(m.p, "全部项目").click();
  const cardM2 = m.p.locator(".cards article", { hasText: "M1导入脚本" }).first();
  await cardM2.locator(".cover9 button").click();
  await cardM2.locator(".cover9 button").click();
  await cardM2.locator(".cover9 button").click();
  await m.p.waitForTimeout(1200);
  const starsM = await m.call("/frame/stars");
  const ws = await a.call("/frame/workspace");
  const proj = ws.projects.find((x) => x.name === "M1导入脚本");
  assert.ok(!JSON.stringify(starsM).includes(proj.id), "B 原已星标，三次点击后应为已取消");
  await cardM2.locator(".cover9 button").click();
  await m.p.waitForTimeout(1000);
  assert.ok(JSON.stringify(await m.call("/frame/stars")).includes(proj.id), "再点一次应恢复星标");
  await snap(m.p, "m1-stars");

  // 子项目统计 + 旧项目兼容：API 播种父/子各一文档与无 platform/seconds 旧项目
  const state = await a.call("/frame/workspace");
  const doc = (id, name, parent, type, shots = []) => ({
    id, name, parent, type, shots, status: "草稿", time: Date.now(), comments: [],
    version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [],
    body: type === "脚本" ? "父脚本一行" : "", dual: false, visual: "",
    order: ["title", "voice", "desc"], hidden: [], selected: shots[0]?.id || "",
    assignment: { owner: a.actor, reviewer: "", due: "" },
  });
  const shot = (id) => ({
    id, title: "镜", voice: "旁白", dialogue: "", desc: "画面", size: "中景", cast: "",
    sound: "", sub: "", sec: 3, comments: [], attachments: [], imageHistory: [], images: [],
    rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "",
    custom: "", reference: "", camera: "固定", style: "手绘",
  });
  const base = { participantIds: [a.actor], approverIds: [], leaderId: a.actor, creatorId: a.actor, brief: "", archived: false, coverAssetId: "", time: Date.now() };
  state.projects.push(
    { ...base, id: "m1-parent", name: "M1父项目", parent: "" },
    { ...base, id: "m1-child", name: "M1子项目", parent: "m1-parent" },
    { ...base, id: "m1-old", name: "M1旧项目", parent: "" },
  );
  state.docs.push(
    doc("m1-parent-doc", "父文档", "m1-parent", "脚本"),
    doc("m1-child-doc", "子文档", "m1-child", "分镜", [shot("m1-s1"), shot("m1-s2")]),
  );
  await a.call("/frame/workspace", state, "PUT");
  await a.p.goto("/#/0"); await a.p.reload(); await a.p.locator(".metrics").waitFor();
  await btn(a.p, "全部项目").click();
  const parentCard = a.p.locator(".cards article", { hasText: "M1父项目" }).first();
  await parentCard.waitFor();
  const parentText = await parentCard.innerText();
  assert.match(parentText, /2 镜/, "父卡片应含子项目镜头数: " + parentText);
  // 任务队列每文档仅一次
  await a.p.goto("/#/0"); await a.p.locator(".metrics").waitFor();
  const queueText = await a.p.locator(".queue").innerText();
  assert.ok(queueText.split("子文档").length - 1 <= 1, "任务队列子文档不应重复");
  // 归档子项目后统计回落
  await a.p.goto("/#/project/m1-child"); await a.p.waitForTimeout(800);
  await a.p.getByTitle("归档项目", { exact: true }).click();
  await a.p.waitForTimeout(1200);
  await btn(a.p, "全部项目").click();
  const parentText2 = await a.p.locator(".cards article", { hasText: "M1父项目" }).first().innerText();
  assert.doesNotMatch(parentText2, /2 镜/, "归档子项目后父统计应回落: " + parentText2);
  await snap(a.p, "m1-subproject");
  // 旧项目仅改名，字段不凭空出现
  await a.p.goto("/#/project/m1-old"); await a.p.waitForTimeout(800);
  await a.p.getByTitle("编辑项目", { exact: true }).click();
  await a.p.getByPlaceholder("输入名称").fill("M1旧项目改名");
  await btn(a.p, "保存").click();
  await a.p.waitForTimeout(1500);
  const after = await a.call("/frame/workspace");
  const old = after.projects.find((x) => x.id === "m1-old");
  assert.equal(old.name, "M1旧项目改名");
  assert.ok(!("platform" in old) || !old.platform, "旧项目不应凭空出现 platform");
  assert.ok(!("seconds" in old) || !old.seconds, "旧项目不应凭空出现 seconds");

  // 390 / 1366 遮挡检查：横向溢出
  for (const w of [390, 1366]) {
    await a.p.setViewportSize({ width: w, height: 900 });
    await a.p.goto("/#/0"); await a.p.waitForTimeout(800);
    const overflow = await a.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, w + " 宽度横向溢出 " + overflow);
    await snap(a.p, "m1-width-" + w);
  }
  console.log("PASS M1 muse-9b screenshots=" + out);
} catch (e) {
  console.log("FAIL M1", e.message);
  process.exitCode = 1;
} finally { await b.close(); }
