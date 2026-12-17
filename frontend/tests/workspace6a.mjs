import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 820 } });
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const title = (name) => p.getByTitle(name, { exact: true }).first().click();
  await p.goto("http://127.0.0.1:5201/#/0");
  await p.getByText("一句话生成分镜").click();
  await p.getByLabel("想拍什么？").waitFor();
  await click("关闭创作");
  await p.getByText("预览动态分镜").click();
  await title("退出聚焦");
  await p.locator(".frames .frame").first().waitFor();
  for (const width of [1280, 920, 740, 560, 390]) {
    await p.setViewportSize({ width, height: 810 });
    for (const selector of [
      ".board header",
      ".tools",
      ".canvas",
      ".frames .revision",
    ]) {
      const d = await p
        .locator(selector)
        .first()
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      assert(d <= 2, width + " " + selector + " overflow " + d);
    }
    await title("显示选项");
    await click("只看画面");
    assert.equal(await p.locator(".frames .data").count(), 0);
    await click("全部展开");
    await p.keyboard.press("Escape");
  }
  await p.setViewportSize({ width: 1280, height: 820 });
  await p.locator(".quickDesign").first().click();
  await p.getByText("画面设计", { exact: true }).first().waitFor();
  await title("退出聚焦");
  await click("选择");
  await click("选择镜头 1");
  await click("全选");
  await p.getByText("删除 11", { exact: true }).waitFor();
  await click("取消选择");
  await click("查看 1 条评论");
  await p
    .locator(".feedback")
    .filter({ hasText: "保留开场的海浪声" })
    .waitFor();
  await click("编辑");
  await title("分享设置");
  await p
    .locator(".review-tabs .current")
    .filter({ hasText: "分享设置" })
    .waitFor();
  await click("编辑");
  await title("导出与恢复");
  await click("导出动态分镜视频");
  await click("导出并下载").catch(() => {
    throw new Error("导出入口不可用");
  });
  await click("取消导出");
  await click("取消");
  assert.deepEqual(errors, []);
  console.log(
    "PASS home, storyboard, grid options, selection, review, export and responsive layout",
  );
} finally {
  await b.close();
}
