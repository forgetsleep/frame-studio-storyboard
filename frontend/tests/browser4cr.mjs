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

const root = mkdtempSync(join(tmpdir(), "frame4cr-"));
const api = "http://127.0.0.1:19874",
  base = "http://127.0.0.1:15204";
const output = "../tests/browser4cr-" + Date.now();
let java, vite, browser;
const manual = process.argv.includes("--manual");
async function start() {
  if (await fetch(api + "/api/auth/setup").catch(() => null))
    throw Error("19874 已有服务，已取消隔离验收");
  java = spawn(
    "java",
    [
      "-jar",
      "../backend/target/video-workflow-0.6.0.jar",
      "--server.port=19874",
      "--spring.profiles.active=default",
      "--server.servlet.session.cookie.name=REVIEW4CR",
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
const login = (p, username, displayName, register = true) =>
  call(p, register ? "/auth/register" : "/auth/login", {
    username,
    password: "isolated-4cr-test",
    ...(register ? { displayName } : {}),
  });
try {
  browser = await chromium.launch({ headless: !manual });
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
  const page = () =>
    browser.newPage({ viewport: manual ? null : { width: 1440, height: 900 } });
  const owner = await page(),
    client = await page(),
    editor = await page();
  const errors = [];
  for (const p of [owner, client, editor])
    p.on("pageerror", (e) => errors.push(e.message));
  assert((await call(owner, "/auth/setup")).needsSetup);
  await login(owner, "producer", "周予");
  await login(client, "client", "王明");
  await login(editor, "editor", "李然");
  const state = await call(owner, "/frame/workspace"),
    projectRow = project("海岸线");
  const doc = documentOf(
    "下一站，夏天",
    projectRow.id,
    "分镜",
    [
      "沿海列车",
      "靠窗的座位",
      "白色的翅膀",
      "灯塔",
      "穿过隧道",
      "远帆",
      "晴空",
      "经过小镇",
    ].map((title, i) => ({
      ...blank(),
      title,
      images: ["./coast/" + i + ".svg"],
      desc: [
        "列车驶过海边的高架桥。",
        "窗外掠过一线蓝色。",
        "海鸥低飞，掠过海面。",
        "镜头绕过礁石，露出灯塔。",
        "列车进入隧道，窗外渐暗。",
        "白帆从窗前闪过。",
        "抬头望向飞鸟。",
        "屋顶从眼前掠过。",
      ][i],
      voice: i === 4 ? "再往前，就是故乡。" : "",
      size: i === 4 ? "全景" : "远景",
      sound: i === 4 ? "铁轨声" : "风声",
    })),
  );
  doc.status = "审阅中";
  await call(
    owner,
    "/frame/workspace",
    { ...state, projects: [projectRow], docs: [doc] },
    "PUT",
  );
  const path = "/frame/reviews/" + state.workspaceId + "/" + doc.id;
  const share = base + "/#/review/" + doc.id + "?space=" + state.workspaceId;
  const url = base + "/#/board/" + doc.id;
  for (const [username, job] of [
    ["client", "客户"],
    ["editor", "剪辑师"],
  ])
    await call(owner, path, { action: "grant", username, job });
  const add = (page, n, text, team = false, extra = {}) =>
    call(page, path, {
      action: "post",
      shotId: doc.shots[n - 1]?.id || "",
      text,
      team,
      ...extra,
    });
  await add(owner, 0, "请重点确认转场的节奏。");
  const first = await add(client, 1, "可以多留一秒海浪声吗？");
  await add(editor, 1, "已保留开场环境音。", false, { parent: first.id });
  await call(owner, path, { action: "resolve", id: first.id });
  await add(editor, 3, "内部调色参考", true);
  const target = await add(client, 5, "进隧道时画面能再暗一些吗？", false, {
    offset: 1.2,
  });
  const privateNote = await add(editor, 5, "内部剪辑备忘", true);
  await add(owner, 5, "先做两个版本。", false, { parent: privateNote.id });
  await add(client, 8, "这里的节奏很好。");
  if (manual) {
    await editor.goto(share);
    await client.goto(share);
    await owner.goto(url);
    await owner.getByText("审阅", { exact: true }).first().click();
    console.log(
      "负责人、剪辑师、客户已分别登录三个隔离窗口。总览地址",
      url,
      "审阅链接",
      share,
    );
    console.log("回到此窗口按回车结束测试。");
    await once(process.stdin, "data");
  } else {
    const snap = (name, p = owner) =>
      p.screenshot({ path: output + "/" + name + ".png" });
    const el = (s) => owner.locator(s);
    const click = (s) => el(s).first().click();
    const text = (t) => owner.getByText(t, { exact: true }).first().click();
    await owner.goto(url);
    await el(".note-badge").nth(3).waitFor();
    assert.deepEqual(
      (await el(".note-badge").allTextContents()).map((x) => +x),
      [2, 1, 3, 1],
    );
    await snap("02-镜头评论常驻角标");
    await el(".note-badge").nth(2).click();
    await el(".review-side .shot-copy").filter({ hasText: "穿过隧道" }).waitFor();
    await owner.keyboard.press("Escape");
    await el(".group-name").nth(4).waitFor();
    await snap("01-全部分镜审阅");
    assert.deepEqual(
      (await el(".group-name b").allTextContents()).map(
        (x) => x.split(" · ")[0],
      ),
      ["整个分镜的评论", "镜头 1", "镜头 3", "镜头 5", "镜头 8"],
    );
    await el(".review-side").screenshot({
      path: output + "/03-全部评论分组.png",
    });
    for (const width of [1280, 1440, 1920]) {
      await owner.setViewportSize({ width, height: 800 });
      for (const sel of [
        ".review-space",
        ".review-side",
        ".note-scroll",
        ".compose",
        ".review-grid",
      ]) {
        assert(
          await el(sel).evaluate(
            (n) =>
              n.scrollWidth <= n.clientWidth + 1 &&
              n.getBoundingClientRect().bottom <= innerHeight + 1,
          ),
          sel + " " + width,
        );
      }
      await snap("宽度-" + width);
    }
    await owner.setViewportSize({ width: 1440, height: 900 });
    await click("[title=放大]");
    const top = await el(".review-grid").evaluate((n) => {
      n.scrollTop = 120;
      return n.scrollTop;
    });
    await el("[aria-label=评论筛选]").selectOption({ label: "未解决" });
    await click('[data-comment="' + target.id + '"] .note-text');
    await el('.flash[data-comment="' + target.id + '"]').waitFor();
    await snap("04-单镜头审阅详情");
    await click(".navigator [aria-expanded]");
    await snap("05-镜头选择下拉菜单");
    await el(".shot-options button").nth(5).click();
    await click("[title=上一镜]");
    assert.match(await el(".review-side .shot-copy").innerText(), /灯塔/);
    await owner.keyboard.press("ArrowRight");
    assert.match(await el(".review-side .shot-copy").innerText(), /穿过隧道/);
    await snap("06-评论身份与角色");
    await el(".compose textarea").fill("第五镜草稿");
    await owner.keyboard.press("ArrowLeft");
    await click("[title=下一镜]");
    assert.equal(await el(".compose textarea").inputValue(), "");
    await click("[title=上一镜]");
    assert.equal(await el(".compose textarea").inputValue(), "第五镜草稿");
    await snap("07-评论可见范围");
    await click(".navigator [aria-expanded]");
    await el(".shot-options button").first().click();
    assert.equal(await el(".review-grid").evaluate((n) => n.scrollTop), top);
    assert.equal(await el("[aria-label=评论筛选]").inputValue(), "未解决");
    await text("活动");
    await el(".events button").first().waitFor();
    await snap("08-活动时间线");
    await client.goto(share);
    await client.locator(".feedback").nth(4).waitFor();
    assert.equal(await client.locator(".feedback").count(), 5);
    assert.deepEqual(
      (await client.locator(".note-badge").allTextContents()).map((x) => +x),
      [2, 1, 1],
    );
    assert(!JSON.stringify(await call(client, path)).includes("内部剪辑备忘"));
    await snap("09-外部审阅权限验证", client);
    await client.locator(".compose textarea").fill("追加意见");
    await client.locator(".compose .black").click();
    await owner
      .locator(".events button")
      .first()
      .filter({ hasText: "王明" }).filter({hasText:"追加意见"})
      .waitFor();
    await owner.locator(".events button").first().click();
    await owner.locator(".flash").filter({ hasText: "追加意见" }).waitFor();
    await owner.reload();
    await el(".note-badge").nth(3).waitFor();
    assert.equal((await call(owner, path)).comments.length, 9);
    await stop();
    await start();
    await login(owner, "producer", "", false);
    assert.equal((await call(owner, path)).comments.length, 9);
    assert.deepEqual(errors, []);
    console.log("浏览器验收完成", output);
  }
} finally {
  await browser?.close();
  await vite?.close();
  await stop();
}
