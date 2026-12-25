// 10.3 验收：分镜编辑与动态分镜。仅隔离 18959/5270。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = "http://127.0.0.1:5270";
const out = (process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/night-")) + "/103";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(process.env.FRAME_BROWSER_PATH ? {executablePath:process.env.FRAME_BROWSER_PATH} : {channel:"chrome"});
const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
p.setDefaultTimeout(20000);
p.on("dialog", (d) => d.accept());
const errors = [], failed = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
p.on("response", (r) => { if (r.status() >= 400) failed.push(r.status() + " " + r.url()); });
let actor = "";
async function call(path, data, method = data ? "POST" : "GET") {
  const headers = {};
  if (actor) headers["X-Actor"] = actor;
  if (method !== "GET") headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
  const r = await p.request.fetch("/api" + path, { headers, method, data, timeout: 60000 });
  if (!r.ok()) throw Error(path + " " + r.status() + " " + (await r.text()).slice(0, 200));
  return r.json();
}
const shot = (id, i) => ({ id, title: "第" + (i + 1) + "镜", voice: "旁白" + (i + 1), dialogue: "", desc: "画面" + (i + 1), size: i % 3 ? "中景" : "全景", cast: "", sound: "", sub: "", sec: 2, comments: [], attachments: [], imageHistory: [], images: [], rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "", reference: "", camera: i % 2 ? "跟拍" : "固定", style: "手绘" });
const snap = async (n) => { await p.waitForTimeout(450); await p.screenshot({ path: out + "/" + n + ".png" }); };
const setViewport = async (w, h = 900) => { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); };
let passed = 0;
const check = (name, cond, detail = "") => { assert.ok(cond, name + (detail ? "：" + detail : "")); passed++; console.log("PASS", name); };
try {
  const u = "m103" + Date.now();
  actor = (await call("/auth/register", { username: u, email: u + "@example.org", displayName: "10.3验收", password: crypto.randomUUID() })).id;
  const ws = await call("/frame/workspace");
  const shots = Array.from({ length: 30 }, (_, i) => shot("s103a-" + (i + 1), i));
  const body = { workspaceId: ws.workspaceId, revision: ws.revision, projects: ws.projects.map(({ favorite, ...pr }) => pr), docs: ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((s) => ({ ...s, comments: [] })) })), preferences: ws.preferences ?? {} };
  body.projects.unshift({ id: "p103a", name: "海边旅行 · 30 镜", parent: "", platform: "抖音", seconds: 60, deadline: "", leaderId: actor, creatorId: actor, participantIds: [actor], approverIds: [], brief: "", time: Date.now(), archived: false, coverPreset: 0 });
  body.docs.unshift({ id: "d103a", name: "海边旅行 · 分镜", parent: "p103a", type: "分镜", shots, status: "制作中", time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc", "size", "camera", "sec"], hidden: [], selected: "s103a-1", assignment: { owner: "", reviewer: "", due: "" } });
  const res = await p.request.fetch("/api/frame/workspace", { headers: { "X-Actor": actor, "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" }, method: "PUT", data: body, timeout: 60000 });
  if (!res.ok()) throw Error("seed PUT " + res.status() + " " + (await res.text()).slice(0, 300));

  await p.goto("/#/board/d103a");
  await p.locator(".boardContext").waitFor();
  await p.waitForTimeout(800);
  const context = await p.locator(".boardContext").innerText();
  check("D1 网格顶栏显示当前镜头与保存状态", /当前镜头 1 \/ 30/.test(context) && /已保存|等待保存|正在保存/.test(context), context);
  const aiCount = await p.locator("button").evaluateAll((els) => els.filter((e) => e.offsetParent !== null && /绘镜助手/.test(e.textContent || "")).length);
  check("D2 分镜页只有一个绘镜助手入口", aiCount === 1, String(aiCount));
  check("D3 网格镜头编号完整露出", await p.locator(".shotNumber").count() === 30 && (await p.locator(".shotNumber").nth(29).innerText()) === "30");
  await snap("103-after-grid-1366");

  await p.locator(".shotContextBar").getByTitle("下一镜").click();
  await p.waitForFunction(() => document.querySelector(".boardContext")?.textContent?.includes("当前镜头 2 / 30"));
  check("D4 当前镜头上下文随选择更新", (await p.locator(".shotContextBar").innerText()).includes("第 2 镜"));
  const voice = p.locator("article.frame").nth(1).locator('textarea[aria-label="旁白"]');
  await voice.fill("旁白2已修改");
  await p.waitForFunction(() => document.querySelector(".boardSave")?.textContent?.includes("已保存"), null, { timeout: 15000 });
  check("D5 编辑后顶栏回到已保存", true);
  await p.getByTitle("撤销", { exact: true }).first().click();
  await p.waitForTimeout(500);
  check("D6 撤销恢复镜头文字", (await voice.inputValue()) === "旁白2", await voice.inputValue());
  await p.getByTitle("重做", { exact: true }).first().click();
  await p.waitForTimeout(500);
  check("D7 重做恢复修改", (await voice.inputValue()) === "旁白2已修改", await voice.inputValue());

  await p.getByRole("button", { name: "镜头表" }).click();
  await p.waitForTimeout(500);
  const heads = await p.locator(".sheet .heads").innerText();
  check("D8 镜头表表头可读", /镜号/.test(heads) && /画面/.test(heads) && /标题|旁白/.test(heads), heads.replace(/\n/g, " | "));
  await snap("103-after-table-1366");
  await setViewport(390, 844);
  await snap("103-after-table-390");
  await setViewport(1366);
  await p.getByRole("button", { name: "分镜网格" }).click();

  await p.locator(".shotContextBar").getByRole("button", { name: /素材与图层/ }).click();
  await p.locator(".imagePanelIntro").waitFor();
  const panelText = await p.locator(".panel.side").innerText();
  check("D9 素材与图层语义分开说明", /图层.*已经放进画布/.test(panelText) && /关联素材（仅引用，不改画面）/.test(panelText) && /从素材库替换当前画面/.test(panelText), panelText.slice(0, 300));
  await snap("103-after-panel-image-1366");
  await p.getByRole("button", { name: /打开画布编辑图层/ }).click();
  await p.locator(".focus .frameHead").waitFor();
  await p.waitForTimeout(700);
  check("D10 单镜头编辑器显示正在编辑哪一镜", /正在编辑第 2 \/ 30 镜/.test(await p.locator(".focusContext").innerText()));
  await p.locator(".focus .shotModes").getByRole("button", { name: "图层与素材" }).click();
  await p.waitForTimeout(500);
  const layerText = await p.locator(".elementShelf").innerText();
  check("D11 画布图层与添加素材分开", /画布图层/.test(layerText) && /选择素材添加为图层/.test(layerText), layerText.slice(0, 300));
  await snap("103-after-editor-layers-1366");
  await p.getByTitle("退出聚焦").click();
  await p.waitForTimeout(500);

  await p.locator(".shotContextBar").getByRole("button", { name: /动态预览/ }).click();
  await p.locator(".focus.animatic .timeline").waitFor();
  await p.waitForTimeout(700);
  check("D12 动态分镜显示当前镜头详情与导出入口", /第 2 镜/.test(await p.locator(".shotDetail").innerText()) && await p.getByRole("button", { name: "导出视频" }).count() === 1);
  await snap("103-after-animatic-1366");
  await setViewport(390, 844);
  await p.waitForTimeout(500);
  const timeline = await p.evaluate(() => {
    const ruler = document.querySelector(".timeline .ruler");
    const segs = [...document.querySelectorAll(".timeline .track > button")];
    return { sw: ruler?.scrollWidth || 0, cw: ruler?.clientWidth || 0, widths: segs.map((e) => e.getBoundingClientRect().width), labels: segs.map((e) => e.querySelector(".tl-num")?.textContent) };
  });
  check("D13 390 宽 30 镜时间轴可横向滚动且编号不裁切", timeline.sw > timeline.cw && Math.min(...timeline.widths) >= 27.5 && timeline.labels[9] === "10" && timeline.labels[29] === "30", JSON.stringify(timeline));
  await snap("103-after-animatic-390");
  await setViewport(1366);
  await p.getByRole("button", { name: "导出视频" }).click();
  await p.locator("dialog[aria-label='导出视频']").waitFor();
  check("D14 视频导出弹窗说明镜数与格式", /30 镜/.test(await p.locator("dialog[aria-label='导出视频']").innerText()));
  await snap("103-after-export-1366");
  await p.locator("dialog[aria-label='导出视频']").getByRole("button", { name: "取消" }).click();
  check("D15 控制台与请求无错误", errors.length === 0 && failed.length === 0, JSON.stringify({ errors, failed }));
  console.log(`MUSE-103 ${passed}/${passed} PASS`);
} finally {
  await b.close();
}
