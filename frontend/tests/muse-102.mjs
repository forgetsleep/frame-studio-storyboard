// 10.2 验收：项目与团队管理优化。
// C1 个人首页只有一个「新建项目」入口；C2 新建项目默认只需填名称，更多设置折叠、时长留空按 30 秒；
// C3 团队首页指标与待办队列（含逾期标红）；C4 项目详情进度一览 + 任务分工默认展开；
// C5 归档/恢复需确认；C6 成员页工作量；C7 favicon 不再 404、控制台无错误。仅隔离 18959/5270。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = "http://127.0.0.1:5270";
const out = (process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/night-")) + "/102";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(process.env.FRAME_BROWSER_PATH ? {executablePath:process.env.FRAME_BROWSER_PATH} : {channel:"chrome"});
const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push("PASS " + name); console.log("PASS " + name); }
  catch (e) { results.push("FAIL " + name + ": " + e.message); console.log("FAIL " + name + ": " + e.message); process.exitCode = 1; }
}
async function account(key, displayName) {
  const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(20000);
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
  const username = "m102" + key + Date.now();
  actor = (await call("/auth/register", { username, email: username + "@example.org", displayName, password: crypto.randomUUID() })).id;
  return { p, ctx, call, actor, email: username + "@example.org",
    set: async (id) => { space = id; await p.addInitScript(([id2, a2]) => sessionStorage.setItem("frame-space-" + a2, id2), [id, actor]); } };
}
const doc = (id, name, parent, type, shots = []) => ({ id, name, parent, type, shots, status: "草稿", time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc"], hidden: [], selected: shots[0]?.id || "", assignment: { owner: "", reviewer: "", due: "" } });
const shot = (id, title = "镜") => ({ id, title, voice: "", dialogue: "", desc: "", size: "", cast: "", sound: "", sub: "", sec: 3, comments: [], attachments: [], imageHistory: [], images: [], rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "", reference: "", camera: "固定", style: "手绘" });
const snap = async (p, n) => { await p.waitForTimeout(500); await p.screenshot({ path: out + "/" + n + ".png" }); };
const setViewport = async (p, w, h = 900) => { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); };

try {
  const solo = await account("solo", "独行者");
  const mgr = await account("mgr", "项目经理"), mem = await account("mem", "小满");
  const team = await mgr.call("/workspaces", { name: "10.2 验收组", description: "", avatar: "" });
  const inv = await mgr.call("/workspaces/" + team.id + "/invitations", { email: mem.email, assignment: { role: "MEMBER", job: "编剧" } });
  await mem.call("/invitations/" + inv.id + "/accept", { token: inv.token, email: mem.email });
  await mgr.set(team.id); await mem.set(team.id);
  const p = mgr.p;
  const errors = [], failedReq = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  p.on("requestfailed", (r) => failedReq.push("FAILED " + r.url()));
  p.on("response", (r) => { if (r.status() >= 400) failedReq.push(r.status() + " " + r.url()); });
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const put = async (body2) => {
    const res = await p.request.fetch("/api/frame/workspace", { headers: { "X-Actor": mgr.actor, "X-Workspace": team.id, "X-CSRF-TOKEN": (await mgr.call("/auth/csrf")).token, "Content-Type": "application/json" }, method: "PUT", data: body2, timeout: 60000 });
    if (!res.ok()) throw Error("seed PUT " + res.status() + " " + (await res.text()).slice(0, 300));
  };
  const ws = await mgr.call("/frame/workspace");
  const body = { workspaceId: ws.workspaceId, revision: ws.revision, projects: ws.projects.map(({ favorite, ...pr }) => pr), docs: ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })), preferences: ws.preferences ?? {} };
  const proj = { id: "p102", name: "海边旅行 · 团队版", parent: "", platform: "抖音", seconds: 30, deadline: tomorrow, leaderId: mgr.actor, creatorId: mgr.actor, participantIds: [mgr.actor, mem.actor], approverIds: [], brief: "团队协作示例项目", time: Date.now(), archived: false, coverPreset: null };
  const script = doc("d102s", "海边旅行 · 脚本", "p102", "脚本");
  script.status = "制作中"; script.body = "清晨的海边车站\n列车沿着海岸线出发"; script.assignment = { owner: mem.actor, reviewer: mgr.actor, due: yesterday };
  const board = doc("d102b", "海边旅行 · 分镜", "p102", "分镜", [shot("s1", "车站"), shot("s2", "列车")]);
  board.status = "审阅中"; board.assignment = { owner: mem.actor, reviewer: mgr.actor, due: tomorrow };
  body.projects.unshift(proj); body.docs.unshift(board, script);
  await put(body);
  const ws2 = await mgr.call("/frame/workspace");
  await put({ workspaceId: ws2.workspaceId, revision: ws2.revision, projects: ws2.projects.map((pr) => pr.id === "p102" ? { ...pr, approverIds: [mgr.actor] } : pr), docs: ws2.docs, preferences: ws2.preferences ?? {} });

  await scenario("C1 个人首页：只有一个新建项目入口", async () => {
    const sp = solo.p;
    await sp.goto("/#/0");
    await sp.locator(".hero, .metrics").first().waitFor();
    await sp.waitForTimeout(800);
    const visible = await sp.locator("button").evaluateAll((els) => els.filter((e) => e.offsetParent !== null && e.textContent.includes("新建项目")).length);
    assert.equal(visible, 1, "空个人首页可见新建项目按钮应为 1 个，实测=" + visible);
    assert.match(await sp.locator(".empty9").innerText(), /尚未创建项目，点击右上角/, "空状态应指引到顶栏入口");
  });

  await scenario("C2 新建项目：更多设置折叠、时长留空按 30 秒", async () => {
    await p.goto("/#/0");
    await p.locator(".metrics").waitFor();
    await p.getByRole("button", { name: "新建项目", exact: true }).first().click();
    await p.locator(".dialog").waitFor();
    assert.equal(await p.locator(".dialog .more9").count(), 1, "应有更多设置折叠区");
    assert.equal(await p.locator(".dialog .more9").evaluate((el) => el.open), false, "更多设置默认应折叠");
    assert.equal(await p.locator(".dialog input[type=number]").getAttribute("required"), null, "时长不应再必填");
    await p.locator(".dialog .more9 summary").click();
    await p.waitForTimeout(300);
    assert.equal(await p.locator(".dialog .more9").evaluate((el) => el.open), true, "点击后应展开更多设置");
    await p.locator(".dialog input[type=number]").fill("");
    await snap(p, "102-after-create-dialog-1366");
    await setViewport(p, 390, 844);
    await snap(p, "102-after-create-dialog-390");
    await setViewport(p, 1366);
    await p.getByPlaceholder("项目名称").fill("只填名称的项目");
    await p.getByRole("button", { name: "创建项目", exact: true }).click();
    await p.waitForURL("**/project/**");
    await p.waitForTimeout(1000);
    assert.match(await p.locator(".spot").innerText(), /30 秒/, "时长留空应默认 30 秒，实测=" + (await p.locator(".spot").innerText()).replace(/\n/g, " "));
  });

  await scenario("C3 团队首页：指标与待办队列、逾期标红", async () => {
    await p.goto("/#/0");
    await p.locator(".metrics").waitFor();
    await p.waitForTimeout(800);
    const metrics = (await p.locator(".metrics").innerText()).replace(/\n/g, " ");
    assert.match(metrics, /进行中项目\s*2/, "进行中应为 2（种子项目 + C2 新建的只填名称项目），实测=" + metrics);
    assert.match(metrics, /待审文档\s*1/, "待审应为 1，实测=" + metrics);
    assert.match(metrics, /三天内到期及逾期\s*2/, "临近截止及逾期应为 2，实测=" + metrics);
    // 点第三个指标：临近截止及逾期队列应含两份文档，逾期日期标红
    await p.locator(".metrics button").nth(2).click();
    await p.waitForTimeout(500);
    assert.match(await p.locator(".queue").innerText(), /海边旅行 · 分镜/, "逾期队列应含分镜");
    assert.match(await p.locator(".queue").innerText(), /海边旅行 · 脚本/, "逾期队列应含脚本");
    assert.ok((await p.locator(".queue .late").count()) >= 1, "逾期日期应标红");
    await snap(p, "102-after-team-home-1366");
    await setViewport(p, 390, 844);
    await snap(p, "102-after-team-home-390");
    await setViewport(p, 1366);
  });

  await scenario("C4 项目详情：进度一览 + 任务分工默认展开", async () => {
    await p.goto("/#/project/p102");
    await p.waitForTimeout(1200);
    const prog = (await p.locator(".progress9").innerText()).replace(/\n/g, " ");
    assert.match(prog, /制作中 1/, "进度应含制作中 1，实测=" + prog);
    assert.match(prog, /审阅中 1/, "进度应含审阅中 1，实测=" + prog);
    assert.match(prog, /已逾期 1/, "进度应含已逾期 1，实测=" + prog);
    assert.equal(await p.locator("details summary").first().evaluate((el) => el.parentElement.open), true, "团队项目任务分工应默认展开");
    assert.match(await p.locator("details").first().innerText(), /海边旅行 · 分镜/, "展开后应直接看到任务表");
    await snap(p, "102-after-project-detail-1366");
    await setViewport(p, 390, 844);
    await snap(p, "102-after-project-detail-390");
    await setViewport(p, 1366);
  });

  await scenario("C5 归档与恢复需确认", async () => {
    await p.goto("/#/project/p102");
    await p.waitForTimeout(1000);
    let dialogText = "";
    p.once("dialog", (d) => { dialogText = d.message(); });
    await p.locator('button[title="归档项目"]').click();
    await p.waitForTimeout(800);
    assert.match(dialogText, /确定归档/, "归档应先弹出确认，实测=" + dialogText);
    await p.waitForURL("**/0");
    await p.waitForTimeout(800);
    assert.equal(await p.locator(".cards article").filter({ hasText: "海边旅行 · 团队版" }).count(), 0, "归档后项目应不在列表");
    // 已归档视图恢复
    await p.locator('button[title="已归档项目"]').click();
    await p.waitForTimeout(800);
    assert.match(await p.locator(".folders").innerText(), /海边旅行 · 团队版/, "已归档视图应列出该项目");
    let dialogText2 = "";
    p.once("dialog", (d) => { dialogText2 = d.message(); });
    await p.locator(".folders button").filter({ hasText: "海边旅行 · 团队版" }).click();
    await p.waitForTimeout(800);
    assert.match(dialogText2, /确定恢复/, "恢复应先弹出确认，实测=" + dialogText2);
    await p.goto("/#/0");
    await p.waitForTimeout(800);
    assert.ok((await p.locator(".cards article").filter({ hasText: "海边旅行 · 团队版" }).count()) >= 1, "恢复后项目应回到列表");
  });

  await scenario("C6 成员页：工作量与 390 布局", async () => {
    await p.goto("/#/3");
    await p.waitForTimeout(1200);
    const txt = await p.locator(".members").innerText();
    assert.match(txt, /负责 2 项 · 待审 0 项/, "小满应负责 2 项，实测=" + txt.slice(0, 200).replace(/\n/g, " "));
    await snap(p, "102-after-members-1366");
    await setViewport(p, 390, 844);
    await snap(p, "102-after-members-390");
    await setViewport(p, 1366);
  });

  await scenario("C7 favicon 不再 404、控制台无错误", async () => {
    const r = await p.request.get("/favicon.ico");
    assert.equal(r.status(), 200, "favicon.ico 应返回 200");
    assert.equal(errors.length, 0, "控制台错误应为 0，实测=" + JSON.stringify(errors));
    const bad = failedReq.filter((x) => !x.includes("favicon"));
    assert.equal(bad.length, 0, "失败请求应为 0，实测=" + JSON.stringify(bad));
  });

  fs.writeFileSync(out + "/results.json", JSON.stringify({ results, errors, failedReq }, null, 2));
  console.log(results.join("\n"));
} finally {
  await b.close();
}
