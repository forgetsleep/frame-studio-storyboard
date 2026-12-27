// 9D-1 验收：分镜编辑器可靠性 —— 增删复制排序、连续撤销重做、自动保存、
// 脚本保护、断网/冲突/版本失败不假保存、0 镜防护、时间轴内保存状态。
// 仅隔离实例 18959/5270。FRAME_ISOLATED_TEST=yes node tests/muse-9d.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = process.env.FRAME_TEST_URL || "http://127.0.0.1:5270";
assert.ok(url === "http://127.0.0.1:5270");
const out = process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/muse9d-");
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
p.setDefaultTimeout(15000);
const pageErrors = [];
p.on("pageerror", (e) => { pageErrors.push(e.message); console.log("pageerror", e.message); });
p.on("dialog", (d) => d.accept());
let actor = "";
async function call(path, data, method = data ? "POST" : "GET") {
  const headers = {};
  if (actor) headers["X-Actor"] = actor;
  if (method !== "GET") headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
  const r = await p.request.fetch("/api" + path, { headers, method, data, timeout: 60000 });
  if (!r.ok()) throw Error(path + " " + r.status() + " " + (await r.text()).slice(0, 200));
  return r.json();
}
async function putWorkspace(mut) {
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
    headers: { "X-Actor": actor, "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" },
    method: "PUT", data: body, timeout: 60000,
  });
  if (!r.ok()) throw Error("PUT workspace " + r.status() + " " + (await r.text()).slice(0, 200));
  return r.json();
}
const btn = (name) => p.getByRole("button", { name, exact: true }).first();
const snap = async (n) => { await p.waitForTimeout(400); await p.screenshot({ path: out + "/" + n + ".png" }); };
const statusText = () => p.locator(".sync-state").innerText().catch(() => "");
async function waitSaved(label) {
  // 先等防抖窗口过去，避免“状态条尚未出现”被误判为已保存
  await p.waitForTimeout(800);
  await p.waitForFunction(
    () => {
      const el = document.querySelector(".sync-state");
      return !el || el.textContent?.includes("已保存");
    },
    null, { timeout: 15000 },
  ).catch(async () => { throw Error(label + " 未出现已保存，当前状态=" + (await statusText())); });
}
async function waitNotSaved(label) {
  await p.waitForFunction(
    () => /未保存|失败|冲突/.test(document.querySelector(".sync-state")?.textContent || ""),
    null, { timeout: 15000 },
  ).catch(async () => { throw Error(label + " 应显示未保存，当前状态=" + (await statusText())); });
}
let boardDocId = "";
async function apiBoard() {
  const ws = await call("/frame/workspace");
  const d = ws.docs.find((x) => x.id === boardDocId);
  assert.ok(d, "API 应找到分镜文档");
  return d;
}
const uiCount = () => p.locator(".board .frame").count();
const results = [];
async function scenario(name, fn) {
  pageErrors.length = 0;
  try {
    await fn();
    assert.equal(pageErrors.length, 0, "不应有页面错误: " + pageErrors.join(" | "));
    results.push("PASS " + name);
    console.log("PASS " + name);
  } catch (e) {
    results.push("FAIL " + name + " :: " + e.message);
    console.log("FAIL " + name + " :: " + e.message);
    await snap("9d-err-" + name.replace(/[^\w]+/g, "-")).catch(() => {});
  }
}

try {
  const username = "muse9d" + Date.now();
  actor = (await call("/auth/register", {
    username, email: username + "@example.org", displayName: "9D", password: crypto.randomUUID(),
  })).id;

  // 建 12 镜项目
  const lines = Array.from({ length: 12 }, (_, i) => `第${i + 1}镜：海边清晨的画面${i + 1}`);
  const script = lines.join("\n");
  await p.goto("/#/0");
  await p.locator(".hero, .metrics").first().waitFor();
  await btn("新建项目").click();
  await p.getByPlaceholder("项目名称").fill("9D-1 十二镜");
  await btn("导入脚本").click();
  await p.getByPlaceholder(/粘贴已有脚本/).fill(script);
  await btn("创建项目").click();
  await p.waitForURL("**/project/**");
  await p.waitForTimeout(1200);
  await p.locator(".docs article").first().click();
  await p.waitForURL("**/script/**");
  await p.locator(".paper textarea").last().waitFor();
  await btn("转为分镜").click();
  await p.locator(".script-preview").waitFor();
  assert.match(await p.locator(".script-preview").innerText(), /12 镜/);
  await btn("确认生成新分镜").click();
  await p.waitForURL("**/board/**");
  await p.waitForTimeout(1500);
  boardDocId = p.url().match(/board\/([\w-]+)/)?.[1] || "";
  assert.ok(boardDocId, "应进入分镜页并拿到文档 id");
  assert.equal(await uiCount(), 12, "应有 12 镜");
  assert.equal((await apiBoard()).shots.length, 12);
  await waitSaved("建板后");

  const cardMenu = async (i, action) => {
    const card = p.locator(".board .frame").nth(i);
    await card.locator(".pic").hover();
    await card.locator(".hover button").first().click();
    await p.locator(".popup button", { hasText: action }).first().click();
  };

  await scenario("A1 插入/复制/字段编辑后刷新一致", async () => {
    await btn("添加镜头").click();
    assert.equal(await uiCount(), 13);
    await cardMenu(1, "复制");
    assert.equal(await uiCount(), 14);
    await p.locator(".board .frame textarea.title").first().fill("开场镜头");
    await waitSaved("A1");
    await p.reload();
    await p.waitForTimeout(1500);
    assert.equal(await uiCount(), 14, "刷新后应为 14 镜");
    const d = await apiBoard();
    assert.equal(d.shots.length, 14);
    assert.equal(d.shots[0].title, "开场镜头");
    assert.equal(d.shots[2].title, d.shots[1].title, "复制镜应保留原标题");
    assert.notEqual(d.shots[2].id, d.shots[1].id, "复制镜应换新 id");
  });

  await scenario("A2 单删与批量删除", async () => {
    await cardMenu(13, "删除");
    assert.equal(await uiCount(), 13);
    await btn("选择").click();
    await p.locator(".board .frame .selectFrame").nth(0).click();
    await p.locator(".board .frame .selectFrame").nth(1).click();
    await p.getByRole("button", { name: /^删除 2$/ }).click();
    assert.equal(await uiCount(), 11);
    await waitSaved("A2");
    assert.equal((await apiBoard()).shots.length, 11);
  });

  await scenario("A3 撤销按钮/重做按钮与刷新", async () => {
    // 注意：撤销/重做栈是会话内内存，刷新后清空；重做必须在刷新前完成。
    await p.getByTitle("撤销").click();
    assert.equal(await uiCount(), 13, "撤销批量删除应恢复 13 镜");
    await p.getByTitle("重做").click();
    assert.equal(await uiCount(), 11, "重做应再次删除到 11 镜");
    await waitSaved("A3-redo");
    await p.reload();
    await p.waitForTimeout(1500);
    assert.equal(await uiCount(), 11);
    assert.equal((await apiBoard()).shots.length, 11);
    assert.equal(await p.getByTitle("重做").isDisabled(), true, "刷新后重做栈应为空");
  });

  await scenario("A4 删到最后一镜自动补空镜", async () => {
    await btn("选择").click();
    await btn("全选").click();
    await p.getByRole("button", { name: /^删除 11$/ }).click();
    assert.equal(await uiCount(), 1, "删空后应自动补一空白镜");
    assert.equal(await p.locator(".board .frame textarea.title").first().inputValue(), "");
    await waitSaved("A4");
    assert.equal((await apiBoard()).shots.length, 1);
    await btn("添加镜头").click();
    await btn("添加镜头").click();
    assert.equal(await uiCount(), 3);
    await waitSaved("A4-add");
  });

  await scenario("A5 上移排序与撤销重做", async () => {
    // A4 删完后仍处于选择模式，须先退出（选择模式下卡片菜单按设计隐藏）
    await btn("取消选择").click();
    const titles = p.locator(".board .frame textarea.title");
    await titles.nth(0).fill("甲");
    await titles.nth(1).fill("乙");
    await titles.nth(2).fill("丙");
    await waitSaved("A5-edit");
    await cardMenu(2, "上移");
    await waitSaved("A5-move");
    let d = await apiBoard();
    assert.deepEqual(d.shots.map((s) => s.title), ["甲", "丙", "乙"], "丙上移后顺序应为甲丙乙");
    await p.getByTitle("撤销").click();
    await waitSaved("A5-undo");
    d = await apiBoard();
    assert.deepEqual(d.shots.map((s) => s.title), ["甲", "乙", "丙"]);
    await p.getByTitle("重做").click();
    await waitSaved("A5-redo");
    d = await apiBoard();
    assert.deepEqual(d.shots.map((s) => s.title), ["甲", "丙", "乙"]);
    await p.reload();
    await p.waitForTimeout(1500);
    assert.deepEqual((await apiBoard()).shots.map((s) => s.title), ["甲", "丙", "乙"]);
    await snap("9d-a5-order");
  });

  await scenario("A6 锁定进撤销栈且不被重做冲掉", async () => {
    // 先做一次可撤销编辑，再撤销一次，让重做栈非空
    await p.locator(".board .frame textarea.title").first().fill("甲改");
    await waitSaved("A6-edit");
    await p.getByTitle("撤销").click();
    await waitSaved("A6-undo");
    assert.equal((await apiBoard()).shots[0].title, "甲", "撤销后标题应回退");
    // 锁定切换应进撤销栈并清空重做栈，否则随后重做会冲掉锁定
    await p.locator(".board .frame").nth(1).click();
    await p.locator(".board .frame").nth(1).locator('button[title="锁定画面"]').click();
    await waitSaved("A6-lock");
    assert.equal((await apiBoard()).shots[1].locked, true);
    assert.equal(await p.getByTitle("重做").isDisabled(), true, "锁定后重做栈应被清空");
    // 既有设计：锁定是粘性保护，撤销不解锁（恢复时保留当前锁定态）；
    // 此处只断言锁定不被撤销/重做冲掉，不要求撤销能解锁。
    await p.getByTitle("撤销").click();
    await waitSaved("A6-undo-lock");
    assert.equal((await apiBoard()).shots[1].locked, true, "撤销不应冲掉锁定");
    await p.getByTitle("重做").click();
    await waitSaved("A6-redo-lock");
    assert.equal((await apiBoard()).shots[1].locked, true, "重做不应冲掉锁定");
    // 手动解锁，恢复后续场景所需状态
    await p.locator(".board .frame").nth(1).locator('button[title="解锁画面"]').click();
    await waitSaved("A6-cleanup");
    assert.equal((await apiBoard()).shots[1].locked, false);
  });

  await scenario("A7 空快照撤销不崩溃（0 镜防护）", async () => {
    await putWorkspace((body) => {
      const d = body.docs.find((x) => x.id === boardDocId);
      d.shots = [];
    });
    await p.reload();
    await p.waitForTimeout(1500);
    assert.equal(await uiCount(), 1, "0 镜载入应自动补空白镜且不崩");
    await p.locator(".board .frame textarea.title").first().fill("补镜后可编辑");
    await waitSaved("A7");
    assert.equal((await apiBoard()).shots.length, 1);
  });

  await scenario("A8 输入框内 ⌘S 有反馈且保存", async () => {
    const title = p.locator(".board .frame textarea.title").first();
    await title.click();
    await title.fill("⌘S测试标题");
    await p.keyboard.press("Control+s");
    await p.locator(".toast", { hasText: "已保存" }).waitFor({ timeout: 8000 });
    await waitSaved("A8");
    assert.equal((await apiBoard()).shots[0].title, "⌘S测试标题");
  });

  await scenario("A9 断网不假保存，恢复后重试落库", async () => {
    await ctx.setOffline(true);
    await p.locator(".board .frame textarea.title").first().fill("断网编辑");
    await waitNotSaved("A9-offline");
    assert.ok(!(await statusText()).includes("已保存"), "断网时绝不能显示已保存");
    await ctx.setOffline(false);
    // 11.1-A：联网后自动重试，可能已保存；重试按钮在则点，不在则直接断言落库。
    await btn("重试").click({ timeout: 3000 }).catch(() => {});
    await waitSaved("A9-retry");
    assert.equal((await apiBoard()).shots[0].title, "断网编辑");
  });

  await scenario("A10 版本冲突横幅且不显示已保存", async () => {
    // 另一方先提交，推高服务端 revision，制造 409
    await putWorkspace(() => {});
    await p.locator(".board .frame textarea.title").first().fill("冲突前编辑");
    await p.locator("[role='alert']", { hasText: "保存冲突" }).waitFor({ timeout: 15000 });
    assert.ok(!(await statusText()).includes("已保存"), "冲突时绝不能显示已保存");
    await snap("9d-a10-conflict");
    await p.getByRole("button", { name: "加载最新版本" }).click();
    await p.waitForTimeout(1500);
    await waitSaved("A10-reload");
    assert.notEqual((await apiBoard()).shots[0].title, "冲突前编辑", "加载最新版本后本地冲突编辑应被丢弃");
  });

  await scenario("A11 版本操作失败后普通编辑仍可保存", async () => {
    await p.route("**/api/frame/documents/*/versions", (route) => route.fulfill({ status: 500, body: JSON.stringify({ message: "模拟版本失败" }) }));
    await p.getByTitle("版本").click();
    await p.locator(".history-box").waitFor();
    await btn("保存并创建新版").click();
    await p.locator(".history-box [role='alert']").waitFor({ timeout: 8000 });
    await p.unroute("**/api/frame/documents/*/versions");
    await p.keyboard.press("Escape");
    await p.locator(".history-box").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    await p.locator(".board .frame textarea.title").first().fill("版本失败后编辑");
    await waitSaved("A11-recover");
    assert.equal((await apiBoard()).shots[0].title, "版本失败后编辑");
  });

  await scenario("A12 假按钮「脚本与运镜」可打开脚本面板", async () => {
    await btn("绘镜助手").click();
    await p.getByRole("button", { name: "脚本与运镜", exact: true }).first().click();
    await p.locator("text=分镜脚本编辑中").waitFor({ timeout: 8000 });
    await p.getByRole("button", { name: "取消", exact: true }).click();
    await snap("9d-a12-script-panel");
  });

  await scenario("A13 切换项目数据隔离", async () => {
    const before = await apiBoard();
    await p.goto("/#/0");
    await p.locator(".hero, .metrics").first().waitFor();
    await btn("新建项目").click();
    await p.getByPlaceholder("项目名称").fill("9D-1 第二项目");
    await btn("导入脚本").click();
    await p.getByPlaceholder(/粘贴已有脚本/).fill("第一行\n第二行\n第三行");
    await btn("创建项目").click();
    await p.waitForURL("**/project/**");
    await p.waitForTimeout(1200);
    await p.locator(".docs article").first().click();
    await p.waitForURL("**/script/**");
    await btn("转为分镜").click();
    await p.locator(".script-preview").waitFor();
    await btn("确认生成新分镜").click();
    await p.waitForURL("**/board/**");
    await p.waitForTimeout(1500);
    assert.equal(await uiCount(), 3, "第二项目应为 3 镜");
    const ws = await call("/frame/workspace");
    const first = ws.docs.find((x) => x.id === boardDocId);
    assert.deepEqual(first.shots.map((s) => s.title), before.shots.map((s) => s.title), "切换项目不应改动第一项目");
    await p.goto("/#/board/" + boardDocId);
    await p.waitForTimeout(1500);
    assert.equal(await uiCount(), before.shots.length, "切回第一项目镜数应一致");
    await snap("9d-a13-isolation");
  });

  await scenario("A14 时间轴内可见保存状态", async () => {
    await btn("动态预览").click();
    await p.locator(".timeline").waitFor();
    const t = await p.locator(".timeline .saveState").innerText();
    assert.match(t, /已保存|等待保存|正在保存/, "时间轴内应显示保存状态，实测=" + t);
    await snap("9d-a14-timeline-savestate");
  });

  console.log("== 9D-1 汇总 ==");
  for (const r of results) console.log(r);
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`9D-1 ${results.length - failed}/${results.length} 通过，截图=${out}`);
  if (failed) process.exitCode = 1;
} catch (e) {
  console.log("FAIL 9D-1 搭建", e.message);
  await snap("9d-setup-err").catch(() => {});
  process.exitCode = 1;
} finally { await b.close(); }
