// 10.5 全系统体验与性能实测：四类用户、四宽度、刷新/前进后退/断网/只读、性能指标。仅隔离 18959/5270。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = "http://127.0.0.1:5270";
const out = (process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/night-")) + "/105";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(process.env.FRAME_BROWSER_PATH ? {executablePath:process.env.FRAME_BROWSER_PATH} : {channel:"chrome"});
const results = [], perf = {};
let passed = 0;
const check = (name, cond, detail = "") => { assert.ok(cond, name + (detail ? "：" + detail : "")); passed++; results.push({ name, pass: true, detail }); console.log("PASS", name, detail || ""); };
const measure = async (name, fn) => { const t = Date.now(); const v = await fn(); perf[name] = Date.now() - t; console.log("PERF", name, perf[name] + "ms"); return v; };
async function account(key, displayName) {
  const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  p.setDefaultTimeout(25000);
  p.on("dialog", (d) => d.accept());
  const errors = [], failed = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  p.on("response", (r) => { if (r.status() >= 400) failed.push(r.status() + " " + r.url()); });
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
  const username = "m105" + key + Date.now();
  actor = (await call("/auth/register", { username, email: username + "@example.org", displayName, password: crypto.randomUUID() })).id;
  return { p, ctx, call, errors, failed, get actor() { return actor; }, email: username + "@example.org",
    set: async (id) => { space = id; await p.addInitScript(([id2, a2]) => sessionStorage.setItem("frame-space-" + a2, id2), [id, actor]); } };
}
const shot = (id, i, sec = 2) => ({ id, title: "镜头" + (i + 1), voice: "旁白" + (i + 1), dialogue: "", desc: "画面" + (i + 1), size: "中景", cast: "", sound: "", sub: "", sec, comments: [], attachments: [], imageHistory: [], images: [], rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "", reference: "", camera: "固定", style: "手绘" });
const doc = (id, name, parent, type, shots = [], status = "制作中") => ({ id, name, parent, type, shots, status, time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc", "size", "camera", "sec"], hidden: [], selected: shots[0]?.id || "", assignment: { owner: "", reviewer: "", due: "" } });
const proj = (id, name, actor, coverPreset = 0, archived = false) => ({ id, name, parent: "", platform: "抖音", seconds: 60, deadline: "", leaderId: actor, creatorId: actor, participantIds: [actor], approverIds: [], brief: "", time: Date.now(), archived, coverPreset });
async function put(who, body, space = "") {
  const res = await who.p.request.fetch("/api/frame/workspace", { headers: { "X-Actor": who.actor, ...(space ? { "X-Workspace": space } : {}), "X-CSRF-TOKEN": (await who.call("/auth/csrf")).token, "Content-Type": "application/json" }, method: "PUT", data: body, timeout: 60000 });
  if (!res.ok()) throw Error("PUT " + res.status() + " " + (await res.text()).slice(0, 300));
}
const snap = async (p, n) => { await p.waitForTimeout(400); await p.screenshot({ path: out + "/" + n + ".png" }); };
try {
  // 用户 1：第一次使用的个人创作者（空空间 -> 首页下一步）
  const first = await account("first", "新手");
  await measure("home_load_ms", async () => { await first.p.goto("/#/0"); await first.p.locator(".hero").waitFor(); });
  check("U1 新手首页知道下一步", /今天，想拍点什么/.test(await first.p.locator("main").innerText()) && await first.p.locator('.hero button[aria-label="目标平台"]').count() === 1);
  check("U1 首页单一 AI 入口", await first.p.locator("button").evaluateAll((els) => els.filter((e) => e.offsetParent !== null && /绘镜助手/.test(e.textContent || "")).length) <= 1);
  await snap(first.p, "105-first-home-1366");

  // 用户 2：已有脚本的内容创作者 + 性能数据
  const creator = await account("creator", "创作者");
  const ws = await creator.call("/frame/workspace");
  const body = { workspaceId: ws.workspaceId, revision: ws.revision, projects: [], docs: [], preferences: ws.preferences ?? {} };
  const shots30 = Array.from({ length: 30 }, (_, i) => shot("s105-30-" + i, i));
  const shots100 = Array.from({ length: 100 }, (_, i) => shot("s105-100-" + i, i, 1));
  const shots6 = Array.from({ length: 6 }, (_, i) => shot("s105-6-" + i, i, 1));
  const script = doc("d105-script", "海边旅行 · 脚本", "p105", "脚本");
  script.dual = true; script.body = shots6.map((s) => s.voice).join("\n"); script.visual = shots6.map((s) => s.desc).join("\n");
  body.projects = [proj("p105", "海边旅行", creator.actor, 0), proj("p105-arch", "已归档项目", creator.actor, 6, true)];
  body.docs = [script, doc("d105-30", "30 镜分镜", "p105", "分镜", shots30), doc("d105-100", "100 镜分镜", "p105", "分镜", shots100), doc("d105-6", "导出分镜", "p105", "分镜", shots6), doc("d105-arch", "归档分镜", "p105-arch", "分镜", [shot("s105-arch", 0)])];
  await put(creator, body);
  await measure("project_open_ms", async () => { await creator.p.goto("/#/project/p105"); await creator.p.locator(".hub").waitFor(); await creator.p.waitForTimeout(300); });
  check("U2 项目详情可打开且有继续创作", /继续创作|查看/.test(await creator.p.locator("main").innerText()));
  await measure("board30_render_ms", async () => { await creator.p.goto("/#/board/d105-30"); await creator.p.locator("article.frame").nth(29).waitFor(); });
  check("U2 30 镜网格完整渲染", await creator.p.locator("article.frame").count() === 30);
  await measure("board100_render_ms", async () => { await creator.p.goto("/#/board/d105-100"); await creator.p.locator("article.frame").nth(99).waitFor(); });
  check("U2 100 镜网格完整渲染", await creator.p.locator("article.frame").count() === 100);
  await measure("page_switch_ms", async () => { await creator.p.goto("/#/script/d105-script"); await creator.p.locator(".script").waitFor(); });
  check("U2 脚本页保存状态可见", /已保存|等待保存|正在保存/.test(await creator.p.locator(".script-save").innerText()));
  // 刷新与前进后退
  await creator.p.reload(); await creator.p.locator(".script").waitFor();
  await creator.p.goBack(); await creator.p.waitForTimeout(600);
  const backOk = /100 镜|当前镜头/.test(await creator.p.locator("body").innerText());
  await creator.p.goForward(); await creator.p.locator(".script").waitFor();
  check("U2 刷新与前进后退不丢页面", backOk);
  // 断网恢复：离线编辑 -> 失败可见 -> 联网重试保存
  const titleInput = creator.p.locator(".script header input.title");
  await creator.ctx.setOffline(true);
  await titleInput.fill("海边旅行 · 脚本（断网改）");
  await titleInput.press("Tab");
  await creator.p.waitForTimeout(2500);
  const offlineText = await creator.p.locator("body").innerText();
  check("U2 断网时未保存状态可见", /未保存|失败|重试/.test(offlineText), offlineText.slice(0, 200));
  await creator.ctx.setOffline(false);
  const retry = creator.p.locator("button", { hasText: "重试" }).first();
  if (await retry.count()) await retry.click().catch(() => {});
  await creator.p.waitForFunction(() => document.querySelector(".script-save")?.textContent?.includes("已保存"), null, { timeout: 20000 }).catch(() => {});
  const wsAfter = await creator.call("/frame/workspace");
  check("U2 联网重试后断网修改落库", wsAfter.docs.find((d) => d.id === "d105-script")?.name.includes("断网改"));
  // 只读归档
  await creator.p.goto("/#/board/d105-arch");
  await creator.p.waitForTimeout(900);
  const archText = await creator.p.locator("body").innerText();
  check("U2 归档文档只读", /只读|已归档/.test(archText), archText.slice(0, 200));
  await snap(creator.p, "105-archived-readonly-1366");
  // 视频导出耗时（6 镜 x 1 秒，浏览器本地合成）
  await creator.p.goto("/#/board/d105-6");
  await creator.p.locator(".shotContextBar").waitFor();
  await creator.p.locator(".shotContextBar").getByRole("button", { name: /动态预览/ }).click();
  await creator.p.locator(".focus.animatic").waitFor();
  await creator.p.getByRole("button", { name: "导出视频" }).click();
  await creator.p.locator("dialog[aria-label='导出视频']").waitFor();
  const downloadPromise = creator.p.waitForEvent("download", { timeout: 90000 });
  await measure("video_export_6s_ms", async () => {
    await creator.p.locator("dialog[aria-label='导出视频']").getByRole("button", { name: /导出并下载/ }).click();
    const dl = await downloadPromise;
    perf.video_export_file = dl.suggestedFilename();
    const dlPath = await dl.path();
    perf.video_export_bytes = dlPath ? fs.statSync(dlPath).size : 0;
  });
  check("U2 视频导出真实下载", (perf.video_export_bytes || 0) > 10000, (perf.video_export_file || "") + " " + (perf.video_export_bytes || 0) + " bytes");

  // 用户 3/4：团队负责人 + 编辑/审阅成员
  const lead = await account("lead", "负责人");
  const editor = await account("editor", "小满");
  const team = await lead.call("/workspaces", { name: "10.5 团队", description: "", avatar: "" });
  const inv = await lead.call("/workspaces/" + team.id + "/invitations", { email: editor.email, assignment: { role: "MEMBER", job: "编剧" } });
  await editor.call("/invitations/" + inv.id + "/accept", { token: inv.token, email: editor.email });
  await lead.set(team.id); await editor.set(team.id);
  const tws = await lead.call("/frame/workspace");
  const tbody = { workspaceId: tws.workspaceId, revision: tws.revision, projects: [], docs: [], preferences: tws.preferences ?? {} };
  const tBoard = doc("d105-team", "团队分镜", "p105-team", "分镜", Array.from({ length: 6 }, (_, i) => shot("s105-t" + i, i, 5)), "审阅中");
  tBoard.assignment = { owner: editor.actor, reviewer: lead.actor, due: "2026-12-26" };
  tbody.projects = [{ ...proj("p105-team", "团队海边旅行", lead.actor, 0), participantIds: [lead.actor, editor.actor] }];
  tbody.docs = [tBoard];
  await put(lead, tbody, team.id);
  const tws2 = await lead.call("/frame/workspace");
  await put(lead, { workspaceId: tws2.workspaceId, revision: tws2.revision, projects: tws2.projects.map((pr) => pr.id === "p105-team" ? { ...pr, approverIds: [lead.actor] } : pr), docs: tws2.docs, preferences: tws2.preferences ?? {} }, team.id);
  const revPath = "/frame/reviews/" + team.id + "/d105-team";
  await editor.call(revPath, { action: "post", shotId: "s105-t1", offset: 1.5, text: "这一镜请留出海湾", team: true });
  await lead.p.goto("/#/0"); await lead.p.reload();
  await lead.p.locator(".metrics").waitFor({ timeout: 20000 });
  check("U3 团队负责人首页看到指标与待办", /团队工作台/.test(await lead.p.locator("main").innerText()));
  await snap(lead.p, "105-team-home-1366");
  await lead.p.goto("/#/board/d105-team?review=1");
  await lead.p.locator(".review-space").waitFor({ timeout: 20000 });
  await lead.p.waitForTimeout(800);
  check("U3 负责人审片看到未解决意见", /这一镜请留出海湾/.test(await lead.p.locator("body").innerText()));
  await editor.p.goto("/#/0"); await editor.p.reload();
  await editor.p.locator(".metrics").waitFor({ timeout: 20000 });
  check("U4 团队成员首页可达", /团队工作台/.test(await editor.p.locator("main").innerText()));

  // 四宽度：首页/分镜/审片无横向溢出 + 截图
  for (const w of [390, 740, 1366, 1920]) {
    await creator.p.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    await creator.p.goto("/#/board/d105-30");
    await creator.p.locator(".boardContext").waitFor();
    await creator.p.waitForTimeout(500);
    const overflow = await creator.p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    check(`W${w} 分镜页无页面级横向溢出`, overflow.sw <= overflow.iw + 1, JSON.stringify(overflow));
    await snap(creator.p, `105-board-${w}`);
    await lead.p.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    await lead.p.goto("/#/board/d105-team?review=1");
    await lead.p.locator(".review-space").waitFor({ timeout: 20000 });
    await lead.p.waitForTimeout(500);
    const rOverflow = await lead.p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    check(`W${w} 审片页无页面级横向溢出`, rOverflow.sw <= rOverflow.iw + 1, JSON.stringify(rOverflow));
    await snap(lead.p, `105-review-${w}`);
  }
  const allErrors = [...first.errors, ...creator.errors, ...lead.errors, ...editor.errors].filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e)); // 断网恢复用例的预期资源错误
  const allFailed = [...first.failed, ...creator.failed, ...lead.failed, ...editor.failed];
  check("X1 全流程控制台与 4xx 无错误", allErrors.length === 0 && allFailed.length === 0, JSON.stringify({ allErrors, allFailed }));
  fs.writeFileSync(out + "/results.json", JSON.stringify({ passed, perf, results }, null, 2));
  console.log(`MUSE-105 ${passed}/${passed} PASS`);
  console.log("PERF_JSON", JSON.stringify(perf));
} finally {
  await b.close();
}
