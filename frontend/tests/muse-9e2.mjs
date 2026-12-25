// 9E-2 验收：版本管理与团队审片闭环 —— 建组分工 → 提交 v1 → 审阅定位提意见 →
// 退回修改 → 提交 v2 → 处理意见 → 审核通过 → 历史恢复；评论按版本区分、排序后不错位。
// 方法（e2e-testing-pro）：三账号各独立浏览器上下文；注册/邀请/播种走 API，UI 只测旅程；
// 角色/标签定位优先；条件等待（waitForFunction / 轮询 API），不用固定 sleep 断言；失败自动截图。
// 仅隔离实例：后端 18959 + 前端 5270 + 临时 H2。运行：FRAME_ISOLATED_TEST=yes node tests/muse-9e2.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270", "禁止连接正式端口");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse9e2-");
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
  const username = "muse9e2" + key + Date.now();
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
    try { await snap(currentPage, "9e2-fail-" + name.split(" ")[0]); } catch { /* 截图失败不掩盖原错 */ }
    process.exitCode = 1;
  }
}
let currentPage = null;
const setPage = (p) => { currentPage = p; };
try {
  const a = await account("owner", "负责人"), m = await account("editor", "编辑"), r = await account("reviewer", "审阅");
  const apiDoc = async (who, id) => (await who.call("/frame/workspace")).docs.find((x) => x.id === id);
  const apiFeed = async (who, teamId, docId) => who.call("/frame/reviews/" + teamId + "/" + docId);

  // 建组与邀请（API 播种）：负责人建组，邀请编辑（剪辑师）与审阅（编剧），两人接受。
  const team = await a.call("/workspaces", { name: "9E2审片组", description: "", avatar: "" });
  const invM = await a.call("/workspaces/" + team.id + "/invitations", { email: m.email, assignment: { role: "MEMBER", job: "剪辑师" } });
  const invR = await a.call("/workspaces/" + team.id + "/invitations", { email: r.email, assignment: { role: "MEMBER", job: "编剧" } });
  await m.call("/invitations/" + invM.id + "/accept", { token: invM.token, email: m.email });
  await r.call("/invitations/" + invR.id + "/accept", { token: invR.token, email: r.email });
  await a.set(team.id); await m.set(team.id); await r.set(team.id);
  // 负责人播种项目 + 分镜（2 镜）；审批人须创建后分配（新建带审批人会被 400 拒绝）。
  const seedTeam = async (mut) => {
    const ws = await a.call("/frame/workspace");
    const body = {
      workspaceId: ws.workspaceId, revision: ws.revision,
      projects: ws.projects.map(({ favorite, ...pr }) => pr),
      docs: ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
      preferences: ws.preferences ?? {},
    };
    mut(body);
    const res = await a.p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": a.actor, "X-Workspace": team.id, "X-CSRF-TOKEN": (await a.call("/auth/csrf")).token, "Content-Type": "application/json" },
      method: "PUT", data: body, timeout: 60000,
    });
    assert.equal(res.status(), 200, "团队播种 PUT 应成功");
  };
  {
    const base = { participantIds: [a.actor, m.actor], approverIds: [], leaderId: a.actor, creatorId: a.actor, brief: "", archived: false, coverAssetId: "", time: Date.now() };
    await seedTeam((body) => {
      body.projects.push({ ...base, id: "e2-proj", name: "夏天", parent: "" });
      body.docs.push(doc("e2-board", "夏天分镜", "e2-proj", "分镜", [shot("e2-s1", "开场"), shot("e2-s2", "转场")]));
    });
    await seedTeam((body) => {
      body.projects.find((x) => x.id === "e2-proj").approverIds = [r.actor];
    });
  }
  // 个人文档种在负责人个人空间（不带 X-Workspace 头），不走团队流程。
  let personalId = "";
  {
    const csrf = (await a.call("/auth/csrf")).token;
    const getWs = async () => {
      const r0 = await a.p.request.fetch("/api/frame/workspace", {
        headers: { "X-Actor": a.actor }, timeout: 60000,
      });
      assert.equal(r0.status(), 200, "读取个人空间应成功");
      return r0.json();
    };
    const ws = await getWs();
    personalId = ws.workspaceId;
    const body = {
      workspaceId: ws.workspaceId, revision: ws.revision,
      projects: [...ws.projects.map(({ favorite, ...pr }) => pr),
        { id: "e2-personal", name: "9E2个人", parent: "", participantIds: [a.actor], approverIds: [], leaderId: a.actor, creatorId: a.actor, brief: "", archived: false, coverAssetId: "", time: Date.now() }],
      docs: [...ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
        doc("e2-personal-doc", "个人分镜", "e2-personal", "分镜", [shot("e2-p1", "个人镜")])],
      preferences: ws.preferences ?? {},
    };
    const res = await a.p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": a.actor, "X-CSRF-TOKEN": csrf, "Content-Type": "application/json" },
      method: "PUT", data: body, timeout: 60000,
    });
    assert.equal(res.status(), 200, "个人播种 PUT 应成功");
  }

  await scenario("E1 建组分工：三成员、编辑参与、审阅审批", async () => {
    setPage(a.p);
    const members = await a.call("/workspaces/" + team.id + "/members");
    assert.equal(members.length, 3, "团队应有 3 名成员");
    const ws = await a.call("/frame/workspace");
    const proj = ws.projects.find((x) => x.id === "e2-proj");
    assert.ok(proj.participantIds.includes(m.actor), "编辑应在参与者名单");
    assert.ok(proj.approverIds.includes(r.actor), "审阅应在审批人名单");
    assert.equal(proj.leaderId, a.actor, "负责人应为项目负责人");
    // 编辑打开分镜可编辑；审阅打开分镜直接进入只读审阅页。
    await m.p.goto("/#/board/e2-board");
    await m.p.locator(".board .frame").first().waitFor();
    assert.equal(await m.p.locator(".board .frame").count(), 2, "编辑应看到 2 镜可编辑板");
    await r.p.goto("/#/board/e2-board");
    await r.p.locator(".review-space").waitFor();
    assert.equal(await r.p.locator(".board .frame").count(), 0, "审阅不应挂载可编辑分镜板");
    assert.ok(await r.p.getByRole("button", { name: "审阅镜头 1" }).count(), "审阅应看到镜头卡片");
    await snap(r.p, "9e2-e1-review");
  });

  await scenario("E2 编辑提交第一版：改镜、审阅中、保存 v1", async () => {
    setPage(m.p);
    await m.p.goto("/#/board/e2-board");
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    await m.p.locator(".board .frame textarea.title").nth(0).fill("开场·海边");
    await m.p.locator(".board .frame textarea.title").nth(1).fill("转场·日落");
    await waitSaved(m.p, "E2-edit");
    await m.p.locator('button[aria-label="分镜状态"]').click(); await m.p.getByRole("option", { name: /审阅中/ }).click();
    await poll("E2 状态应为审阅中", async () => (await apiDoc(m, "e2-board")).status === "审阅中");
    // 版本对话框保存第一版。
    await m.p.getByTitle("版本").click();
    await m.p.getByRole("dialog", { name: "版本历史" }).waitFor();
    await m.p.getByLabel("版本名称").fill("第一版");
    await m.p.getByLabel("修改说明").fill("提交审阅");
    await btn(m.p, "保存并创建新版").click();
    await poll("E2 文档版本应为 2", async () => (await apiDoc(m, "e2-board")).version === 2);
    // 保存成功后对话框自动关闭，无需再点关闭。
    await snap(m.p, "9e2-e2-v1");
  });

  await scenario("E3 审阅定位提意见：镜头评论 + 时间点评论 + 跳转", async () => {
    setPage(r.p);
    await r.p.goto("/#/board/e2-board");
    await r.p.reload();
    await r.p.locator(".review-space").waitFor();
    await r.p.getByRole("button", { name: "审阅镜头 1" }).click();
    await r.p.getByPlaceholder("对镜头 1发表评论…").waitFor();
    await r.p.getByPlaceholder("对镜头 1发表评论…").fill("第一镜构图太紧，主体偏右");
    await r.p.getByRole("button", { name: "发送", exact: true }).click();
    await r.p.getByRole("button", { name: "第一镜构图太紧，主体偏右" }).waitFor({ timeout: 15000 });
    // 时间点评论走 API（与 UI 评论同一接口），再回 UI 验证定位。
    await r.call("/frame/reviews/" + team.id + "/e2-board",
      { action: "post", shotId: "e2-s1", offset: 1.5, text: "1.5s 处转场太快", team: true });
    await r.p.reload();
    await r.p.locator(".review-space").waitFor();
    await r.p.getByRole("button", { name: "审阅镜头 1" }).click();
    await r.p.getByRole("button", { name: "1.5s 处转场太快" }).waitFor({ timeout: 15000 });
    assert.ok(await r.p.getByRole("button", { name: "+0:01.50" }).count(), "时间点评论应显示 +0:01.50");
    // 第二镜也留一条意见，供 E5 验证排序后评论跟镜头走。
    await r.p.getByRole("button", { name: "返回全部分镜" }).click();
    await r.p.getByRole("button", { name: "审阅镜头 2" }).click();
    await r.p.getByPlaceholder("对镜头 2发表评论…").fill("第二镜光线偏暗");
    await r.p.getByRole("button", { name: "发送", exact: true }).click();
    await r.p.getByRole("button", { name: "第二镜光线偏暗" }).waitFor({ timeout: 15000 });
    // 编辑在审阅模式点时间点评论，应跳出审阅页进入动态分镜定位。
    setPage(m.p);
    await m.p.goto("/#/board/e2-board");
    await m.p.reload();
    await m.p.locator(".board .frame").first().waitFor();
    await btn(m.p, "审阅").click();
    await m.p.locator(".review-space").waitFor();
    await m.p.getByRole("button", { name: "审阅镜头 1" }).click();
    await m.p.getByRole("button", { name: "1.5s 处转场太快" }).waitFor({ timeout: 15000 });
    await m.p.getByRole("button", { name: "1.5s 处转场太快" }).click();
    await m.p.getByRole("button", { name: /在动态分镜查看/ }).waitFor({ timeout: 10000 });
    await m.p.getByRole("button", { name: /在动态分镜查看/ }).click();
    await m.p.locator(".review-space").waitFor({ state: "detached", timeout: 10000 });
    assert.ok(await m.p.locator(".board").count(), "定位后应回到分镜板动态视图");
    await snap(m.p, "9e2-e3-locate");
  });

  await scenario("E4 退回修改→提交第二版→处理意见→审核通过", async () => {
    setPage(r.p);
    // 审阅在审阅页直接退回修改（9E-2 新增入口）。
    await r.p.goto("/#/board/e2-board");
    await r.p.reload();
    await r.p.locator(".review-space").waitFor();
    await r.p.locator('select[aria-label="审阅状态"]').selectOption("要求修改");
    await poll("E4 状态应为要求修改", async () => (await apiDoc(r, "e2-board")).status === "要求修改");
    // 编辑修改并加一镜，提交第二版。
    setPage(m.p);
    await m.p.goto("/#/board/e2-board");
    await m.p.reload();
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    await m.p.locator(".board .frame textarea.title").nth(0).fill("开场·海边已调");
    await btn(m.p, "添加镜头").click();
    await m.p.locator(".board .frame textarea.title").nth(2).waitFor();
    await m.p.locator(".board .frame textarea.title").nth(2).fill("结尾·篝火");
    await waitSaved(m.p, "E4-edit");
    await m.p.locator('button[aria-label="分镜状态"]').click(); await m.p.getByRole("option", { name: /审阅中/ }).click();
    await m.p.getByTitle("版本").click();
    await m.p.getByRole("dialog", { name: "版本历史" }).waitFor();
    await m.p.getByLabel("版本名称").fill("第二版");
    await m.p.getByLabel("修改说明").fill("按意见调整构图，补结尾");
    await btn(m.p, "保存并创建新版").click();
    await poll("E4 文档版本应为 3", async () => (await apiDoc(m, "e2-board")).version === 3);
    // 保存成功后对话框自动关闭，无需再点关闭。
    // 审阅在新版下发表意见、解决旧版意见、审核通过。
    setPage(r.p);
    await r.p.goto("/#/board/e2-board");
    await r.p.reload();
    await r.p.locator(".review-space").waitFor();
    await r.p.getByRole("button", { name: "审阅镜头 1" }).click();
    await r.p.getByPlaceholder("对镜头 1发表评论…").fill("第二版已确认，构图可以");
    await r.p.getByRole("button", { name: "发送", exact: true }).click();
    await r.p.getByRole("button", { name: "第二版已确认，构图可以" }).waitFor({ timeout: 15000 });
    // 全部评论总览：当前版在前、旧版在后，分隔线与版本徽标俱在。
    await r.p.getByRole("button", { name: "返回全部分镜" }).click().catch(() => {});
    await r.p.locator(".older-divider", { hasText: "以下为更早版本" }).waitFor({ timeout: 15000 });
    assert.ok(await r.p.locator(".ver", { hasText: "v2" }).count(), "旧版意见应带 v2 徽标");
    assert.ok(await r.p.locator(".ver", { hasText: "v3" }).count(), "当前版意见应带 v3 徽标");
    // 解决第一版的镜头意见。
    await r.p.getByRole("button", { name: "审阅镜头 1" }).click();
    const old = r.p.locator(".feedback", { hasText: "第一镜构图太紧，主体偏右" });
    await old.getByRole("button", { name: "未解决" }).click();
    await old.getByRole("button", { name: "已解决" }).waitFor({ timeout: 10000 });
    await poll("E4 旧意见应已解决", async () =>
      (await apiFeed(r, team.id, "e2-board")).comments.find((c) => c.text === "第一镜构图太紧，主体偏右")?.done === true);
    await r.p.locator('select[aria-label="审阅状态"]').selectOption("已完成");
    await poll("E4 状态应为已完成", async () => (await apiDoc(r, "e2-board")).status === "已完成");
    await snap(r.p, "9e2-e4-approved");
  });

  await scenario("E5 历史恢复：回到 v1、自动备份、意见不丢、排序不错位", async () => {
    setPage(a.p);
    await a.p.goto("/#/board/e2-board");
    await a.p.locator(".board .frame").first().waitFor();
    await a.p.getByTitle("版本").click();
    await a.p.getByRole("dialog", { name: "版本历史" }).waitFor();
    await a.p.getByRole("button", { name: /v1 · 第一版/ }).click();
    await btn(a.p, "从 v1 恢复为新稿").click();
    await a.p.getByRole("button", { name: "确认恢复", exact: true }).waitFor({ timeout: 10000 });
    await a.p.getByRole("button", { name: "确认恢复", exact: true }).click();
    await a.p.locator("[role='status']", { hasText: "恢复前的内容保存在 v" }).waitFor({ timeout: 15000 });
    await a.p.getByTitle("关闭历史").click();
    await poll("E5 恢复后文档应为 v5、2 镜、草稿", async () => {
      const d = await apiDoc(a, "e2-board");
      return d.version === 5 && d.shots.length === 2 && d.status === "草稿";
    });
    const history = await a.call("/frame/documents/e2-board/versions");
    assert.equal(history.length, 4, "历史应有 v1、v2、恢复前自动保存、恢复自 v1 共 4 条");
    assert.ok(history.some((h) => h.name === "恢复前自动保存"), "恢复前应自动保存当前稿");
    const feed = await apiFeed(a, team.id, "e2-board");
    assert.equal(feed.comments.length, 4, "恢复后 4 条意见应都在");
    assert.deepEqual([...new Set(feed.comments.map((c) => c.version))].sort(), [2, 3], "意见版本戳应为 v2/v3，不混淆");
    // 排序：编辑把第二镜上移，评论仍跟镜头走。
    setPage(m.p);
    await m.p.goto("/#/board/e2-board");
    await m.p.reload();
    await m.p.locator(".board .frame").first().waitFor();
    // 等服务端 revision 稳定（负责人页恢复后的保存已落定），再排序，避免 409。
    let lastRev = -1, stable = 0;
    await poll("E5 revision 应稳定", async () => {
      const rev = (await m.call("/frame/workspace")).revision;
      if (rev === lastRev) { stable++; return stable >= 2; }
      lastRev = rev; stable = 0; return false;
    });
    const card = m.p.locator(".board .frame").nth(1);
    await card.locator(".pic").hover();
    await card.locator(".hover button").first().click();
    await m.p.locator(".popup button", { hasText: "上移" }).first().click();
    await waitSaved(m.p, "E5-move");
    const d = await apiDoc(m, "e2-board");
    assert.deepEqual(d.shots.map((s) => s.id), ["e2-s2", "e2-s1"], "上移后顺序应为转场、开场");
    const feed2 = await apiFeed(m, team.id, "e2-board");
    const byShot = {};
    for (const c of feed2.comments) (byShot[c.shotId] ??= []).push(c.text);
    assert.deepEqual(byShot["e2-s1"], ["第一镜构图太紧，主体偏右", "1.5s 处转场太快", "第二版已确认，构图可以"], "开场镜的意见应跟镜头走");
    assert.deepEqual(byShot["e2-s2"], ["第二镜光线偏暗"], "转场镜意见不应错位");
    await snap(m.p, "9e2-e5-restored");
  });

  await scenario("E6 个人空间不强制走团队审批", async () => {
    setPage(a.p);
    // 负责人页已切到团队空间：先切回个人空间再打开个人文档。
    await a.set(personalId);
    await a.p.goto("/#/board/e2-personal-doc");
    await a.p.reload();
    await a.p.locator(".board .frame").first().waitFor();
    await a.p.locator('button[aria-label="分镜状态"]').click();
    const options = await a.p.locator('[role="listbox"][aria-label="分镜状态"] [role="option"] b').allTextContents();
    await a.p.keyboard.press("Escape");
    assert.ok(!options.includes("审阅中") && !options.includes("要求修改"), "个人空间状态不应含审阅中/要求修改，当前=" + options.join(","));
    assert.equal(await a.p.getByRole("button", { name: "审阅", exact: true }).count(), 0, "个人空间不应有审阅入口");
    await a.p.locator(".board .frame textarea.title").first().fill("个人镜已改");
    await waitSaved(a.p, "E6");
    assert.equal((await apiDoc(a, "e2-personal-doc")).shots[0].title, "个人镜已改", "个人编辑保存应正常");
    await snap(a.p, "9e2-e6-personal");
  });

  console.log(results.join("\n"));
  console.log("DONE 9E-2 screenshots=" + out);
} catch (e) {
  console.log("FAIL 9E-2", e.message);
  process.exitCode = 1;
} finally { await b.close(); }
