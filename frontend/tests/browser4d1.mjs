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

const root = mkdtempSync(join(tmpdir(), "frame4d1-"));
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

const output = "../tests/browser4d1-" + Date.now();
let java, vite, browser;
const projectRoles = process.argv.includes("--projects");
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
      "--app.ai.images=false",
      "--server.servlet.session.cookie.name=SPACE4D1",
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
  assert(r.ok(), await r.text());
  return r.json();
};
const shot = async (p, label) =>
  p.screenshot({ path: join(output, label + ".png") });
const errors = [];
async function account(username, displayName) {
  const p = await browser.newPage({
    viewport: manual ? null : { width: 1440, height: 900 },
  });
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
  await shot(owner, "01-创建团队");
  await owner.locator(".space-dialog .black").click();
  await owner.locator("h2").filter({ hasText: "海岸线制作团队" }).waitFor();
  const team = (await call(owner, "/workspaces"))[1].id;
  const other = await call(owner, "/workspaces", { name: "城市影像工作室" });
  const invite = (name, job) =>
    call(owner, "/workspaces/" + team + "/invitations", {
      email: name + "@example.org",
      assignment: { job, role: "MEMBER" },
    });
  const invitation = await invite("chen", "编剧");
  const writer = await account("chen", "陈悦");
  const answer = (p, t, action) =>
    call(p, "/invitations/" + t.id + "/" + action, { token: t.token });
  await answer(writer, invitation, "reject");
  await answer(writer, await invite("chen", "编剧"), "accept");
  await addProject(editor, "周末城市露营");
  await addProject(owner, "咖啡品牌广告", other.id);
  const doc = await addProject(owner, "下一站，夏天", team, true);
  const editTicket = await invite("liran", "剪辑师");
  await editor.goto(
    base + "/#/0?invite=" + editTicket.id + "&key=" + editTicket.token,
  );
  await editor.getByText("接受邀请", { exact: true }).waitFor();
  await shot(editor, "02-收到的邀请");
  await editor.getByText("接受邀请", { exact: true }).click();
  await editor.locator("h2").filter({ hasText: "海岸线制作团队" }).waitFor();
  await editor.locator(".addFolder").first().click();
  await editor.getByPlaceholder("项目名称").fill("城市的一天");
  await shot(editor, "03-新建项目");
  await editor.locator(".dialog .black").click();
  await editor.getByText("已保存", { exact: true }).waitFor();
  await editor.reload();
  await editor.locator("h2").filter({ hasText: "城市的一天" }).waitFor();
  await revealNav(editor);
  await editor.getByTitle("切换工作空间").click();
  await shot(editor, "04-切换工作空间");
  await editor.locator(".space-menu").getByText("李然 的工作空间").click();
  await editor
    .locator(".folders")
    .getByText("周末城市露营", { exact: false })
    .waitFor();
  await selectTeam(editor);
  const feed = "/frame/reviews/" + team + "/" + doc;
  await call(owner, feed, { action: "grant", username: "wang", job: "客户" });
  await call(editor, feed, { action: "post", team: true, text: "内部初剪" });
  await call(owner, feed, {
    action: "post",
    team: false,
    text: "请确认镜头节奏",
  });
  assert.equal((await call(client, feed)).comments.length, 1);
  await client.goto(base + "/#/review/" + doc + "?space=" + team);
  await client.getByText("请确认镜头节奏", { exact: false }).first().waitFor();
  assert.equal(await client.getByText("内部初剪").count(), 0);
  await shot(client, "05-外部审阅");
  await owner.reload();
  await revealNav(owner);
  await owner.getByText("团队成员", { exact: true }).click();
  await owner
    .locator(".members")
    .getByText("李然", { exact: false })
    .first()
    .waitFor();
  await shot(owner, "06-团队成员");
  await writer.goto(base);
  await selectTeam(writer);
  await shot(writer, "07-团队项目");
  if (projectRoles) {
    const { checkRoles } = await import("./project-roles.mjs");
    await checkRoles({ owner, editor, writer, manual, shot });
    if (process.argv.includes("--collaboration")) {
      const { checkCollaboration } = await import("./collaboration.mjs");
      await checkCollaboration({
        owner,
        editor,
        writer,
        client,
        team,
        doc,
        feed,
        call,
        manual,
        shot,
        base,
        start,
        stop,
      });
    }
  }
  if (process.argv.includes("--frames")) {
    const { checkFrames } = await import("./frames.mjs");
    await checkFrames({ owner, manual, shot, team, call, doc, base });
  }
  if (process.argv.includes("--animatic")) {
    const { checkAnimatic } = await import("./animatic.mjs");
    await checkAnimatic({
      owner,
      manual,
      shot,
      team,
      call,
      doc,
      base,
      feed,
      editor,
    });
  }
  if (process.argv.includes("--versions")) {
    const { checkVersions } = await import("./versions.mjs");
    await checkVersions({
      owner,
      writer,
      client,
      manual,
      shot,
      team,
      call,
      doc,
      base,
    });
  }
  if (process.argv.includes("--starter")) {
    const { checkStarter }=await import("./starter.mjs");
    await checkStarter({owner,shot,team,call,doc,base,output});
  }
  if (process.argv.includes("--shares")) {
    const { checkShares } = await import("./shares.mjs");
    await checkShares({
      browser,
      owner,
      editor,
      team,
      doc,
      base,
      call,
      manual,
      shot,
    });
  }
  assert.deepEqual(errors, []);
  console.log("四个独立登录窗口已准备好。截图目录", output);
  if (manual) {
    console.log("关闭全部验收窗口或按回车结束验收");
    await waitForReview(browser);
  }
} finally {
  await browser?.close();
  await vite?.close();
  await stop();
}
