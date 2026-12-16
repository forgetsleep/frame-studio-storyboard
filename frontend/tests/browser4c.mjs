// 仅使用临时文件库与新 Chromium 上下文，不接入用户服务。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { preview } from "vite";
import { chromium } from "playwright";
import { wave } from "./creative.mjs";

const root = mkdtempSync(join(tmpdir(), "frame4c-"));
const api = "http://127.0.0.1:19874",
  base = "http://127.0.0.1:15204";
const output = "../tests/browser4c-" + Date.now();
let java, vite, browser;
async function start() {
  java = spawn(
    "java",
    [
      "-jar",
      "../backend/target/video-workflow-0.6.0.jar",
      "--server.port=19874",
      "--server.address=127.0.0.1",
      "--spring.datasource.url=jdbc:h2:file:" +
        root +
        "/database;MODE=MySQL;DB_CLOSE_ON_EXIT=FALSE",
      "--app.upload-dir=" + root + "/uploads",
      "--logging.level.root=WARN",
    ],
    { stdio: "inherit" },
  );
  for (let i = 0; i < 120; i++) {
    if (java.exitCode !== null) throw Error("测试服务未能启动");
    await delay(250);
    if ((await fetch(api + "/api/auth/setup").catch(() => null))?.ok) return;
  }
  throw Error("等待测试服务超时");
}
async function stop() {
  if (java && java.exitCode === null && !java.killed) {
    const exit = once(java, "exit");
    java.kill();
    await exit;
  }
}
async function login(page, register = false) {
  await page
    .getByText(register ? "创建管理员" : "登录工作空间", { exact: true })
    .waitFor();
  await page.locator("[autocomplete=username]").fill("review4c");
  if (register) await page.getByLabel("显示名称").fill("审片员");
  await page.locator("input[type=password]").fill("test-only-4c-1234");
  await page.locator(".signin .black:enabled").click();
  await page.locator(".shell").waitFor();
}
try {
  browser = await chromium.launch();
  await start();
  vite = await preview({
    preview: {
      host: "127.0.0.1",
      port: 15204,
      strictPort: true,
      proxy: { "/api": api },
    },
  });
  mkdirSync(output, { recursive: true });
  let p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const l = (s) => p.locator(s),
    click = (s) => l(s).first().click();
  const text = (t) => p.getByText(t, { exact: true }).first().click();
  const title = (t) => click('button[title="' + t + '"]');
  const snap = (name) => p.screenshot({ path: output + "/" + name + ".png" });
  const saved = () => l(".sync-state").filter({ hasText: "已保存" }).waitFor();
  async function create(i, name) {
    await click(".top .relative .black");
    await l(".top .popup button").nth(i).click();
    await l(".dialog input").first().fill(name);
    await click(".dialog .black");
  }
  await p.goto(base);
  await login(p, true);
  await create(2, "测试短片");
  await l(".brief").waitFor();
  await create(1, "测试脚本");
  await l(".paper textarea").fill("清晨出发\n面朝大海");
  await text("转为分镜");
  await l(".frame").nth(1).waitFor();
  const board = p.url();
  await click(".revision button");
  const png = await p.screenshot();
  await l(".library input[type=file]")
    .first()
    .setInputFiles({ name: "参考.png", mimeType: "image/png", buffer: png });
  await l(".library article").first().dragTo(l(".pic").first());
  await l(".pic img").first().waitFor();
  await saved();
  await snap("01-library");
  await l(".pic").first().dblclick();
  await l(".drawcontrols .black:enabled").waitFor();
  const box = await l(".workspace canvas").boundingBox();
  await title("文字");
  p.once("dialog", (d) => d.accept("片头"));
  await p.mouse.click(box.x + 120, box.y + 100);
  await title("箭头");
  await p.mouse.move(box.x + 50, box.y + 50);
  await p.mouse.down();
  await p.mouse.move(box.x + 210, box.y + 180, { steps: 8 });
  await p.mouse.up();
  await click(".drawcontrols .black");
  await l(".drawcontrols .black:enabled")
    .filter({ hasText: /^保存新修订$/ })
    .waitFor();
  await snap("02-canvas");
  await title("退出聚焦");
  await text("滑动对比");
  assert.equal(await l(".compare img").count(), 2);
  await snap("03-compare");
  await l(".frame").first().dragTo(l(".frame").nth(1));
  await text("动态预览");
  await l(".mixer input[type=file]")
    .first()
    .setInputFiles({ name: "节拍.wav", mimeType: "audio/wav", buffer: wave() });
  await l(".wave").waitFor();
  for (const [index, value] of [
    [1, "0.1"],
    [3, "54"],
  ]) {
    await l(".params input").nth(index).fill(value);
    await l(".params input").nth(index).blur();
  }
  await title("播放");
  await delay(420);
  await l(".focus .compose textarea").fill("节拍");
  await click(".focus .compose .black");
  await text("回复");
  await l(".focus .compose textarea").fill("收到");
  await click(".focus .compose .black");
  await l(".focus .feedback").nth(1).waitFor();
  await click(".focus [title=标为已解决]");
  await l(".focus [title=重新打开]").first().waitFor();
  await saved();
  await snap("04-review");
  await title("退出聚焦");
  await title("版本");
  await text("保存并创建新版");
  await l(".history-box").waitFor({ state: "hidden" });
  await l(".frame:has(.pic img) .revision button").nth(1).click();
  await l(".data input").first().fill("4");
  await l(".data input").first().blur();
  await saved();
  await title("版本");
  await click(".revisions button:nth-of-type(2)");
  await snap("05-history");
  await click(".history-box .actions .black");
  await text("确认恢复");
  await l(".history-box .receipt").waitFor();
  await title("关闭历史");
  await l(".history-box").waitFor({ state: "hidden" });
  await saved();
  await p.reload();
  await title("账户设置");
  await text("退出登录");
  await login(p);
  await p.context().close();
  await stop();
  await start();
  p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(board);
  await login(p);
  await l(".pic img").first().waitFor();
  const state = await (
    await p.request.get(base + "/api/frame/workspace")
  ).json();
  const doc = state.docs.find((d) => d.type === "分镜");
  assert.equal(doc.tracks[0].volume, 54);
  assert.equal(doc.tracks[0].trim, 0.1);
  assert.equal(doc.shots.flatMap((s) => s.comments).length, 2);
  assert.equal(doc.version, 4);
  const illustrated = doc.shots.find((s) => s.images.length);
  assert.equal(illustrated.rev, 1);
  const history = await p.request.get(
    base + "/api/frame/documents/" + doc.id + "/versions",
  );
  assert.equal((await history.json()).length, 3);
  const sound = await p.request.get(
    base + "/api/frame/assets/" + doc.tracks[0].key.slice(6) + "/content",
    { headers: { Range: "bytes=0-15" } },
  );
  assert.equal(sound.status(), 206);
  await l(".pic:has(img)").first().dblclick();
  await l(".drawcontrols .black:enabled").waitFor();
  await text("元素");
  await p.getByText("片头", { exact: false }).first().waitFor();
  await snap("06-clean-session");
  console.log("4C 浏览器验收完成", output);
} finally {
  await browser?.close();
  await vite?.close();
  await stop();
}
