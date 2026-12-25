import { chromium } from "playwright";
import assert from "node:assert/strict";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const b = await chromium.launch({ channel: "chrome" });
const url = "http://127.0.0.1:5269";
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
import fs from "node:fs";
const check = await b.newPage();
assert.equal(
  (await (await check.request.get(url + "/api/auth/setup")).json()).needsSetup,
  true,
  "必须是空白测试库",
);
await check.close();
const { p } = await account("eight");
const output = fs.mkdtempSync("/tmp/huijing8c-");
console.log(output);
const counts = [];
const btn = (name) => p.getByRole("button", { name, exact: true });
const save = async (name) =>
  p.screenshot({ path: output + "/" + name + ".png" });
p.on("response", async (r) => {
  if (r.url().includes("/images/") && r.request().method() === "POST") {
    const req = r.request().postDataJSON().payload;
    counts.push(req.references.length);
    console.log(
      "drawing",
      r.status(),
      req.references.length,
      req.area,
      req.outline?.length,
    );
    if (r.ok()) {
      const file = output + "/" + Date.now();
      fs.writeFileSync(
        file + ".png",
        Buffer.from((await r.json()).images[0].split(",")[1], "base64"),
      );
      fs.writeFileSync(
        file + ".json",
        JSON.stringify({ area: req.area, outline: req.outline }),
      );
    }
  }
});
try {
  await p.goto("/#/0");
  await btn("新建项目").click();
  await p.getByPlaceholder("项目名称").fill("海边旅行 8C");
  await btn("创建项目").click();
  await btn("绘镜助手").click();
  await p.getByText("从已有脚本创作或自定义参数").click();
  await btn("从脚本或主题创建新稿").click();
  await btn("自选风格与参数").click();
  const box = p.getByRole("dialog");
  await box.getByLabel("想拍什么？").fill("海边旅行");
  await box.getByLabel("镜头数").fill("2");
  await box
    .getByLabel("主角特征")
    .fill(
      "一位黑色短发的年轻女旅行者，红色夹克，黄色针织帽，蓝色背包，水彩旅行插画",
    );
  await box.getByLabel("生成方式").selectOption("0");
  await btn("预览离线模板").click();
  for (const [i, text] of [
    "海边木栈道上，女旅行者望向海面，侧面中景",
    "女旅行者举起一台相机拍照，远处有白色灯塔，近景",
  ].entries()) {
    const row = box.locator(".shot").nth(i);
    await row.getByLabel("画面动作").fill(text);
    await row.locator("summary").click();
    await row.locator('textarea[aria-label="画面提示词"]').fill(text);
  }
  await btn("查看样片").click();
  await btn("AI 补齐画面").click();
  await box
    .getByText(/已生成整组画面|已有画面已保留/)
    .waitFor({ timeout: 330000 });
  await box.getByText("已生成整组画面").waitFor();
  await save("8cbatch");
  await btn("创建脚本与分镜").click();
  await p.waitForURL("**/board/**", { timeout: 30000 });
  await p.waitForTimeout(1500);
  await save("8cboard");
  console.log("BOARD", p.url());
  assert.deepEqual(counts, [0, 1]);
  await p.getByTitle("编辑镜头", { exact: true }).first().click();
  await btn("局部重绘").click();
  await btn("自由圈选").click();
  const selection = p.locator(".areaDialog .box");
  await selection.locator("img").evaluate((i) => i.decode());
  const rect = await selection.boundingBox();
  for (let i = 0; i <= 40; i++) {
    const a = (i * Math.PI) / 20;
    await p.mouse.move(
      rect.x + rect.width * (0.72 + 0.11 * Math.cos(a)),
      rect.y + rect.height * (0.5 + 0.135 * Math.sin(a)),
    );
    if (!i) await p.mouse.down();
  }
  await p.mouse.up();
  await save("8cselect");
  await btn("应用选区").click();
  await p
    .getByLabel("局部重绘要求")
    .fill("海面上有一艘小小的白帆船，水彩旅行插画");
  await btn("重绘选区").click();
  await btn("替换底图").waitFor({ timeout: 200000 });
  await save("8cpreview");
  await btn("替换底图").click();
  await p.getByRole("button", { name: /保存新修订.*•/ }).click();
  await p.waitForTimeout(3500);
  await save("8csaved");
  await p.reload();
  await p.getByTitle("编辑镜头", { exact: true }).first().click();
  await btn("局部重绘").waitFor();
  await p.waitForTimeout(1500);
  await save("8creloaded");
  await p.getByText("R2 / 2", { exact: true }).first().waitFor();
  console.log("RELOAD", (await p.locator("body").innerText()).slice(-330));
} catch (e) {
  console.log(e.message, (await p.locator("body").innerText()).slice(-550));
  await save("8cerror2");
  process.exitCode = 1;
} finally {
  await b.close();
}
