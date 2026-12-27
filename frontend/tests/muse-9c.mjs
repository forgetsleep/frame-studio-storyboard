// 9C 验收：旅行/产品/科普三类项目从创建→脚本编辑→拆镜预览确认→分镜保存刷新→改脚本更新分镜。
// 仅隔离实例 18959/5270。FRAME_ISOLATED_TEST=yes node tests/muse-9c.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse9c-");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH
    ? { executablePath: process.env.FRAME_BROWSER_PATH }
    : process.env.FRAME_BROWSER_CHANNEL
      ? { channel: process.env.FRAME_BROWSER_CHANNEL }
      : {},
);
const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 } });
const p = await ctx.newPage();
p.setDefaultTimeout(12000);
p.on("pageerror", (e) => console.log("pageerror", e.message));
let actor = "";
async function call(path, data, method = data ? "POST" : "GET") {
  const headers = {};
  if (actor) headers["X-Actor"] = actor;
  if (method !== "GET") headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
  const r = await p.request.fetch("/api" + path, { headers, method, data, timeout: 60000 });
  if (!r.ok()) throw Error(path + " " + r.status() + " " + (await r.text()).slice(0, 200));
  return r.json();
}
const btn = (name) => p.getByRole("button", { name, exact: true }).first();
const snap = async (n) => { await p.waitForTimeout(400); await p.screenshot({ path: out + "/" + n + ".png" }); };
const cases = [
  ["旅行记录短片", "清晨的海边车站\n列车沿着海岸线出发\n夕阳下抵达小镇"],
  ["产品宣传短片", "清晨第一杯手冲咖啡\n水流缓缓注入滤杯\n香气升起开始新一天"],
  ["知识科普短片", "为什么天空是蓝色的\n阳光穿过大气层散射\n短波蓝光散射最强"],
];
try {
  const username = "muse9c" + Date.now();
  actor = (await call("/auth/register", {
    username, email: username + "@example.org", displayName: "9C", password: crypto.randomUUID(),
  })).id;
  for (const [name, script] of cases) {
    await p.goto("/#/0");
    await p.locator(".hero, .metrics").first().waitFor();
    await btn("新建项目").click();
    await p.getByPlaceholder("项目名称").fill(name);
    await btn("导入脚本").click();
    await p.getByPlaceholder(/粘贴已有脚本/).fill(script);
    await btn("创建项目").click();
    await p.waitForURL("**/project/**");
    await p.waitForTimeout(1200);
    await p.locator(".docs article").first().click();
    await p.waitForURL("**/script/**");
    const body = p.locator(".paper textarea").last();
    await body.waitFor();
    assert.match(await body.inputValue(), new RegExp(script.split("\n")[0]));
    // 编辑脚本（追加一行）→ 自动保存
    await body.fill(script + "\n结尾回到开场画面");
    await p.waitForTimeout(1800);
    await snap(name + "-script");
    // 拆镜预览 → 确认
    await btn("转为分镜").click();
    await p.locator(".script-preview").waitFor();
    assert.match(await p.locator(".script-preview").innerText(), /4 镜/);
    await snap(name + "-preview");
    await btn("确认生成新分镜").click();
    await p.waitForURL("**/board/**");
    await p.waitForTimeout(1500);
    assert.match(await p.locator("body").innerText(), /4\./);
    await p.reload();
    await p.waitForTimeout(1500);
    assert.match(await p.locator("body").innerText(), /4\./, name + " 刷新后分镜应保留");
    await snap(name + "-board");
    // 改脚本 → 受影响提示 → 更新分镜保留画面
    const ws = await call("/frame/workspace");
    const scriptDoc = ws.docs.find((d) => d.type === "脚本" && d.body.includes(script.split("\n")[0]));
    const boardDoc = ws.docs.find((d) => d.type === "分镜" && d.sourceScriptId === scriptDoc.id);
    assert.ok(boardDoc, name + " 分镜应记录来源脚本");
    assert.equal(boardDoc.shots.length, 4);
    await p.goto("/#/script/" + scriptDoc.id);
    const body2 = p.locator(".paper textarea").last();
    await body2.waitFor();
    await body2.fill(script);
    await btn("转为分镜").click();
    assert.equal(await p.locator(".script-preview button").filter({hasText:"更新「"}).count(), 0);
    await btn("取消").click();
    await p.getByTitle("撤销编辑").click();
    assert.equal(await body2.inputValue(), script + "\n结尾回到开场画面");
    await body2.fill(script + "\n新的结尾镜头");
    await p.waitForTimeout(1800);
    assert.match(await p.locator("body").innerText(), /可能受影响/, name + " 应提示受影响分镜");
    await btn("转为分镜").click();
    await p.locator(".script-preview").waitFor();
    await p.getByRole("button", { name: /更新「.*」（保留画面）/ }).first().click();
    await p.waitForURL("**/board/**");
    await p.waitForTimeout(1800);
    const ws2 = await call("/frame/workspace");
    const board2 = ws2.docs.find((d) => d.id === boardDoc.id);
    assert.deepEqual(board2.shots.map(s=>s.id),boardDoc.shots.map(s=>s.id));
    assert.match(JSON.stringify(board2.shots), /新的结尾镜头/);
    const versions = await call("/frame/documents/" + boardDoc.id + "/versions");
    assert.ok(versions.length >= 1, name + " 更新前应保留历史版本");
    console.log("PASS 9C", name);
  }
  // AI 降级：个人首页助手应明确提示模型不可用或显示模型状态，不假成功
  await p.goto("/#/0");
  await p.waitForTimeout(1200);
  const home = await p.locator("body").innerText();
  assert.match(home, /模型未配置|服务不可用|本机|外部服务|AI 模型当前不可用/);
  await snap("9c-home-ai-state");
  console.log("PASS 9C muse-9c screenshots=" + out);
} catch (e) {
  console.log("FAIL 9C", e.message, (await p.locator("body").innerText().catch(() => "")).slice(-400));
  await snap("9c-err").catch(() => {});
  process.exitCode = 1;
} finally { await b.close(); }
