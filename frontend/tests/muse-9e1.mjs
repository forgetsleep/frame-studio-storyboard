// 9E-1 验收：权限与数据可靠性 —— 只读零镜不写入、双上下文 409 保稿、
// 画布保存失败不重复建修订、撤销重做含状态、归档直达只读、个人空间不受影响。
// 仅隔离实例：后端 18959 + 前端 5270 + 临时 H2。运行：FRAME_ISOLATED_TEST=yes node tests/muse-9e1.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270", "禁止连接正式端口");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse9e1-");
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
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => console.log("pageerror", n, e.message));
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
  async function rawPutWorkspace(mut) {
    const ws = await call("/frame/workspace");
    const body = {
      workspaceId: ws.workspaceId,
      revision: ws.revision,
      projects: ws.projects.map(({ favorite, ...pr }) => pr),
      docs: ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
      preferences: ws.preferences ?? {},
    };
    mut(body);
    const r = await p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": actor, ...(space ? { "X-Workspace": space } : {}), "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" },
      method: "PUT", data: body, timeout: 60000,
    });
    return r.status();
  }
  const username = "muse9e1" + n + Date.now();
  actor = (await call("/auth/register", {
    username, email: username + "@example.org", displayName: n, password: crypto.randomUUID(),
  })).id;
  return {
    p, ctx, call, rawPutWorkspace, actor, email: username + "@example.org",
    set: async (id) => {
      space = id;
      await p.addInitScript(([id, actor]) => sessionStorage.setItem("frame-space-" + actor, id), [id, actor]);
    },
    space: () => space,
  };
}
const snap = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: out + "/" + name + ".png" }); };
const btn = (p, name) => p.getByRole("button", { name, exact: true }).first();
const statusText = (p) => p.locator(".sync-state").innerText().catch(() => "");
async function waitSaved(p, label) {
  await p.waitForTimeout(800);
  await p.waitForFunction(
    () => { const el = document.querySelector(".sync-state"); return !el || el.textContent?.includes("已保存"); },
    null, { timeout: 15000 },
  ).catch(async () => {
    const state = await p.locator(".sync-state").innerText().catch(() => "(无状态条)");
    throw Error(label + " 未出现已保存，当前状态=" + state);
  });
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
  catch (e) { results.push("FAIL " + name + ": " + e.message); console.log("FAIL", name, e.message); process.exitCode = 1; }
}
try {
  const a = await account("owner"), m = await account("editor"), r = await account("viewer");

  // E6 个人空间不受影响（先于团队创建，在负责人的个人空间操作）
  await scenario("E6 个人空间编辑保存不受影响", async () => {
    const ws = await a.call("/frame/workspace");
    const body = {
      workspaceId: ws.workspaceId, revision: ws.revision,
      projects: [...ws.projects.map(({ favorite, ...pr }) => pr),
        { id: "e1-personal", name: "9E1个人", parent: "", participantIds: [a.actor], approverIds: [], leaderId: a.actor, creatorId: a.actor, brief: "", archived: false, coverAssetId: "", time: Date.now() }],
      docs: [...ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
        doc("e1-personal-doc", "个人分镜", "e1-personal", "分镜", [shot("e1-p1", "个人镜")])],
      preferences: ws.preferences ?? {},
    };
    const res = await a.p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": a.actor, "X-CSRF-TOKEN": (await a.call("/auth/csrf")).token, "Content-Type": "application/json" },
      method: "PUT", data: body, timeout: 60000,
    });
    assert.equal(res.status(), 200, "个人空间 PUT 应成功");
    await a.p.goto("/#/board/e1-personal-doc");
    await a.p.locator(".board .frame textarea.title").first().waitFor();
    await a.p.locator(".board .frame textarea.title").first().fill("个人镜已改");
    await waitSaved(a.p, "E6");
    assert.equal((await a.call("/frame/workspace")).docs.find((x) => x.id === "e1-personal-doc").shots[0].title, "个人镜已改");
  });

  // 团队：负责人建组，邀请编辑（参与者）与只读成员
  const team = await a.call("/workspaces", { name: "9E1验收组", description: "", avatar: "" });
  const invM = await a.call("/workspaces/" + team.id + "/invitations", { email: m.email, assignment: { role: "MEMBER", job: "剪辑师" } });
  const invR = await a.call("/workspaces/" + team.id + "/invitations", { email: r.email, assignment: { role: "MEMBER", job: "其他" } });
  await m.call("/invitations/" + invM.id + "/accept", { token: invM.token, email: m.email });
  await r.call("/invitations/" + invR.id + "/accept", { token: invR.token, email: r.email });
  await a.set(team.id); await m.set(team.id); await r.set(team.id);
  // 负责人播种项目 + 分镜（含 0 镜文档），编辑为参与者
  {
    const ws = await a.call("/frame/workspace");
    const base = { participantIds: [a.actor, m.actor], approverIds: [], leaderId: a.actor, creatorId: a.actor, brief: "", archived: false, coverAssetId: "", time: Date.now() };
    const body = {
      workspaceId: ws.workspaceId, revision: ws.revision,
      projects: [...ws.projects.map(({ favorite, ...pr }) => pr), { ...base, id: "e1-proj", name: "9E1权限", parent: "" }],
      docs: [...ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
        doc("e1-board", "团队分镜", "e1-proj", "分镜", [shot("e1-s1", "团队镜")]),
        doc("e1-empty", "空分镜", "e1-proj", "分镜", [])],
      preferences: ws.preferences ?? {},
    };
    const res = await a.p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": a.actor, "X-Workspace": team.id, "X-CSRF-TOKEN": (await a.call("/auth/csrf")).token, "Content-Type": "application/json" },
      method: "PUT", data: body, timeout: 60000,
    });
    assert.equal(res.status(), 200, "团队播种 PUT 应成功");
  }
  // 负责人已在 E6 加载过个人空间页：set 只写 sessionStorage，需在播种后整页刷新才切到团队空间。
  await a.p.reload();
  await a.p.locator(".metrics").waitFor();
  const apiDoc = async (who, id) => (await who.call("/frame/workspace")).docs.find((x) => x.id === id);
  const apiRev = async (who) => (await who.call("/frame/workspace")).revision;

  await scenario("E1 只读打开零镜头不产生写入，编辑者打开也不写", async () => {
    let puts = 0;
    r.p.on("request", (req) => { if (req.method() === "PUT" && req.url().includes("/api/frame/workspace")) puts++; });
    const revBefore = await apiRev(r);
    await r.p.goto("/#/board/e1-empty");
    await r.p.waitForTimeout(2500);
    assert.equal(puts, 0, "只读打开 0 镜不得发起 PUT");
    assert.equal(await apiRev(r), revBefore, "服务端 revision 不得变化");
    assert.equal((await apiDoc(r, "e1-empty")).shots.length, 0, "服务端仍为 0 镜");
    assert.equal(await r.p.locator(".board .frame").count(), 0, "只读不应挂载可编辑分镜板");
    await snap(r.p, "9e1-e1-readonly-empty");
    // 编辑者打开 0 镜：本地补一空白镜，但不写服务端；首次编辑才保存
    let putsM = 0;
    m.p.on("request", (req) => { if (req.method() === "PUT" && req.url().includes("/api/frame/workspace")) putsM++; });
    const revM = await apiRev(m);
    await m.p.goto("/#/board/e1-empty");
    await m.p.locator(".board .frame").first().waitFor();
    assert.equal(await m.p.locator(".board .frame").count(), 1, "编辑者打开 0 镜应本地补空白镜");
    await m.p.waitForTimeout(2000);
    assert.equal(putsM, 0, "仅打开不得因补空镜产生 PUT");
    assert.equal(await apiRev(m), revM, "编辑者仅打开时服务端 revision 不得变化");
    await m.p.locator(".board .frame textarea.title").first().fill("补镜后可编辑");
    await waitSaved(m.p, "E1-edit");
    assert.equal((await apiDoc(m, "e1-empty")).shots.length, 1, "首次编辑后空白镜随改动保存");
  });

  await scenario("E2 双上下文冲突：409 保稿不静默覆盖", async () => {
    // 两页都整页刷新拿新鲜 revision（SPA 跳转不刷新 revision，E1 的保存已推高服务端）；
    // 随后 A 先保存、B 后编辑，B 的 PUT 必然 409。
    await m.p.goto("/#/board/e1-board");
    await m.p.reload();
    try {
      await m.p.locator(".board .frame textarea.title").first().waitFor();
    } catch (e) {
      console.log("E2-diag m url=" + m.p.url() + " body=" + (await m.p.locator("body").innerText()).slice(0, 400));
      await snap(m.p, "9e1-e2-diag-m");
      throw e;
    }
    await a.p.goto("/#/board/e1-board");
    await a.p.reload();
    try {
      await a.p.locator(".board .frame textarea.title").first().waitFor();
    } catch (e) {
      console.log("E2-diag a url=" + a.p.url() + " body=" + (await a.p.locator("body").innerText()).slice(0, 400));
      await snap(a.p, "9e1-e2-diag-a");
      throw e;
    }
    await a.p.locator(".board .frame textarea.title").first().fill("负责人先提交");
    await waitSaved(a.p, "E2-owner");
    assert.equal((await apiDoc(a, "e1-board")).shots[0].title, "负责人先提交");
    await m.p.locator(".board .frame textarea.title").first().fill("编辑者后提交");
    await m.p.locator("[role='alert']", { hasText: "保存冲突" }).waitFor({ timeout: 15000 });
    assert.ok(!(await statusText(m.p)).includes("已保存"), "冲突时绝不能显示已保存");
    assert.equal(await m.p.locator(".board .frame textarea.title").first().inputValue(), "编辑者后提交", "本地修改必须保留");
    await snap(m.p, "9e1-e2-conflict");
    await m.p.getByRole("button", { name: "加载最新版本" }).click();
    await m.p.waitForTimeout(1500);
    await waitSaved(m.p, "E2-reload");
    assert.equal((await apiDoc(m, "e1-board")).shots[0].title, "负责人先提交", "加载最新版本后应为服务端内容");
    assert.equal(await m.p.locator(".board .frame textarea.title").first().inputValue(), "负责人先提交");
  });

  await scenario("E3 画布保存失败不重复建修订，重试只加一次", async () => {
    await m.p.goto("/#/board/e1-board");
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    assert.equal((await apiDoc(m, "e1-board")).shots[0].images.length, 0);
    await btn(m.p, "画面设计").click();
    await m.p.locator(".drawcontrols").waitFor({ timeout: 10000 });
    await m.p.getByTitle("画笔", { exact: true }).click();
    const box = await m.p.locator(".workspace canvas").first().boundingBox();
    assert.ok(box, "应找到画布");
    await m.p.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await m.p.mouse.down();
    for (let i = 1; i <= 5; i++) await m.p.mouse.move(box.x + box.width * (0.3 + i * 0.08), box.y + box.height * 0.3, { steps: 3 });
    await m.p.mouse.up();
    await m.p.waitForTimeout(500);
    // 第一次保存：拦截 PUT → 500
    await m.p.route("**/api/frame/workspace", (route) => route.fulfill({ status: 500, body: JSON.stringify({ message: "模拟保存失败" }) }));
    await m.p.getByRole("button", { name: /保存新修订/ }).click();
    await m.p.locator(".toast", { hasText: "画布未保存" }).waitFor({ timeout: 15000 });
    await m.p.waitForTimeout(800);
    assert.equal((await apiDoc(m, "e1-board")).shots[0].images.length, 0, "保存失败后服务端不得多出修订");
    assert.ok(await m.p.getByRole("button", { name: "保存新修订 •" }).count(), "失败后画布仍为未保存态，可重试");
    await m.p.unroute("**/api/frame/workspace");
    // 重试：只追加一次
    await m.p.getByRole("button", { name: /保存新修订/ }).click();
    await m.p.locator(".toast", { hasText: "已保存新图片修订" }).waitFor({ timeout: 15000 });
    await waitSaved(m.p, "E3-retry");
    assert.equal((await apiDoc(m, "e1-board")).shots[0].images.length, 1, "重试后应恰好 1 个修订");
    await snap(m.p, "9e1-e3-canvas");
    // 未改动再点保存：不得重复建修订
    await m.p.getByRole("button", { name: /保存新修订/ }).click();
    await m.p.locator(".toast", { hasText: "画布没有未保存的修改" }).waitFor({ timeout: 8000 });
    await m.p.waitForTimeout(800);
    assert.equal((await apiDoc(m, "e1-board")).shots[0].images.length, 1, "未改动重复点击不得建新修订");
  });

  await scenario("E4 撤销重做含状态：状态切换可撤销", async () => {
    await m.p.goto("/#/0");
    await m.p.goto("/#/board/e1-board");
    await m.p.locator(".board .frame textarea.title").first().waitFor();
    await m.p.locator(".board .frame textarea.title").first().fill("撤销测试");
    const select = m.p.locator('button[aria-label="分镜状态"]');
    await select.click();
    await m.p.getByRole("option", { name: /制作中/ }).click();
    await waitSaved(m.p, "E4-status");
    assert.equal((await apiDoc(m, "e1-board")).status, "制作中");
    await btn(m.p, "撤销").click();
    await m.p.waitForTimeout(600);
    assert.match(await select.innerText(), /草稿/, "撤销应把状态带回草稿");
    assert.equal(await m.p.locator(".board .frame textarea.title").first().inputValue(), "撤销测试", "撤销状态不应丢标题");
    await btn(m.p, "重做").click();
    await m.p.waitForTimeout(600);
    assert.match(await select.innerText(), /制作中/, "重做应恢复制作中");
    await btn(m.p, "撤销").click();
    await btn(m.p, "撤销").click();
    await waitSaved(m.p, "E4-undo-all");
    assert.equal((await apiDoc(m, "e1-board")).shots[0].title, "负责人先提交", "两次撤销后标题应回退到 E4 开始前（E2 的提交）");
    assert.equal((await apiDoc(m, "e1-board")).status, "草稿", "两次撤销后状态应为草稿");
    await snap(m.p, "9e1-e4-undo");
  });

  await scenario("E5 归档项目直达编辑页只读", async () => {
    const st = await a.rawPutWorkspace((body) => {
      body.projects.find((x) => x.id === "e1-proj").archived = true;
    });
    assert.equal(st, 200, "负责人归档应成功");
    let puts = 0;
    m.p.on("request", (req) => { if (req.method() === "PUT" && req.url().includes("/api/frame/workspace")) puts++; });
    await m.p.goto("/#/0");
    await m.p.reload();
    await m.p.goto("/#/board/e1-board");
    await m.p.waitForTimeout(2500);
    assert.equal(await m.p.locator(".board .frame").count(), 0, "归档项目直达编辑页不应挂载可编辑分镜板");
    assert.equal(puts, 0, "归档只读打开不得发起 PUT");
    await snap(m.p, "9e1-e5-archived-readonly");
    const st2 = await a.rawPutWorkspace((body) => {
      body.projects.find((x) => x.id === "e1-proj").archived = false;
    });
    assert.equal(st2, 200, "负责人恢复归档应成功");
  });

  console.log(results.join("\n"));
  console.log("DONE 9E-1 screenshots=" + out);
} catch (e) {
  console.log("FAIL 9E-1", e.message);
  process.exitCode = 1;
} finally { await b.close(); }
