// 10.4 验收：全局设计系统（自定义下拉、发送状态、无封面占位、最近项目密度）。仅隔离 18959/5270。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = "http://127.0.0.1:5270";
const out = (process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/night-")) + "/104";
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
const shot = (id, i) => ({ id, title: "镜头" + (i + 1), voice: "旁白", dialogue: "", desc: "画面", size: "中景", cast: "", sound: "", sub: "", sec: 5, comments: [], attachments: [], imageHistory: [], images: [], rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "", reference: "", camera: "固定", style: "手绘" });
const doc = (id, name, parent, type, shots = []) => ({ id, name, parent, type, shots, status: "制作中", time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc"], hidden: [], selected: shots[0]?.id || "", assignment: { owner: "", reviewer: "", due: "" } });
const proj = (id, name, coverPreset, platform, seconds, time) => ({ id, name, parent: "", platform, seconds, deadline: "", leaderId: actor, creatorId: actor, participantIds: [actor], approverIds: [], brief: "", time, archived: false, coverPreset });
const snap = async (n) => { await p.waitForTimeout(450); await p.screenshot({ path: out + "/" + n + ".png" }); };
let passed = 0;
const check = (name, cond, detail = "") => { assert.ok(cond, name + (detail ? "：" + detail : "")); passed++; console.log("PASS", name); };
try {
  const u = "m104" + Date.now();
  actor = (await call("/auth/register", { username: u, email: u + "@example.org", displayName: "10.4验收", password: crypto.randomUUID() })).id;
  const ws = await call("/frame/workspace");
  const now = Date.now();
  const body = { workspaceId: ws.workspaceId, revision: ws.revision, projects: [], docs: [], preferences: ws.preferences ?? {} };
  body.projects = [
    proj("p104-1", "无封面的海边旅行", null, "抖音", 30, now),
    proj("p104-2", "一杯咖啡的诞生", 6, "小红书", 60, now - 1000),
    proj("p104-3", "城市最后一班地铁", 13, "哔哩哔哩", 90, now - 2000),
    proj("p104-4", "我的大学生活", 5, "视频号", 90, now - 3000),
  ];
  body.docs = [
    doc("d104-board", "无封面的海边旅行 · 分镜", "p104-1", "分镜", [shot("s104-1", 0), shot("s104-2", 1)]),
    doc("d104-script", "一杯咖啡的诞生 · 脚本", "p104-2", "脚本"),
  ];
  body.docs[1].dual = true; body.docs[1].body = "清晨的咖啡馆"; body.docs[1].visual = "阳光落在吧台";
  const res = await p.request.fetch("/api/frame/workspace", { headers: { "X-Actor": actor, "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" }, method: "PUT", data: body, timeout: 60000 });
  if (!res.ok()) throw Error("seed PUT " + res.status() + " " + (await res.text()).slice(0, 300));

  await p.goto("/#/0");
  await p.locator(".hero").waitFor();
  await p.waitForTimeout(900);
  check("E1 首页平台/时长为自定义下拉而非原生 select", await p.locator('.hero select[aria-label="目标平台"]').count() === 0 && await p.locator('.hero button[aria-label="目标平台"]').count() === 1 && await p.locator('.hero button[aria-label="目标时长"]').count() === 1);
  await p.locator('.hero button[aria-label="目标平台"]').click();
  await p.locator('[role="listbox"][aria-label="目标平台"]').waitFor();
  const platformMenu = await p.locator('[role="listbox"][aria-label="目标平台"]').innerText();
  check("E2 平台下拉带画幅说明与选中态", /抖音/.test(platformMenu) && /竖屏 9:16/.test(platformMenu) && await p.locator('[role="listbox"][aria-label="目标平台"] [aria-selected="true"]').count() === 1, platformMenu);
  await snap("104-after-home-dropdown-1366");
  await p.getByRole("option", { name: /小红书/ }).click();
  check("E3 选择平台后按钮更新", /小红书/.test(await p.locator('.hero button[aria-label="目标平台"]').innerText()));
  await p.locator('.hero button[aria-label="目标时长"]').click();
  await p.getByRole("option", { name: /60 秒/ }).click();
  check("E4 选择时长后按钮更新", /60 秒/.test(await p.locator('.hero button[aria-label="目标时长"]').innerText()));
  const send = p.locator(".hero .send-idea");
  const sendStyle = await send.evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, opacity: s.opacity, disabled: e.disabled }; });
  check("E5 发送空态为实心灰且不洗白", sendStyle.disabled && sendStyle.opacity === "1" && sendStyle.bg === "rgb(227, 227, 220)", JSON.stringify(sendStyle));
  await p.locator('.hero textarea[aria-label="创意对话"]').fill("拍一支海边旅行短片");
  await p.waitForTimeout(300);
  const readyStyle = await send.evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, disabled: e.disabled }; });
  check("E6 有内容后发送变为强调色", !readyStyle.disabled && readyStyle.bg === "rgb(49, 91, 219)", JSON.stringify(readyStyle));
  await p.locator('.hero textarea[aria-label="创意对话"]').fill("");
  const cards = p.locator(".hub .cards article");
  check("E7 最近项目露出 4 个", await cards.count() === 4, String(await cards.count()));
  const fallback = await p.locator(".coverFallback").first().innerText().catch(() => "");
  check("E8 无封面使用渐变加标题排版", /无封面的海边旅行/.test(fallback) && /抖音/.test(fallback), fallback);
  const tops=await cards.evaluateAll(els=>els.map(e=>e.getBoundingClientRect().top));
  assert.equal(new Set(tops).size,1);
  const trigger=p.getByRole("button",{name:"目标平台",exact:true});
  await trigger.focus();
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Escape");
  assert.ok(await trigger.evaluate(el=>el===document.activeElement));
  await trigger.click();
  await p.keyboard.press("Tab");
  assert.equal(await trigger.getAttribute("aria-expanded"),"false");
  await snap("104-after-home-1366");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(500);
  await snap("104-after-home-390");
  await p.setViewportSize({ width: 1366, height: 900 });

  await p.goto("/#/board/d104-board");
  await p.locator(".boardContext").waitFor();
  await p.waitForTimeout(600);
  check("E9 分镜状态为自定义下拉", await p.locator('select[aria-label="分镜状态"]').count() === 0 && await p.locator('button[aria-label="分镜状态"]').count() === 1);
  await p.locator('button[aria-label="分镜状态"]').click();
  await p.getByRole("option", { name: /已完成/ }).click();
  await p.waitForFunction(() => document.querySelector(".boardSave")?.textContent?.includes("已保存"), null, { timeout: 15000 });
  const ws2 = await call("/frame/workspace");
  check("E10 自定义状态下拉真实落库", ws2.docs.find((d) => d.id === "d104-board").status === "已完成");
  await snap("104-after-board-1366");

  await p.goto("/#/script/d104-script");
  await p.waitForTimeout(800);
  check("E11 脚本状态为自定义下拉", await p.locator('button[aria-label="脚本状态"]').count() === 1);
  const token = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ds-accent").trim());
  check("E12 设计 token 已生效", token === "#315bdb", token);
  check("E13 控制台与请求无错误", errors.length === 0 && failed.length === 0, JSON.stringify({ errors, failed }));
  console.log(`MUSE-104 ${passed}/${passed} PASS`);
} finally {
  await b.close();
}
