import { waitForReview } from "./manual-session.mjs";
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
import { build } from "esbuild";

const root = mkdtempSync(join(tmpdir(), "frame4d1r-"));
import { createServer } from "node:net";
async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) =>
    socket.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}
let api, base, backendPort, frontendPort;

const output = "../tests/browser4d1r-" + Date.now();
let java, vite, browser;
const manual = process.argv.includes("--manual");
async function start() {
  if (await fetch(api + "/api/auth/setup").catch(() => null))
    throw Error("端口已有服务，已取消隔离验收");
  java = spawn(
    "java",
    [
      "-jar",
      "../backend/target/video-workflow-0.6.0.jar",
      "--server.port=" + backendPort,
      "--spring.profiles.active=default",
      "--server.servlet.session.cookie.name=SPACE4D1R",
      "--app.cors-origins=" + base,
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
const code = await build({
  entryPoints: ["src/service.ts"],
  bundle: true,
  format: "esm",
  write: false,
});
const { project, documentOf, blank } = await import(
  "data:text/javascript;base64," +
    Buffer.from(code.outputFiles[0].contents).toString("base64")
);
const call = async (page, path, data, method = data ? "POST" : "GET") => {
  const headers = data
    ? { "X-CSRF-TOKEN": (await call(page, "/auth/csrf")).token }
    : {};
  const r = await page.request.fetch(base + "/api" + path, {
    headers,
    method,
    data,
  });
  assert(r.ok(), "API " + r.status());
  return r.json();
};
const shot = async (p, label) =>
  p.screenshot({ path: join(output, label + ".png") });
const errors = [];
async function account(username, displayName) {
  const p = await (
    await browser.newContext({
      viewport: manual ? null : { width: 1440, height: 900 },
    })
  ).newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await call(p, "/auth/register", {
    username,
    displayName,
    email: username + "@example.org",
    password: "isolated-4d1-test",
  });
  return p;
}
async function addProject(p, title, space, withBoard = false) {
  const path = "/frame/workspace" + (space ? "?space=" + space : "");
  const state = await call(p, path);
  const row = project(title);
  state.projects.push(row);
  const doc = documentOf(
    "海边的车站",
    row.id,
    "分镜",
    [0, 1, 2].map((i) => ({
      ...blank(),
      title: "镜头 " + (i + 1),
      images: ["./coast/" + i + ".svg"],
    })),
  );
  if (withBoard) state.docs.push(doc);
  await call(p, path, state, "PUT");
  return doc.id;
}
async function revealNav(p) {
  const toggle = p.locator("button.mobile").first();
  if ((await toggle.isVisible()) && !(await p.locator(".nav.drawer").count())) {
    await toggle.click();
  }
}
async function selectTeam(p) {
  await revealNav(p);
  await p.getByTitle("切换工作空间").click();
  await p.locator(".space-menu").getByText("海岸线制作团队").click();
  await p.locator("h2").filter({ hasText: "海岸线制作团队" }).waitFor();
}
try {
  browser = await chromium.launch({ headless: !manual });
  backendPort = await freePort();
  do {
    frontendPort = await freePort();
  } while (frontendPort === backendPort);
  base = "http://127.0.0.1:" + frontendPort;
  api = "http://127.0.0.1:" + backendPort;
  await start();
  vite = await preview({
    preview: {
      host: "127.0.0.1",
      port: frontendPort,
      strictPort: true,
      proxy: { "/api": api },
    },
  });
  mkdirSync(output, { recursive: true });
  console.log("临时绘镜服务", base, api, root);
  const owner = await account("julian", "Julian");
  const editor = await account("liran", "李然");
  const client = await account("wang", "王明");
  await owner.goto(base);
  await revealNav(owner);
  await owner.getByTitle("切换工作空间").click();
  await owner.getByText("创建团队", { exact: true }).click();
  await owner.getByPlaceholder("输入名称").fill("海岸线制作团队");
  await owner.locator(".space-dialog .black").click();
  await owner.locator("h2").filter({ hasText: "海岸线制作团队" }).waitFor();
  const team = (await call(owner, "/workspaces"))[1].id;
  const doc = await addProject(owner, "下一站，夏天", team, true);
  const feed = "/frame/reviews/" + team + "/" + doc;
  await call(owner, feed, { action: "grant", username: "wang", job: "客户" });
  await call(owner, feed, { action: "post", team: true, text: "内部初剪" });
  assert.equal((await call(client, feed)).comments.length, 0);
  const invite = (name, job) =>
    call(owner, "/workspaces/" + team + "/invitations", {
      email: name + "@example.org",
      assignment: { job, role: "MEMBER" },
    });
  const writer = await account("chen", "陈悦");
  const fresh = () =>
    browser.newPage({ viewport: manual ? null : { width: 1440, height: 900 } });
  const guest = await fresh();
  const link = (t) => base + "/#/invite/" + t.id + "?key=" + t.token;
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const see = (p, text) =>
    p.getByText(text, { exact: false }).first().waitFor({ timeout: 10000 });
  await revealNav(owner);
  await owner.getByText("团队成员", { exact: true }).click();
  await btn(owner, "邀请成员").click();
  const dialog = owner.locator(".space-dialog");
  await dialog.locator("input[type=email]").fill("liran@example.org");
  await dialog.locator("select").last().selectOption({ label: "剪辑师" });
  if (!manual) await shot(owner, "01-邀请成员弹窗");
  const created = owner.waitForResponse(
    (r) => r.url().endsWith("/invitations") && r.request().method() === "POST",
  );
  await btn(owner, "生成邀请链接").click();
  const ticket = await (await created).json();
  await see(owner, "邀请已创建");
  if (!manual) await shot(owner, "02-邀请链接生成成功");
  await btn(owner, "完成").click();
  const chen = await invite("chen", "编剧");
  const unregistered = await invite("newcomer", "摄影师");
  await owner.reload();
  await owner.getByRole("button", { name: /待接受邀请 · 3/ }).click();
  await see(owner, "liran@example.org");
  if (!manual) await shot(owner, "08-待接受邀请列表");
  await editor.goto(link(ticket));
  await client.goto(link(ticket));
  await guest.goto(link(unregistered));
  await see(editor, "接受邀请");
  await see(client, "切换账号并继续");
  await see(guest, "登录并继续");
  if (manual) {
    await writer.close();
    console.log(
      "Julian 管理团队，李然待确认，王明可切换为 liran，未登录窗口请注册 newcomer@example.org。测试密码 isolated-4d1-test。回车结束。",
    );
    await waitForReview(browser);
  } else {
    await shot(guest, "03-未登录邀请落地页");
    await shot(editor, "04-账号匹配邀请页面");
    await shot(client, "05-账号不匹配页面");
    assert.equal(await btn(client, "接受邀请").count(), 0);
    const sender = await owner.context().newPage();
    await sender.goto(link(ticket));
    await see(sender, "这是你发出的团队邀请");
    await sender.close();
    await editor.reload();
    await see(editor, "接受邀请");
    for (const width of [1440, 1280, 1024, 900, 680, 390]) {
      await editor.setViewportSize({
        width,
        height: width === 390 ? 660 : 900,
      });
      await btn(editor, "接受邀请").scrollIntoViewIfNeeded();
      assert(
        await editor.evaluate(() => {
          const rect = document
            .querySelector(".landing section")
            .getBoundingClientRect();
          return (
            Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 12 &&
            [...document.querySelectorAll("button,input")].every(
              (el) =>
                el.getBoundingClientRect().right <= innerWidth &&
                el.getBoundingClientRect().left >= 0 &&
                el.scrollWidth <= el.clientWidth + 1,
            )
          );
        }),
      );
    }
    await shot(editor, "10-窄窗口响应式布局");
    await btn(client, "切换账号并继续").click();
    await shot(client, "06-切换账号页面");
    await btn(client, "确认切换").click();
    const signin = async (p, username, register = false) => {
      await p.locator("input[autocomplete=username]").fill(username);
      if (register) {
        await p.locator('input[maxlength="60"]').fill("林晓");
        await p.locator("input[type=email]").fill(username + "@example.org");
      }
      await p.locator("input[type=password]").fill("isolated-4d1-test");
      await p.locator(".signin .black").click();
      await see(p, "接受邀请");
    };
    await signin(client, "liran");
    await btn(client, "接受邀请").click();
    await see(client, "加入团队成功");
    await shot(client, "07-加入团队成功页面");
    await client.locator("h2").filter({ hasText: "海岸线制作团队" }).waitFor();
    await editor.reload();
    await see(editor, "你已加入该团队");
    await owner.reload();
    await see(owner, "李然");
    assert.equal(
      (await call(owner, "/workspaces/" + team + "/members")).length,
      2,
    );
    await btn(guest, "注册新账号").click();
    await signin(guest, "newcomer", true);
    await btn(guest, "接受邀请").click();
    await see(guest, "加入团队成功");
    const anon = await fresh();
    await anon.goto(base + "/#/0?invite=" + chen.id + "&key=" + chen.token);
    await btn(anon, "登录并继续").click();
    await signin(anon, "chen");
    await btn(anon, "拒绝邀请").click();
    await see(anon, "你已经拒绝");
    assert.equal((await call(writer, "/me/invitations")).length, 0);
    const original = await invite("wang", "其他");
    const path = "/workspaces/" + team + "/invitations/" + original.id;
    const renewed = await call(owner, path + "/renew", {}, "POST");
    const stale = await fresh();
    await stale.goto(link(original));
    await see(stale, "邀请链接无效");
    await call(owner, path, {}, "DELETE");
    const revoked = await fresh();
    await revoked.goto(link(renewed));
    await see(revoked, "该邀请已被邀请人撤销");
    await shot(revoked, "09-邀请失效页面");
    assert.deepEqual(errors, []);
    console.log("邀请流程通过", output);
  }
} catch (e) {
  console.error(String(e).replace(/[0-9a-f]{64}/gi, "[已隐藏]"));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await vite?.close();
  await stop();
}
