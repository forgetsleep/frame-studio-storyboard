import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch();
try {
  const p = await b.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 0.7,
  });
  p.setDefaultTimeout(4000);
  p.on("pageerror", (e) => console.log(e.message));
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const docs = () =>
    p.evaluate(() => JSON.parse(localStorage.getItem("huijing2")).docs);
  const send = async (text) => {
    await p.locator(".entry6 textarea").fill(text);
    await p.getByTitle("发送建议").click();
  };
  await p.goto("http://127.0.0.1:5263/#/board/summer?assistant=1");
  await p.locator(".entry6").waitFor();
  await p.screenshot({ path: "/tmp/merge6b.jpg" });
  await click("原有工具");
  await p.getByLabel("作用范围").waitFor();
  await click("对话");
  await send("第 3 镜改成特写，时长 4 秒");
  await click("应用 2 项修改");
  await p.getByText(/已应用 2 项/).waitFor();
  await p.reload();
  await p.locator(".entry6").waitFor();
  const shots = (await docs()).find((a) => a.id === "summer").shots;
  assert.equal(shots[2].sec, 4);
  assert.equal(shots[2].size, "特写");
  assert.equal(shots[1].sec, 2);
  await p.goto("http://127.0.0.1:5263/#/script/story");
  await click("创作助手");
  await send("第 1 行：风吹过海岸。");
  await click("应用 1 项修改");
  await p.getByText(/已应用 1 项/).waitFor();
  assert.ok(
    (await docs())
      .find((a) => a.id === "story")
      .body.startsWith("风吹过海岸。"),
  );
  console.log("PASS");
} finally {
  await b.close();
}
