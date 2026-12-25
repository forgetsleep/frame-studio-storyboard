import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 0.75,
  });
  page.setDefaultTimeout(3500);
  page.on("pageerror", console.error);
  await page.goto("http://127.0.0.1:5262/");
  const click = (t) => page.getByText(t, { exact: true }).first().click();
  const state = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("huijing.6b.v1"))[0]);
  await page.locator("article").first().waitFor();
  await page.screenshot({ path: "/tmp/6b.jpg" });
  await page.locator(".art").nth(2).click();
  await click("改成特写");
  await click("应用修改");
  assert.equal((await state()).shots[2].size, "特写");
  await page.reload();
  await click("历史");
  await click("恢复此版");
  assert.equal((await state()).shots[2].size, "中景");
  await click("新建创作");
  await page.locator("textarea").fill("校园午后");
  await click("开始创作");
  await page.locator(".desc").first().click();
  await page.locator(".modal textarea").fill("一个人走在大学校园里。");
  await click("保存修改");
  await click("确认剧本，生成分镜");
  assert.equal((await state()).shots[0].desc, "一个人走在大学校园里。");
  await click("添加镜头");
  await page.keyboard.press("Escape");
  assert.equal((await state()).shots.length, 6);
  await click("预演");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".art").first().click();
  await page.locator(".floating").click();
  await click("改为 3 秒");
  await click("应用修改");
  assert.equal((await state()).shots[0].sec, 3);
  console.log(
    "PASS",
    await page.evaluate(() => document.documentElement.scrollWidth),
  );
} finally {
  await browser.close();
}
