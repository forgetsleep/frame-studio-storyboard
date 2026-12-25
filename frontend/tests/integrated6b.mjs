import { chromium } from "playwright";
import assert from "node:assert/strict";
// 仅针对隔离的本机前端 5266 和临时内存库。会注册测试账号。
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "请先配置独立测试实例");
const b = await chromium.launch();
const url = "http://127.0.0.1:5266";
async function account(n) {
  const p = await b.newPage({
    baseURL: url,
    viewport: { width: 1380, height: 880 },
    deviceScaleFactor: 0.65,
  });
  p.on("pageerror", (e) => console.log(e.message));
  p.setDefaultTimeout(7000);
  let actor = "",
    space = "";
  async function call(
    path,
    data,
    method = data ? "POST" : "GET",
    expect = 200,
  ) {
    const headers = {};
    if (actor) headers["X-Actor"] = actor;
    if (space) headers["X-Workspace"] = space;
    if (method !== "GET")
      headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
    const r = await p.request.fetch("/api" + path, {
      headers,
      method,
      data,
      timeout: 120000,
    });
    if (!r.ok() && r.status() !== expect)
      throw Error(path + r.status() + (await r.text()).slice(0, 180));
    if (expect !== 200) assert.equal(r.status(), expect);
    return r.json();
  }
  const username = "studio" + n + Date.now(),
    email = username + "@example.org";
  actor = (
    await call("/auth/register", {
      username,
      email,
      displayName: n,
      password: crypto.randomUUID(),
    })
  ).id;
  return {
    p,
    call,
    actor,
    email,
    set: async (id) => {
      space = id;
      await p.addInitScript(
        ([id, actor]) => sessionStorage.setItem("frame-space-" + actor, id),
        [id, actor],
      );
    },
  };
}
async function personal() {
  const { p, call } = await account("director");
  console.log(await call("/frame/assistant"));
  await p.goto("/#/0");
  const chat = p.getByLabel("创意对话");
  for (const q of [
    "做一支30秒的手冲咖啡短片，六个镜头，给第一次冲咖啡的人看",
    "把结尾改成朋友坐下分享咖啡，去掉旁白",
  ]) {
    await chat.fill(q);
    const response = p.waitForResponse(
      (r) =>
        r.url().endsWith("/frame/assistant") && r.request().method() === "POST",
      { timeout: 125000 },
    );
    await p.getByTitle("发送创意").click();
    const r = await response;
    console.log(r.status(), (await r.text()).slice(0, 160));
    assert.ok(r.ok());
    await p.getByTitle("发送创意").waitFor();
  }
  await p.locator(".idea6 summary").click();
  await p.getByText("创建脚本与分镜", { exact: true }).click();
  await p.locator(".frames .frame").first().waitFor({ timeout: 12000 });
  await p.reload();
  await p.locator(".frames .frame").first().waitFor();
  let d = await call("/frame/workspace");
  assert.equal(d.docs.length, 2);
  assert.equal(d.docs.find((x) => x.type === "分镜").shots.length, 6);
  const v = await call("/frame/assistant/rewrite", {
    instruction: "用第一人称改写成轻松的口播",
    fields: ["阳光照在咖啡杯上。"],
  });
  console.log(v);
  console.log("PASS real AI save");
}
async function teamFlow() {
  const a = await account("owner"),
    m = await account("member");
  const team = await a.call("/workspaces", {
    name: "光影工作室",
    description: "测试",
    avatar: "",
  });
  const base = "/workspaces/" + team.id;
  const t = await a.call(base + "/invitations", {
    email: m.email,
    assignment: { role: "MEMBER", job: "剪辑师" },
  });
  await m.call("/invitations/" + t.id + "/accept", {
    token: t.token,
    email: m.email,
  });
  await a.set(team.id);
  await m.set(team.id);
  const path = "/frame/workspace";
  const state = await a.call(path);
  const { project, documentOf } = await import("../src/service.ts");
  const proj = project("夏日计划");
  proj.leaderId = a.actor;
  proj.participantIds = [a.actor, m.actor];
  state.projects.push(proj);
  state.docs.push(documentOf("夏日脚本", proj.id, "脚本"));
  await a.call(path, state, "PUT");
  const p = a.p;
  await p.goto("/#/0");
  await p.getByLabel("夏日脚本负责人").selectOption(m.actor);
  await p.getByLabel("夏日脚本审阅人").selectOption(a.actor);
  await p.getByLabel("夏日脚本截止日").fill("2027-01-22");
  await p.getByLabel("夏日脚本进度").selectOption("制作中");
  await p.waitForTimeout(1250);
  const saved = await m.call(path);
  console.log("saved", saved.docs[0].assignment);
  assert.equal(saved.docs[0].assignment.owner, m.actor);
  await m.p.goto("/#/0");
  assert.ok(await m.p.getByLabel("夏日脚本负责人").isDisabled());
  await m.p.getByRole("button", { name: "我的待办 1" }).click();
  saved.docs[0].assignment.owner = a.actor;
  await m.call(path, saved, "PUT", 403);
  await p.getByText("团队管理", { exact: true }).click();
  await p
    .getByText(/负责 1 项/)
    .first()
    .waitFor();
  await a.call(base + "/members/" + m.actor, undefined, "DELETE");
  assert.equal((await a.call(path)).docs[0].assignment.owner, "");
  console.log("PASS team");
}
try {
  await teamFlow();
  await personal();
} finally {
  await b.close();
}
