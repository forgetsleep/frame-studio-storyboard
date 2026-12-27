import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch();
try {
  const p = await b.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 0.65,
  });
  p.setDefaultTimeout(4500);
  p.on("pageerror", (e) => console.log(e.message));
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  for (const port of [5263, 5264]) {
    await p.goto("http://127.0.0.1:" + port + "/#/0");
    await p.locator(port === 5263 ? ".idea6" : ".team6").waitFor();
    await p.screenshot({ path: "/tmp/start" + port + ".jpg" });
  }
  await click("团队管理");
  await p.getByPlaceholder("成员姓名").fill("小陈");
  await click("添加成员");
  await click("返回分工");
  const owner = p.getByLabel("下一站，夏天负责人");
  await owner.selectOption({ label: "小陈 · 剪辑师" });
  await p.getByLabel("下一站，夏天截止日").fill("2024-01-01");
  await p.reload();
  assert.equal(
    await owner.locator("option:checked").innerText(),
    "小陈 · 剪辑师",
  );
  await click("已逾期 1");
  assert.equal(await p.locator(".sheet .line:not(.head)").count(), 1);
  await p.goto("http://127.0.0.1:5263/#/0");
  await click("一个人的海边旅行");
  await p.getByLabel("创意对话").fill("调整到 45 秒，8 个镜头");
  await click("发送创意");
  await p.locator("summary").filter({ hasText: "8 镜 · 45 秒" }).waitFor();
  await click("创建脚本与分镜");
  await p.locator(".frames .frame").first().waitFor();
  const doc = await p.evaluate(() => JSON.parse(localStorage.huijing2).docs[0]);
  assert.equal(doc.shots.length, 8);
  assert.equal(
    doc.shots.reduce((sum, s) => sum + s.sec, 0),
    45,
  );
  assert.ok(doc.shots.every((s) => s.images.length));
  console.log("PASS");
} finally {
  await b.close();
}
