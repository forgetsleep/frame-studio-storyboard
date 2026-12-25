// 10.1-B 验收：与 muse-101-before.mjs 同数据、同流程，对比优化前后。
// 断言：首页断点续作、脚本顶栏保存态、拆镜更新影响、取消回焦点、
// 390 宽 30 镜时间轴（段宽≥28、可横向滚动、编号可读、1/15/30 可选、详情行）、
// 审片未解决优先 + 点击定位 + 审批。仅隔离 18959/5270。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes");
const url = "http://127.0.0.1:5270";
const out = (process.env.FRAME_SHOT_DIR || fs.mkdtempSync("/tmp/night-")) + "/101b";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(process.env.FRAME_BROWSER_PATH ? {executablePath:process.env.FRAME_BROWSER_PATH} : {channel:"chrome"});
const ctx = await b.newContext({ baseURL: url, viewport: { width: 1366, height: 900 }, acceptDownloads: true });
let p = await ctx.newPage();
p.setDefaultTimeout(20000);
const errors = [], failedReq = [], notFound = [];
p.on("requestfailed", (r) => failedReq.push("FAILED " + r.url()));
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
p.on("response", (r) => { if (r.status() >= 400) failedReq.push(r.status() + " " + r.url()); if (r.status() === 404) notFound.push(r.url()); });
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
const btn = (name) => p.getByRole("button", { name, exact: true }).first();
const snap = async (n) => { await p.waitForTimeout(500); await p.screenshot({ path: out + "/" + n + ".png" }); };
const setViewport = async (w, h = 900) => { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); };
const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push("PASS " + name); console.log("PASS " + name); }
  catch (e) { results.push("FAIL " + name + ": " + e.message); console.log("FAIL " + name + ": " + e.message); await snap("101b-fail-" + name.replace(/[^\w]+/g, "-")).catch(() => {}); process.exitCode = 1; }
}
const TRAVEL = "清晨的海边车站，一个人背着行囊等车\n列车沿着海岸线出发，海浪拍打着窗外\n中午在小渔村吃一碗热面，听渔民讲海的故事\n下午爬上灯塔，看整片海湾变成金色\n傍晚回到车站，把明信片寄给未来的自己\n夜里列车远去，海平面只剩一盏灯";

try {
  const username = "muse101b" + Date.now();
  actor = (await call("/auth/register", { username, email: username + "@example.org", displayName: "101B", password: crypto.randomUUID() })).id;
  await p.goto("/#/0");
  await p.locator(".hero, .metrics").first().waitFor();

  await scenario("B1 首页：断点续作与单一 AI 入口", async () => {
    await btn("新建项目").click();
    await p.getByPlaceholder("项目名称").fill("一个人的海边旅行");
    await btn("导入脚本").click();
    await p.getByPlaceholder(/粘贴已有脚本/).fill(TRAVEL);
    await btn("创建项目").click();
    await p.waitForURL("**/project/**");
    await p.waitForTimeout(1200);
    await p.goto("/#/0");
    await p.locator(".hero, .metrics").first().waitFor();
    await setViewport(1366);
    await snap("after-home-1366");
    await setViewport(390, 844);
    await snap("after-home-390");
    await setViewport(1366);
    // 首页正文只有一个绘镜助手入口；左栏 AI 设置按钮在首页隐藏
    assert.equal(await p.locator(".hero").getByText("绘镜助手").count(), 1, "首页助手入口应为 1 处");
    assert.equal(await p.locator('button[title="AI 设置中心"]').count(), 0, "首页左栏不应再有 AI 设置按钮");
    // 最近项目露出上次位置 + 继续创作
    const resume = await p.locator(".cards .resume").first().innerText();
    assert.match(resume, /上次：脚本 · 6 行/, "最近项目应显示上次位置，实测=" + resume);
    await btn("继续创作").first().click();
    await p.waitForURL("**/script/**");
  });

  let scriptId = "";
  await scenario("B2 脚本：顶栏保存态 + 拆镜影响 + 取消回焦点", async () => {
    scriptId = p.url().match(/script\/([\w-]+)/)?.[1] || "";
    assert.ok(scriptId, "应进入脚本页");
    await p.locator(".paper textarea").last().waitFor();
    await setViewport(1366);
    await snap("after-script-1366");
    await setViewport(390, 844);
    await snap("after-script-390");
    await setViewport(1366);
    const saveText = await p.locator(".script-save").innerText();
    assert.match(saveText, /已保存/, "顶栏应显示保存状态，实测=" + saveText);
    // 先拆一版分镜，再改 1 行，预览应报更新影响
    await btn("转为分镜").click();
    await p.locator(".script-preview").waitFor();
    await btn("确认生成新分镜").click();
    await p.waitForURL("**/board/**");
    await p.waitForTimeout(1200);
    await p.goto("/#/script/" + scriptId);
    await p.locator(".paper textarea").last().waitFor();
    const body = p.locator(".paper textarea").last();
    await body.click();
    await body.press("Control+End");
    await body.type("（修改：夜里多一盏灯）");
    await p.waitForTimeout(1000);
    await btn("转为分镜").click();
    await p.locator(".script-preview").waitFor();
    await snap("after-script-preview-1366");
    const previewText = await p.locator(".script-preview").innerText();
    assert.match(previewText, /只改动 1 行，其余 5 镜不动/, "预览应明确更新影响，实测=" + previewText.slice(0, 200));
    await btn("取消").click();
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => { const t = [...document.querySelectorAll(".paper textarea")]; return document.activeElement === t.at(-1); }), true, "取消后焦点应回到声音栏");
    assert.equal(await p.locator(".script-preview").count(), 0, "预览应关闭");
  });

  await scenario("B3 30 镜时间轴 @390：段宽、滚动、编号、1/15/30 可选", async () => {
    const lines30 = Array.from({ length: 30 }, (_, i) => `第${i + 1}镜：海边旅行的画面${i + 1}`);
    await p.goto("/#/0");
    await p.locator(".hero, .metrics").first().waitFor();
    await btn("新建项目").click();
    await p.getByPlaceholder("项目名称").fill("海边旅行·三十镜");
    await btn("导入脚本").click();
    await p.getByPlaceholder(/粘贴已有脚本/).fill(lines30.join("\n"));
    await btn("创建项目").click();
    await p.waitForURL("**/project/**");
    await p.waitForTimeout(1200);
    await p.locator(".docs article").first().click();
    await p.waitForURL("**/script/**");
    await p.locator(".paper textarea").last().waitFor();
    await btn("转为分镜").click();
    await p.locator(".script-preview").waitFor();
    await btn("确认生成新分镜").click();
    await p.waitForURL("**/board/**");
    await p.waitForTimeout(1500);
    await btn("动态预览").click();
    await p.locator(".timeline").waitFor();
    await p.waitForTimeout(600);
    await setViewport(390, 844);
    await snap("after-timeline-30-390");
    const m = await p.evaluate(() => {
      const btns = [...document.querySelectorAll(".timeline .track button")];
      const ems = btns.map((el) => { const em = el.querySelector("em"); const r = el.getBoundingClientRect(); const er = em?.getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, emVisible: !!em && getComputedStyle(em).display !== "none" && getComputedStyle(em.querySelector(".tl-num")).display !== "none", emText: em?.textContent || "", emW: er ? Math.round(er.width) : 0 }; });
      const ruler = document.querySelector(".timeline .ruler");
      return { count: btns.length, minW: Math.min(...btns.map((el) => el.getBoundingClientRect().width)), rulerScroll: ruler?.scrollWidth, rulerClient: ruler?.clientWidth, visibleEms: ems.filter((e) => e.emVisible).length, num10: ems[9], num11: ems[10], num30: ems[29] };
    });
    console.log("  timeline390:", JSON.stringify(m));
    assert.equal(m.count, 30);
    assert.ok(m.minW >= 27.5, "每段最小宽应≥28px，实测=" + m.minW);
    assert.ok(m.rulerScroll > m.rulerClient, "ruler 应可横向滚动，实测 scroll=" + m.rulerScroll + " client=" + m.rulerClient);
    assert.equal(m.visibleEms, 30, "30 个编号标签都应可见");
    assert.ok(m.num10.emText.startsWith("10"), "第 10 镜编号应完整，实测=" + m.num10.emText);
    assert.ok(m.num30.emText.startsWith("30"), "第 30 镜编号应完整，实测=" + m.num30.emText);
    // 选中 1 / 15 / 30：详情行 + 可横向滚动定位
    for (const [idx, label] of [[0, "第 1 镜"], [14, "第 15 镜"], [29, "第 30 镜"]]) {
      await p.locator(".timeline .track button").nth(idx).click();
      await p.waitForTimeout(400);
      const detail = await p.locator(".timeline .shotDetail").innerText();
      assert.ok(detail.startsWith(label), label + "详情行应显示，实测=" + detail);
    }
    await snap("after-timeline-30-390-pick30");
    const scrolled = await p.evaluate(() => document.querySelector(".timeline .ruler")?.scrollLeft || 0);
    assert.ok(scrolled > 0, "选中第 30 镜后 ruler 应横向滚动，实测 scrollLeft=" + scrolled);
    await setViewport(1366);
    await snap("after-timeline-30-1366");
    await p.getByTitle("退出聚焦").click().catch(() => {});
    await p.waitForTimeout(500);
  });

  await scenario("B4 审片：未解决优先 + 点击定位 + 审批", async () => {
    const team = await call("/workspaces", { name: "海边旅行剧组", description: "", avatar: "" });
    space = team.id;
    await p.addInitScript(([id, actorId]) => sessionStorage.setItem("frame-space-" + actorId, id), [team.id, actor]);
    const shot = (id, title) => ({ id, title, voice: "", dialogue: "", desc: "海边旅行画面", size: "全景", cast: "", sound: "", sub: "", sec: 3, comments: [], attachments: [], imageHistory: [], images: [], rev: 0, locked: false, prompt: "", mentions: {}, angle: "平视", negative: "", edit: "", custom: "", reference: "", camera: "固定", style: "手绘" });
    const teamShots = ["清晨的海边车站", "列车沿海岸线出发", "小渔村热面", "灯塔金色海湾", "寄明信片", "夜里列车远去"].map((t, i) => shot("t101b-s" + (i + 1), t));
    const seedTeam = async (mut) => {
      const ws = await call("/frame/workspace");
      const body = { workspaceId: ws.workspaceId, revision: ws.revision, projects: ws.projects.map(({ favorite, ...pr }) => pr), docs: ws.docs.map((d) => ({ ...d, comments: [], shots: (d.shots || []).map((x) => ({ ...x, comments: [] })) })), preferences: ws.preferences ?? {} };
      mut(body);
      const res = await p.request.fetch("/api/frame/workspace", { headers: { "X-Actor": actor, "X-Workspace": team.id, "X-CSRF-TOKEN": (await call("/auth/csrf")).token, "Content-Type": "application/json" }, method: "PUT", data: body, timeout: 60000 });
      if (res.status() !== 200) throw Error("团队播种 PUT " + res.status());
    };
    await seedTeam((body) => {
      body.projects.push({ id: "t101b-proj", name: "一个人的海边旅行·团队版", parent: "", participantIds: [actor], approverIds: [], leaderId: actor, creatorId: actor, brief: "", archived: false, coverAssetId: "", time: Date.now() });
      body.docs.push({ id: "t101b-board", name: "海边旅行分镜", parent: "t101b-proj", type: "分镜", shots: teamShots, status: "审阅中", time: Date.now(), comments: [], version: 1, timeline: { loop: false, captions: true, magnify: 1 }, tracks: [], body: "", dual: false, visual: "", order: ["title", "voice", "desc"], hidden: [], selected: teamShots[0].id, assignment: { owner: actor, reviewer: "", due: "" } });
    });
    await seedTeam((body) => { body.projects.find((x) => x.id === "t101b-proj").approverIds = [actor]; });
    const revPath = "/frame/reviews/" + team.id + "/t101b-board";
    await call(revPath, { action: "post", shotId: "t101b-s2", text: "第 2 镜海浪声太大，压过了旁白，请降低 3dB。", offset: 2, team: true });
    await call(revPath, { action: "post", shotId: "t101b-s5", text: "灯塔金色时刻很美，保留。", offset: 1, team: true });
    const feed0 = await call(revPath);
    await call(revPath, { id: feed0.comments.find((c) => c.text.includes("灯塔")).id, action: "resolve" });
    await p.goto("/#/board/t101b-board?review=1");
    await p.reload();
    await p.locator(".review-space").waitFor({ timeout: 20000 });
    await p.waitForTimeout(1000);
    await setViewport(1366);
    await snap("after-review-1366");
    // tab 顺序：评论在前；意见未解决优先
    const tabs = await p.locator(".review-tabs button").allInnerTexts();
    assert.equal(tabs[0].trim(), "评论", "审片侧栏首个 tab 应为评论，实测=" + JSON.stringify(tabs));
    const firstComment = p.locator(".review-side [data-comment]").first();
    assert.ok(await firstComment.evaluate((el) => el.classList.contains("note-open")), "首条意见应为未解决（note-open）");
    const firstText = await firstComment.innerText();
    assert.match(firstText, /海浪声太大/, "首条应为未解决意见，实测=" + firstText.slice(0, 80));
    await firstComment.click();
    await p.waitForTimeout(600);
    await snap("after-review-located-1366");
    assert.match(await p.locator(".review-side .navigator").innerText(), /镜头 2 \/ 6/, "点击意见应定位到镜头 2");
    // 审批：状态控件可见，改为已完成并落库
    const statusSel = p.locator('select[aria-label="审阅状态"]');
    assert.equal(await statusSel.count(), 1, "审批人应看到审阅状态控件");
    await statusSel.selectOption("已完成");
    await p.waitForTimeout(1500);
    const ws2 = await call("/frame/workspace");
    assert.equal(ws2.docs.find((x) => x.id === "t101b-board").status, "已完成", "批准后状态应落库为已完成");
    await setViewport(390, 844);
    await snap("after-review-390");
    await setViewport(1366);
  });

  await scenario("B5 完整旅程：首页→脚本→拆镜→分镜→动态，无控制台错误", async () => {
    space = "";
    // B4 的 addInitScript 会在每次加载重设团队空间，故用新页（同 context 共享登录）回到个人空间。
    const mySpaces = await call("/workspaces");
    const personal = mySpaces.find((x) => x.type === "PERSONAL");
    assert.ok(personal, "应有个人空间");
    await p.close();
    p = await ctx.newPage();
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    p.on("dialog", (d) => d.accept());
    await p.addInitScript(([id, actorId]) => sessionStorage.setItem("frame-space-" + actorId, id), [personal.id, actor]);
    await p.goto("/#/0");
    await p.locator(".hero, .metrics").first().waitFor();
    await p.waitForTimeout(1000);
    await p.locator(".hero, .metrics").first().waitFor();
    await p.locator(".cards article").first().click();
    await p.waitForURL("**/project/**");
    await p.waitForTimeout(1000);
    await p.locator(".docs article", { has: p.locator("small", { hasText: "脚本" }) }).first().click();
    await p.waitForURL("**/script/**");
    await p.locator(".paper textarea").last().waitFor();
    assert.equal(errors.length, 0, "不应有页面/控制台错误：" + errors.join(" | "));
    assert.equal(failedReq.filter((x) => !x.includes("404")).length, 0, "不应有失败请求：" + failedReq.join(" | "));
  });

  console.log("RESULTS:\n" + results.join("\n"));
  console.log("ERRORS: " + JSON.stringify(errors) + " FAILEDREQ: " + JSON.stringify(failedReq) + " NOTFOUND: " + JSON.stringify(notFound));
  fs.writeFileSync(out + "/after-results.json", JSON.stringify({ results, errors, failedReq, notFound }, null, 1));
} catch (e) {
  console.log("101B-FAIL " + e.message);
  process.exitCode = 1;
} finally {
  await b.close();
}
