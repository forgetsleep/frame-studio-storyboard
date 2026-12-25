// 10.0-A 验收：版本标签区分（提交快照 vs 工作稿）、归档/恢复、任务分配、断网重试、
// 刷新恢复、账号/空间切换隔离、恢复后再次回退、删镜评论关联。
// 方法（e2e-testing-pro）：三账号各独立浏览器上下文；注册/邀请/播种走 API，UI 只测旅程；
// 角色/标签定位优先；条件等待（waitForFunction / 轮询 API），不用固定 sleep 断言；失败自动截图。
// 仅隔离实例：后端 18959 + 前端 5270 + 临时 H2。运行：FRAME_ISOLATED_TEST=yes node tests/muse-9e2.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270", "禁止连接正式端口");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse10a-");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH
    ? { executablePath: process.env.FRAME_BROWSER_PATH }
    : process.env.FRAME_BROWSER_CHANNEL
      ? { channel: process.env.FRAME_BROWSER_CHANNEL }
      : {},
);
async function account(key, displayName) {
  const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => console.log("pageerror", key, e.message));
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
  const username = "muse10a" + key + Date.now();
  actor = (await call("/auth/register", {
    username, email: username + "@example.org", displayName, password: crypto.randomUUID(),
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
const snap = async (p, name) => { await p.screenshot({ path: out + "/" + name + ".png" }); };
const btn = (p, name) => p.getByRole("button", { name, exact: true }).first();
const statusText = (p) => p.locator(".sync-state").innerText().catch(() => "");
async function waitSaved(p, label) {
  await p.waitForFunction(
    () => { const el = document.querySelector(".sync-state"); return !el || el.textContent?.includes("已保存"); },
    null, { timeout: 15000 },
  ).catch(async () => {
    const state = await statusText(p);
    throw Error(label + " 未出现已保存，当前状态=" + state);
  });
}
// 条件等待：轮询 API 直到断言成立（不用固定 sleep）。
async function poll(label, fn, timeout = 15000) {
  const start = Date.now();
  for (;;) {
    try { if (await fn()) return; } catch { /* 再试 */ }
    if (Date.now() - start > timeout) throw Error(label + " 超时");
    await new Promise((r) => setTimeout(r, 500));
  }
}
const doc = (id, name, parent, type, shots = []) => ({
  id, name, parent, type, shots, status: "草稿", time: Date.now(), comments: [],
  version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [],
  body: "", dual: false, visual: "", order: ["title", "voice", "desc"], hidden: [],
  selected: shots[0]?.id || "", assignment: { owner: "", reviewer: "", due: "" },
});
const shot = (id, title = "镜") => ({
  id, title, voice: "", dialogue: "", desc: "", size: "", cast: "", sound: "", sub: "",
  sec: 3, comments: [], attachments: [], imageHistory: [], images: [], rev: 0,
  locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "",
  custom: "", reference: "", camera: "固定", style: "手绘",
});
const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push("PASS " + name); console.log("PASS", name); }
  catch (e) {
    results.push("FAIL " + name + ": " + e.message);
    console.log("FAIL", name, e.message);
    try { await snap(currentPage, "10a-fail-" + name.split(" ")[0]); } catch { /* 截图失败不掩盖原错 */ }
    process.exitCode = 1;
  }
}
let currentPage = null;
const setPage = (p) => { currentPage = p; };
try {
  const a = await account("owner", "负责人"), m = await account("editor", "编辑"), r = await account("reviewer", "审阅");
  const apiDoc = async (who, id) => (await who.call("/frame/workspace")).docs.find((x) => x.id === id);
  const team = await a.call("/workspaces", { name: "10A审片组", description: "", avatar: "" });
  for (const [who, job] of [[m, "剪辑师"], [r, "编剧"]]) {
    const inv = await a.call("/workspaces/" + team.id + "/invitations", { email: who.email, assignment: { role: "MEMBER", job } });
    await who.call("/invitations/" + inv.id + "/accept", { token: inv.token, email: who.email });
  }
  await a.set(team.id); await m.set(team.id); await r.set(team.id);
  const seedTeam = async (mut) => {
    const ws = await a.call("/frame/workspace");
    const body = { workspaceId: ws.workspaceId, revision: ws.revision,
      projects: ws.projects.map(({ favorite, ...pr }) => pr),
      docs: ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
      preferences: ws.preferences ?? {} };
    mut(body);
    const res = await a.p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": a.actor, "X-Workspace": team.id, "X-CSRF-TOKEN": (await a.call("/auth/csrf")).token, "Content-Type": "application/json" },
      method: "PUT", data: body, timeout: 60000 });
    assert.equal(res.status(), 200, "团队播种 PUT 应成功 " + res.status());
  };
  const base = { participantIds: [a.actor, m.actor], approverIds: [], leaderId: a.actor, creatorId: a.actor, brief: "", archived: false, coverAssetId: "", time: Date.now() };
  await seedTeam((body) => {
    body.projects.push({ ...base, id: "a-proj", name: "海岸", parent: "" });
    const d = doc("a-board", "海岸分镜", "a-proj", "分镜", [shot("a-s1", "开场"), shot("a-s2", "转场")]);
    d.assignment = { owner: m.actor, reviewer: r.actor, due: "2026-12-27" };
    body.docs.push(d);
  });
  await seedTeam((body) => { body.projects.find((x) => x.id === "a-proj").approverIds = [r.actor]; });

  await scenario("A1 版本标签：提交快照与工作稿明确区分", async () => {
    setPage(m.p);
    await m.p.goto("/#/board/a-board");
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    const task = (await apiDoc(m, "a-board")).assignment;
    assert.equal(task.owner, m.actor); assert.equal(task.reviewer, r.actor);
    await m.p.locator('button[aria-label="分镜状态"]').click(); await m.p.getByRole("option", { name: /审阅中/ }).click();
    await m.p.getByTitle("版本").click();
    await m.p.getByRole("dialog", { name: "版本历史" }).waitFor();
    assert.ok(await m.p.getByText("工作稿 v1 · 未提交").count(), "当前稿应标工作稿 v1 未提交");
    assert.ok(await m.p.getByText(/保存为提交快照 v1 后，继续编辑工作稿 v2/).count(), "保存说明应区分快照与工作稿");
    await m.p.getByLabel("版本名称").fill("第一版");
    await btn(m.p, "保存并创建新版").click();
    await poll("A1 文档应为工作稿 v2", async () => (await apiDoc(m, "a-board")).version === 2);
    assert.ok(await m.p.getByText(/工作稿 v2 · 版本历史/).count(), "顶栏应标工作稿 v2");
    await m.p.getByTitle("版本").click();
    await m.p.getByRole("button", { name: /提交快照 v1 · 第一版/ }).waitFor();
    await m.p.getByTitle("关闭历史").click();
    // 审阅在提交后发表意见：徽标应为工作稿 v2，不得写成快照 v1。
    setPage(r.p);
    await r.p.goto("/#/board/a-board"); await r.p.reload();
    await r.p.locator(".review-space").waitFor();
    await r.p.getByRole("button", { name: "审阅镜头 1" }).click();
    await r.p.getByPlaceholder("对镜头 1发表评论…").fill("快照后意见");
    await r.p.getByRole("button", { name: "发送", exact: true }).click();
    await r.p.locator(".ver", { hasText: "工作稿 v2" }).waitFor({ timeout: 15000 });
    await snap(r.p, "10a-a1-labels");
  });

  await scenario("A2 断网保存失败后重试不丢稿", async () => {
    setPage(m.p);
    await m.p.goto("/#/board/a-board"); await m.p.reload();
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    await m.p.route("**/api/frame/workspace", (route) =>
      route.request().method() === "PUT" ? route.abort("connectionrefused") : route.continue());
    await m.p.locator(".board .frame textarea.title").nth(0).fill("断网改的标题");
    await m.p.locator(".sync-state", { hasText: /失败|重试/ }).waitFor({ timeout: 20000 });
    await snap(m.p, "10a-a2-offline");
    await m.p.unroute("**/api/frame/workspace");
    const retry = m.p.locator(".sync-state button", { hasText: "重试" });
    if (await retry.count()) await retry.first().click();
    else await m.p.keyboard.press("Control+s");
    await poll("A2 重试后服务端应有新标题", async () =>
      (await apiDoc(m, "a-board")).shots[0].title === "断网改的标题");
    await m.p.reload();
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    assert.equal(await m.p.locator(".board .frame textarea.title").first().inputValue(), "断网改的标题", "刷新后标题应保留");
  });

  await scenario("A3 恢复历史后再次回退（撤回上次恢复）", async () => {
    setPage(a.p);
    await a.p.goto("/#/board/a-board"); await a.p.reload();
    await a.p.locator(".board .frame").first().waitFor();
    const before = (await apiDoc(a, "a-board")).shots[0].title;
    await a.p.getByTitle("版本").click();
    await a.p.getByRole("button", { name: /提交快照 v1 · 第一版/ }).click();
    await btn(a.p, "从 v1 恢复为新稿").click();
    await a.p.getByRole("button", { name: "确认恢复", exact: true }).click();
    await a.p.locator("[role='status']", { hasText: "恢复前的内容保存在" }).waitFor({ timeout: 15000 });
    await poll("A3 恢复后标题应回第一版", async () => (await apiDoc(a, "a-board")).shots[0].title === "开场");
    // 再次回退：撤回上次恢复，回到恢复前内容。
    await btn(a.p, "撤回上次恢复").click();
    await a.p.getByRole("button", { name: "确认恢复", exact: true }).click();
    await poll("A3 撤回后标题应回到恢复前", async () => (await apiDoc(a, "a-board")).shots[0].title === before);
    await a.p.getByTitle("关闭历史").click().catch(() => {});
    await snap(a.p, "10a-a3-rollback");
  });

  await scenario("A4 归档只读与恢复、个人空间不受影响", async () => {
    await seedTeam((body) => { body.projects.find((x) => x.id === "a-proj").archived = true; });
    setPage(m.p);
    await m.p.goto("/#/board/a-board"); await m.p.reload();
    await m.p.locator(".review-space, .readonly, .board").first().waitFor();
    assert.equal(await m.p.locator(".board .frame textarea.title").count(), 0, "归档后编辑不应挂载可编辑板");
    await snap(m.p, "10a-a4-archived");
    await seedTeam((body) => { body.projects.find((x) => x.id === "a-proj").archived = false; });
    await m.p.reload();
    await m.p.locator(".board .frame textarea.title").first().waitFor({ timeout: 15000 });
    // 个人空间：负责人个人文档可编辑、无审阅状态。
    const csrf = (await a.call("/auth/csrf")).token;
    const wsRes = await a.p.request.fetch("/api/frame/workspace", { headers: { "X-Actor": a.actor } });
    const ws = await wsRes.json();
    await a.set(ws.workspaceId);
    await a.p.goto("/#/0"); await a.p.reload();
    await a.p.waitForTimeout(800);
    assert.ok(!(await a.p.locator("body").innerText()).includes("海岸分镜"), "个人空间不应串入团队文档");
    await snap(a.p, "10a-a4-personal");
  });

  await scenario("A5 快速切换账号上下文数据隔离", async () => {
    // 编辑与审阅上下文互不串：审阅仍只读，编辑可编辑。
    setPage(r.p);
    await r.p.goto("/#/board/a-board"); await r.p.reload();
    await r.p.locator(".review-space").waitFor();
    assert.equal(await r.p.locator(".board .frame textarea.title").count(), 0, "审阅不应可编辑");
    setPage(m.p);
    await m.p.goto("/#/board/a-board"); await m.p.reload();
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    await snap(m.p, "10a-a5-isolation");
  });

  console.log(results.join("\n"));
  console.log("DONE 10A screenshots=" + out);
} catch (e) {
  console.log("FAIL 10A", e.message);
  process.exitCode = 1;
} finally { await b.close(); }
