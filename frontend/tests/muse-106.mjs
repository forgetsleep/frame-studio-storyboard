// 10.6 验收：五套演示数据计数 + 真实导入一包。仅隔离 18959/5270。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const root = "..";
const manifest = JSON.parse(fs.readFileSync(root + "/demo-data/manifest.json", "utf8"));
const expected = [["一个人的海边旅行", 12], ["一杯咖啡的诞生", 15], ["为什么天空是蓝色的", 10], ["城市里的最后一班地铁", 24], ["我的大学生活", 30]];
let passed = 0;
const check = (name, cond, detail = "") => { assert.ok(cond, name + (detail ? "：" + detail : "")); passed++; console.log("PASS", name); };
check("F1 五套演示齐全且镜数正确", manifest.length === 5 && expected.every(([name, n], i) => manifest[i].name === name && manifest[i].shots === n), JSON.stringify(manifest.map((m) => [m.name, m.shots])));
for (const m of manifest) {
  const pack = JSON.parse(fs.readFileSync(root + "/demo-data/" + m.slug + ".json", "utf8"));
  const board = pack.docs.find((d) => d.type === "分镜");
  const script = pack.docs.find((d) => d.type === "脚本");
  check("F2 " + m.name + " 脚本/分镜/字段完整", pack.format === 1 && board.shots.length === m.shots && script.body.split("\n").length === m.shots && board.shots.every((s) => s.title && s.voice && s.desc && s.size && s.camera && s.sec > 0));
}
const b = await chromium.launch(process.env.FRAME_BROWSER_PATH ? {executablePath:process.env.FRAME_BROWSER_PATH} : {channel:"chrome"});
const ctx = await b.newContext({ baseURL: "http://127.0.0.1:5270", viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
p.setDefaultTimeout(25000);
p.on("dialog", (d) => d.accept());
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let actor = "";
async function call(path, data, method = data ? "POST" : "GET") {
  const headers = {};
  if (actor) headers["X-Actor"] = actor;
  if (method !== "GET") headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
  const r = await p.request.fetch("/api" + path, { headers, method, data, timeout: 60000 });
  if (!r.ok()) throw Error(path + " " + r.status() + " " + (await r.text()).slice(0, 200));
  return r.json();
}
try {
  const u = "m106" + Date.now();
  actor = (await call("/auth/register", { username: u, email: u + "@example.org", displayName: "10.6验收", password: crypto.randomUUID() })).id;
  const ws = await call("/frame/workspace");
  const body = { workspaceId: ws.workspaceId, revision: ws.revision, projects: [{ id: "p106", name: "导入入口", parent: "", platform: "抖音", seconds: 30, deadline: "", leaderId: actor, creatorId: actor, participantIds: [actor], approverIds: [], brief: "", time: Date.now(), archived: false, coverPreset: 0 }],
    docs: [{ id: "d106", name: "入口分镜", parent: "p106", type: "分镜", shots: [{ id: "s106", title: "入口", voice: "", dialogue: "", desc: "", size: "中景", cast: "", sound: "", sub: "", sec: 3, comments: [], attachments: [], imageHistory: [], images: [], rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "", reference: "", camera: "固定", style: "手绘" }], status: "制作中", time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc"], hidden: [], selected: "s106", assignment: { owner: "", reviewer: "", due: "" } }],
    preferences: ws.preferences ?? {} };
  const res = await p.request.fetch("/api/frame/workspace", { headers: { "X-Actor": actor, "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" }, method: "PUT", data: body, timeout: 60000 });
  if (!res.ok()) throw Error("seed PUT " + res.status());
  await p.goto("/#/board/d106");
  await p.locator(".boardContext").waitFor();
  await p.getByTitle("导出与恢复").click();
  await p.locator("dialog.transfer").waitFor();
  await p.locator("dialog.transfer input[type=file]").setInputFiles(root + "/demo-data/seaside-trip.frame.zip");
  await p.waitForFunction(() => location.hash.startsWith("#/project/"), null, { timeout: 20000 });
  await p.waitForTimeout(1000);
  const ws2 = await call("/frame/workspace");
  const imported = ws2.projects.find((x) => x.name.includes("一个人的海边旅行"));
  const board = ws2.docs.find((d) => d.parent === imported?.id && d.type === "分镜");
  const script = ws2.docs.find((d) => d.parent === imported?.id && d.type === "脚本");
  check("F3 演示包真实导入为独立项目", !!imported && board?.shots.length === 12 && script?.body.split("\n").length === 12, JSON.stringify({ imported: imported?.name, shots: board?.shots.length }));
  check("F4 导入无控制台错误", errors.length === 0, JSON.stringify(errors));
  console.log(`MUSE-106 ${passed}/${passed} PASS`);
} finally {
  await b.close();
}
