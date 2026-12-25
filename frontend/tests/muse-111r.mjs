// 11.1-R 数据安全返修验收 T05-T18（真实后端 18959/5270 隔离实例）。
// T01-T04 见 muse-111r-abort.mjs 探针；T19/T20 见后端测试。跳过项明确标注，不计通过。
// 仅隔离实例：FRAME_ISOLATED_TEST=yes 且 http://127.0.0.1:5270，后端 18959 临时 H2。
// 断言 UI + 服务端内容 + 刷新后结果；条件等待，不用固定延时假定保存成功。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270", "禁止连接正式端口");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse111-");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH ? { executablePath: process.env.FRAME_BROWSER_PATH }
  : process.env.FRAME_BROWSER_CHANNEL ? { channel: process.env.FRAME_BROWSER_CHANNEL } : {});
async function account(key, displayName) {
  const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 }, acceptDownloads: true });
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
  const username = "muse111" + key + Date.now();
  const password = "Pw111-" + crypto.randomUUID();
  actor = (await call("/auth/register", { username, email: username + "@example.org", displayName, password })).id;
  return { p, ctx, call, actor, username, password, email: username + "@example.org",
    set: async (id) => { space = id; await p.addInitScript(([id, actor]) => sessionStorage.setItem("frame-space-" + actor, id), [id, actor]); },
    space: () => space, setSpace: (id) => { space = id; } };
}
const snap = async (p, name) => p.screenshot({ path: out + "/" + name + ".png" }).catch(() => {});
const statusText = (p) => p.locator(".sync-state").innerText().catch(() => "");
async function waitStatus(p, re, label, timeout = 15000) {
  await p.waitForFunction((src) => new RegExp(src).test(document.querySelector(".sync-state")?.textContent || ""),
    re.source, { timeout }).catch(async () => { throw Error(label + " 状态未匹配 " + re + "，当前=" + (await statusText(p))); });
}
const waitSaved = (p, label) => waitStatus(p, /已保存/, label);
async function poll(label, fn, timeout = 15000) {
  const start = Date.now();
  for (;;) { try { if (await fn()) return; } catch {}
    if (Date.now() - start > timeout) throw Error(label + " 超时");
    await new Promise((r) => setTimeout(r, 400)); }
}
const doc = (id, name, parent, type, shots = []) => ({ id, name, parent, type, shots, status: "草稿",
  time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 },
  tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc", "sec"], hidden: [],
  selected: shots[0]?.id || "", assignment: { owner: "", reviewer: "", due: "" } });
const shot = (id, title, voice = "") => ({ id, title, voice, dialogue: "", desc: "", size: "", cast: "",
  sound: "", sub: "", sec: 3, comments: [], attachments: [], imageHistory: [], images: [], rev: 0,
  locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "",
  reference: "", camera: "固定", style: "手绘" });
const results = []; let currentPage = null;
async function scenario(name, fn) {
  try { await fn(); results.push("PASS " + name); console.log("PASS", name); }
  catch (e) { results.push("FAIL " + name + ": " + e.message); console.log("FAIL", name, e.message);
    if (currentPage) await snap(currentPage, "111-fail-" + name.split(" ")[0]); process.exitCode = 1; }
}
function seedFn(who) {
  return async (mut) => {
    const ws = await who.call("/frame/workspace");
    const body = { workspaceId: ws.workspaceId, revision: ws.revision,
      projects: ws.projects.map(({ favorite, ...pr }) => pr),
      docs: ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })),
      preferences: ws.preferences ?? {} };
    mut(body);
    const res = await who.p.request.fetch("/api/frame/workspace", {
      headers: { "X-Actor": who.actor, "X-Workspace": who.space(), "X-CSRF-TOKEN": (await who.call("/auth/csrf")).token, "Content-Type": "application/json" },
      method: "PUT", data: body, timeout: 60000 });
    const text = await res.text();
    assert.equal(res.status(), 200, "播种 PUT 应成功 " + res.status() + " " + text.slice(0,200));
    return JSON.parse(text).revision;
  };
}
try {
  const a = await account("owner", "负责人"), m = await account("editor", "编辑");
  const personal = (await a.call("/workspaces")).find((s) => s.type === "PERSONAL");
  await a.set(personal.id);
  const seedA = seedFn(a);
  const proj = (id, name) => ({ id, name, parent: "", participantIds: [a.actor], approverIds: [],
    leaderId: a.actor, creatorId: a.actor, brief: "", archived: false, coverAssetId: "", time: Date.now() });
  await seedA((body) => {
    body.projects.push(proj("pr1", "返修项目"));
    const s = doc("sr1", "返修脚本", "pr1", "脚本"); s.body = "初始正文";
    body.docs.push(s);
    body.docs.push(doc("br1", "返修分镜", "pr1", "分镜",
      [shot("r1", "第一镜"), shot("r2", "第二镜"), shot("r3", "第三镜")]));
  });
  const apiDoc = async (who, id) => (await who.call("/frame/workspace")).docs.find((x) => x.id === id);
  const title = (p, i = 0) => p.locator("textarea.title").filter({ visible: true }).nth(i);
  const bodyBox = (p) => p.locator(".script .paper textarea").last();
  const abortPut = (p) => p.route("**/api/frame/workspace", (route) =>
    route.request().method() === "PUT" ? route.abort("connectionrefused") : route.continue());

  await scenario("T05 快速输入后刷新内容为最新", async () => {
    currentPage = a.p;
    await a.p.goto("/#/script/sr1"); await a.p.reload(); await bodyBox(a.p).waitFor();
    await bodyBox(a.p).click();
    await a.p.keyboard.press("Control+a");
    await a.p.keyboard.type("快速输入一二三四五六七八九十", { delay: 15 });
    await waitSaved(a.p, "T05");
    await poll("T05 服务端最新", async () => (await apiDoc(a, "sr1")).body.includes("快速输入一二三四五六七八九十"));
    await a.p.reload(); await bodyBox(a.p).waitFor();
    assert.ok((await bodyBox(a.p).inputValue()).includes("快速输入一二三四五六七八九十"));
  });

  await scenario("T07+T08 断网编辑本机已存，联网恢复同步", async () => {
    currentPage = a.p;
    await abortPut(a.p);
    await bodyBox(a.p).fill("断网期间的正文");
    await waitStatus(a.p, /未保存/, "T07");
    const st = await statusText(a.p);
    assert.ok(/本机草稿已存/.test(st), "须区分本机已存/未同步，当前=" + st);
    assert.ok(!st.includes("已保存"), "未同步时状态不得含已保存字样，当前=" + st);
    assert.ok(!/服务器已同步/.test(st), "未同步不得报服务器已同步");
    await a.p.unroute("**/api/frame/workspace");
    await a.p.getByRole("button", { name: /重试/ }).first().click().catch(() => a.p.keyboard.press("Control+s"));
    await poll("T08 服务端收到", async () => (await apiDoc(a, "sr1")).body.includes("断网期间的正文"));
    await waitStatus(a.p, /服务器已同步/, "T08 同步标签");
  });

  await scenario("T06 关页重进恢复草稿", async () => {
    const p2 = await a.ctx.newPage(); p2.on("dialog", (d) => d.accept()); currentPage = p2;
    await p2.goto("/#/script/sr1"); await bodyBox(p2).waitFor();
    await abortPut(p2);
    await bodyBox(p2).fill("关页前的正文");
    await waitStatus(p2, /未保存/, "T06");
    await p2.close({ runBeforeUnload: false });
    const p3 = await a.ctx.newPage(); p3.on("dialog", (d) => d.accept()); currentPage = p3;
    await p3.goto("/#/script/sr1"); await bodyBox(p3).waitFor();
    await p3.getByRole("button", { name: /恢复草稿/ }).first().waitFor();
    await p3.getByRole("button", { name: /恢复草稿/ }).first().click();
    assert.ok((await bodyBox(p3).inputValue()).includes("关页前的正文"));
    await poll("T06 服务端收到", async () => (await apiDoc(a, "sr1")).body.includes("关页前的正文"));
    await p3.close();
  });

  await scenario("T12 恢复提示后继续输入不得被旧草稿覆盖", async () => {
    currentPage = a.p;
    await a.p.goto("/#/script/sr1"); await a.p.reload(); await bodyBox(a.p).waitFor();
    await abortPut(a.p);
    await bodyBox(a.p).fill("提示前的离线稿");
    await waitStatus(a.p, /未保存/, "T12 造稿");
    await a.p.unroute("**/api/frame/workspace");
    await a.p.reload(); await bodyBox(a.p).waitFor();
    await a.p.getByRole("button", { name: /恢复草稿/ }).first().waitFor();
    // 提示出现后继续编辑同一文档（先让这次编辑同步成功，基线随之变化）
    await bodyBox(a.p).fill("提示后新编辑");
    await waitSaved(a.p, "T12 新编辑保存");
    await a.p.getByRole("button", { name: /恢复草稿/ }).first().click();
    await a.p.waitForTimeout(600);
    assert.ok((await bodyBox(a.p).inputValue()).includes("提示后新编辑"),
      "旧草稿不得覆盖提示后的新编辑");
    const txt = await a.p.locator("body").innerText();
    assert.ok(/又编辑|已变化|禁止/.test(txt), "须说明禁止恢复原因");
    assert.ok(await a.p.getByRole("button", { name: /下载副本/ }).count() >= 1,
      "恢复失败后旧稿保留可下载");
    assert.equal((await apiDoc(a, "sr1")).body, "提示后新编辑");
    await a.p.getByRole("button", { name: /放弃草稿/ }).first().click();
  });

  await scenario("T13 历史旧稿无基线仅供导出", async () => {
    currentPage = a.p;
    await a.p.evaluate(([actor]) => localStorage.setItem(
      "huijing-script-draft-" + actor + "-sr1",
      JSON.stringify({ body: "无基线旧稿", visual: "", dual: false, at: Date.now() })), [a.actor]);
    await a.p.reload(); await bodyBox(a.p).waitFor();
    await a.p.getByRole("button", { name: /下载副本/ }).first().waitFor();
    assert.equal(await a.p.getByRole("button", { name: /恢复草稿/ }).count(), 0);
    assert.ok(/缺少可信基线/.test(await a.p.locator("body").innerText()));
    await a.p.getByRole("button", { name: /放弃草稿/ }).first().click();
  });

  await scenario("T14 离线新建文档（服务器无对应ID）可找回", async () => {
    currentPage = a.p;
    // 注入离线新建草稿记录（等价于断网新建后关页留下的本机稿，故障注入式播种）
    const ws = await a.call("/frame/workspace");
    await a.p.evaluate(([actor, spaceId, revision]) => {
      const record = { key: [actor, spaceId, "offline-new-1", "tab-seed"].join("|"), format: 1,
        accountId: actor, workspaceId: spaceId, docId: "offline-new-1", docName: "离线新建脚本",
        tabId: "tab-seed", baseRevision: revision, editedAt: Date.now(), seq: 999,
        basePayloadJson: null, isNew: true,
        payload: { id: "offline-new-1", name: "离线新建脚本", parent: "pr1", type: "脚本",
          status: "草稿", body: "离线新建的正文", visual: "", dual: false, selected: "", shots: [] } };
      localStorage.setItem("huijing-draft111-" + record.key, JSON.stringify(record));
    }, [a.actor, personal.id, ws.revision]);
    await a.p.reload(); await bodyBox(a.p).waitFor();
    await a.p.getByRole("button", { name: /恢复草稿/ }).first().waitFor();
    assert.ok(/离线新建/.test(await a.p.locator("body").innerText()));
    await a.p.getByRole("button", { name: /恢复草稿/ }).first().click();
    await poll("T14 服务端出现新文档", async () =>
      (await apiDoc(a, "offline-new-1"))?.body === "离线新建的正文");
  });

  await scenario("T09+T10 双标签409冲突不覆盖且草稿保留", async () => {
    const pA = a.p; currentPage = pA;
    await pA.goto("/#/script/sr1"); await pA.reload(); await bodyBox(pA).waitFor();
    const pB = await a.ctx.newPage(); pB.on("dialog", (d) => d.accept());
    await pB.goto("/#/script/sr1"); await bodyBox(pB).waitFor();
    await bodyBox(pA).fill("标签A的正文");
    await waitSaved(pA, "T10 A保存");
    await bodyBox(pB).fill("标签B的正文");
    await pB.getByRole("button", { name: /查看差异/ }).waitFor({ timeout: 15000 });
    assert.equal((await apiDoc(a, "sr1")).body, "标签A的正文", "冲突不得覆盖服务器");
    assert.ok(/冲突/.test(await pB.locator("body").innerText()));
    await pB.close();
    // 清理 B 的冲突草稿，避免污染后续场景
    await pA.reload(); await bodyBox(pA).waitFor();
    const discard = pA.getByRole("button", { name: /放弃草稿/ });
    if (await discard.count()) await discard.first().click();
  });

  // 团队：双成员 / 被移除 / 归档
  const team = await a.call("/workspaces", { name: "返修团队", description: "", avatar: "" });
  const inv = await a.call("/workspaces/" + team.id + "/invitations", { email: m.email, assignment: { role: "MEMBER", job: "剪辑师" } });
  await m.call("/invitations/" + inv.id + "/accept", { token: inv.token, email: m.email });
  a.setSpace(team.id); const seedTeamA = seedFn(a);
  await seedTeamA((body) => {
    body.projects.push({ ...proj("tpr1", "团队返修"), participantIds: [a.actor, m.actor] });
    const s = doc("tsr1", "团队脚本", "tpr1", "脚本"); s.body = "团队初始";
    body.docs.push(s);
  });
  await m.set(team.id);

  await scenario("T11 双成员同文档冲突不静默覆盖", async () => {
    currentPage = m.p;
    await m.p.goto("/#/script/tsr1"); await m.p.reload(); await bodyBox(m.p).waitFor();
    const held = [];
    await m.p.route("**/api/frame/workspace", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      await new Promise((r) => held.push(r)); return route.continue();
    });
    await bodyBox(m.p).fill("成员的修改");
    await poll("T11 PUT在途", async () => held.length >= 1);
    await seedTeamA((body) => { body.docs.find((x) => x.id === "tsr1").body = "负责人的修改"; });
    held.shift()();
    await m.p.getByRole("button", { name: /查看差异/ }).waitFor({ timeout: 15000 });
    await m.p.unroute("**/api/frame/workspace");
    assert.equal((await apiDoc(a, "tsr1")).body, "负责人的修改");
  });

  await scenario("T17 归档后提交被拒且草稿保留", async () => {
    currentPage = m.p;
    await m.p.goto("/#/script/tsr1"); await m.p.reload(); await bodyBox(m.p).waitFor();
    const discard = m.p.getByRole("button", { name: /放弃草稿/ });
    if (await discard.count()) await discard.first().click();
    await abortPut(m.p);
    await bodyBox(m.p).fill("归档前成员稿");
    await waitStatus(m.p, /未保存/, "T17 造稿");
    await seedTeamA((body) => { body.projects.find((x) => x.id === "tpr1").archived = true; });
    await m.p.unroute("**/api/frame/workspace");
    await m.p.getByRole("button", { name: /重试/ }).first().click().catch(() => {});
    await waitStatus(m.p, /未保存/, "T17 归档提交应失败");
    assert.equal((await apiDoc(a, "tsr1")).body, "负责人的修改", "归档后不得写入");
    await m.p.reload(); await m.p.waitForTimeout(1000);
    const txt = await m.p.locator("body").innerText();
    assert.ok(/归档|只读/.test(txt), "归档后恢复提示须说明只读");
    assert.equal(await m.p.getByRole("button", { name: /恢复草稿/ }).count(), 0,
      "归档后不得直接恢复编辑");
    await seedTeamA((body) => { body.projects.find((x) => x.id === "tpr1").archived = false; });
  });

  await scenario("T16 被移除成员提交被拒", async () => {
    currentPage = m.p;
    await m.p.goto("/#/script/tsr1"); await m.p.reload(); await bodyBox(m.p).waitFor();
    await abortPut(m.p);
    await bodyBox(m.p).fill("被移除前成员稿");
    await waitStatus(m.p, /未保存/, "T16 造稿");
    await a.call("/workspaces/" + team.id + "/members/" + m.actor, undefined, "DELETE");
    await m.p.unroute("**/api/frame/workspace");
    await m.p.getByRole("button", { name: /重试/ }).first().click().catch(() => {});
    // 提交被 403 拒绝显示未保存，或空间轮询发现已被移除而踢回个人空间，二者皆为拒绝写入。
    await poll("T16 移除后不得写入", async () =>
      (await apiDoc(a, "tsr1")).body === "负责人的修改" &&
      (/未保存/.test(await statusText(m.p)) ||
        !(await m.p.locator("body").innerText()).includes("被移除前成员稿")), 20000);
    assert.equal((await apiDoc(a, "tsr1")).body, "负责人的修改", "被移除后不得写入");
  });

  await scenario("T18 删镜头后历史版本恢复", async () => {
    a.setSpace(personal.id);
    const ws = await a.call("/frame/workspace");
    await a.call("/frame/documents/br1/versions",
      { workspaceId: ws.workspaceId, revision: ws.revision, note: "删镜前" });
    const seed = seedFn(a);
    await seed((body) => {
      const d = body.docs.find((x) => x.id === "br1");
      d.shots = d.shots.filter((s) => s.id !== "r2");
    });
    assert.equal((await apiDoc(a, "br1")).shots.length, 2);
    const ws2 = await a.call("/frame/workspace");
    const versions = await a.call("/frame/documents/br1/versions");
    const list = versions.versions || versions.history || versions;
    const target = (Array.isArray(list) ? list : []).find((v) => (v.note || "").includes("删镜前"))
      || (Array.isArray(list) ? list[list.length - 1] : null);
    assert.ok(target, "应能找到删镜前版本 " + JSON.stringify(versions).slice(0, 200));
    await a.call("/frame/documents/br1/versions",
      { workspaceId: ws2.workspaceId, revision: ws2.revision, note: "恢复", restore: target.data?.version ?? target.version });
    const restored = await apiDoc(a, "br1");
    assert.equal(restored.shots.length, 3, "恢复历史后镜头应回来");
    assert.ok(restored.shots.some((s) => s.id === "r2"));
  });

  await scenario("T15 切账号不露出旧账号草稿", async () => {
    currentPage = a.p;
    await a.p.goto("/#/script/sr1"); await a.p.reload(); await bodyBox(a.p).waitFor();
    await abortPut(a.p);
    await bodyBox(a.p).fill("账号A私密草稿");
    await waitStatus(a.p, /未保存/, "T15 造稿");
    await a.p.unroute("**/api/frame/workspace");
    // 同浏览器切到账号 m 登录
    await a.p.evaluate(async ([username, password]) => {
      const csrf = await (await fetch("/api/auth/csrf")).json();
      await fetch("/api/auth/logout", { method: "POST", headers: { "X-CSRF-TOKEN": csrf.token } });
      const csrf2 = await (await fetch("/api/auth/csrf")).json();
      await fetch("/api/auth/login", { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": csrf2.token },
        body: JSON.stringify({ username, password }) });
    }, [m.username, m.password]);
    await a.p.goto("/#/0"); await a.p.reload(); await a.p.waitForTimeout(1200);
    assert.ok(!(await a.p.locator("body").innerText()).includes("账号A私密草稿"),
      "切账号后不得露出旧账号草稿");
  });

  console.log(results.join("\n"));
  console.log("SKIP T19 负责人离开（后端 DataSafety111RTest 覆盖）");
  console.log("SKIP T20 重启完整性（后端 PersistenceIntegrationTest 覆盖）");
  console.log("SKIP T01-T04 本机事务/配额/双失败（frontend/tests/muse-111r-abort.mjs 探针覆盖）");
} finally { await b.close(); }
