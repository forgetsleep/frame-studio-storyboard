import { creative } from "./tests/creative.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("proof", { recursive: true });
const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 1273, height: 723 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(3500);
  await p.route("**/*", (r) =>
    r.fulfill({
      path:
        "dist-demo/" +
        (new URL(r.request().url()).pathname.slice(1) || "index.html"),
    }),
  );
  const goto = (path) => p.goto("http://localhost/#/" + path);
  const l = (s) => p.locator(s),
    click = (t) => p.getByText(t, { exact: true }).first().click();
  let width = 1273;
  async function snap(n) {
    await p.waitForTimeout(180);
    await p.screenshot({ path: "proof/" + n + "-" + width + ".png" });
    console.log(n, width);
  }
  await goto("");
  await l(".welcome").waitFor();
  await snap("01");
  await l(".folders button").first().click();
  await snap("03");
  await l(".docs article").last().click();
  await l(".frame").first().waitFor();
  await snap("07");
  await l(".pic").first().dblclick();
  await snap("16");
  await l('[title="退出聚焦"]').click();
  await l('[title="侧栏"]').click();
  await l('[title="分镜脚本"]').click();
  await l(".draft .voice textarea").first().fill("这是未保存的草稿");
  await click("取消");
  assert.equal(
    await l(".voice").first().inputValue(),
    "夏天，从第一班车开始。",
  );
  await goto("0");
  async function create(i, name) {
    await l(".top .black").click();
    if (i !== 2) await l(".popup button").nth(i).click();
    await l(".dialog input").fill(name);
    await l(".dialog .black").click();
  }
  await create(2, "验收项目");
  await l("h2").filter({ hasText: "验收项目" }).waitFor();
  await create(1, "验收脚本");
  await l(".paper textarea").fill("开篇\n结尾");
  await click("转为分镜");
  const frames = l(".frame");
  await frames.first().locator(".voice").fill("修订旁白");
  await click("镜头表");
  assert.equal(await l(".sheet .voice").first().inputValue(), "修订旁白");
  await frames.first().dragTo(frames.nth(1));
  assert.equal(await frames.nth(1).locator(".voice").inputValue(), "修订旁白");
  await frames.nth(1).locator(".pic").hover();
  await frames.nth(1).locator(".hover button").last().click();
  await l(".comment input").fill("保留这个镜头");
  await l(".comment button").click();
  await click("动态预览");
  await l('[title="播放"]').click();
  await p.waitForTimeout(400);
  assert(Number(await l(".timeline input[type=range]").inputValue()) > 3);
  await p.reload();
  assert.equal(await frames.nth(1).locator(".voice").inputValue(), "修订旁白");
  assert.match(
    await frames.nth(1).locator(".hover button").last().textContent(),
    /1/,
  );
  console.log("workflow passed");
  const title = (name) => l('button[title="' + name + '"]');
  const version = async () => {
    await title("版本").click();
    await l(".history-box .black:enabled").waitFor();
  };
  await goto("board/summer");
  await version();
  await l(".history-box input").fill("分镜初稿");
  await click("保存并创建新版");
  await l(".history-box").waitFor({ state: "hidden" });
  await frames.first().locator(".voice").fill("新版文案");
  await p.reload();
  await version();
  await click("v1 · 分镜初稿");
  await l(".delta").filter({ hasText: "旁白" }).waitFor();
  await snap("history");
  await click("恢复为 v3");
  await l(".history-box").waitFor({ state: "hidden" });
  assert.equal(
    await frames.first().locator(".voice").inputValue(),
    "夏天，从第一班车开始。",
  );
  await version();
  await click("v2 · 恢复前自动保存");
  assert.match(await l(".summary").innerText(), /新版文案/);
  await title("关闭历史").click();
  await click("动态预览");
  const playhead = l(".timeline input[type=range]");
  await playhead.fill("1.25");
  await l(".focus .comment input").fill("检查光线");
  await l(".focus .comment button").click();
  await l(".focus .feedback").last().locator(".resolve").click();
  await title("延长半秒").click();
  assert.equal(await playhead.getAttribute("max"), "30.5");
  await title("撤销时长调整").click();
  assert.equal(await playhead.getAttribute("max"), "30");
  await l(".focus .cue").click();
  assert.equal(await playhead.inputValue(), "1.25");
  await snap("timeline");
  await playhead.fill("29.98");
  await l(".subtitle-line").waitFor();
  await l(".timeline button[title=屏幕文字]").click();
  assert.equal(await l(".subtitle-line").count(), 0);
  await title("循环播放").click();
  await title("播放").click();
  await p.waitForFunction(
    () =>
      Number(document.querySelector(".timeline input[type=range]").value) < 2,
  );
  await title("暂停").click();
  await title("退出聚焦").click();
  await frames.first().dragTo(frames.nth(1));
  await p.reload();
  await frames.nth(1).locator(".pic").hover();
  await frames.nth(1).locator(".hover button").last().click();
  await l(".side .resolved .cue").click();
  assert.equal(await playhead.inputValue(), "3.25");
  await l(".focus .resolved .resolve").click();
  assert.equal(await l(".focus .resolved").count(), 0);
  width = 390;
  await p.setViewportSize({ width, height: 844 });
  await snap("timeline");
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  await title("退出聚焦").click();
  await goto("script/story");
  await version();
  await snap("history");
  await click("保存并创建新版");
  await l(".history-box").waitFor({ state: "hidden" });
  await l(".paper textarea").last().fill("新脚本");
  await p.reload();
  await version();
  await click("v1 · 手动保存");
  await click("恢复为 v3");
  await l(".history-box").waitFor({ state: "hidden" });
  assert.match(await l(".paper textarea").last().inputValue(), /夏天/);
  // A failed write must leave the current draft and version number intact.
  await version();
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("test", "QuotaExceededError");
    };
  });
  await click("保存并创建新版");
  await l(".history-box [role=alert]").waitFor();
  await p.reload();
  assert.equal((await title("版本").innerText()).trim(), "v3 · 版本");
  await version();
  assert.equal(await l(".revisions button").count(), 3);
  await click("保存并创建新版");
  await l(".history-box").waitFor({ state: "hidden" });
  assert.equal((await title("版本").innerText()).trim(), "v4 · 版本");
  assert.deepEqual(errors, []);
  console.log("versions, restore, review, timing, loop, mobile passed");
  await creative(b);
} finally {
  await b.close();
}
