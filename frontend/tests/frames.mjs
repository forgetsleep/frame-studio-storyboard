import assert from "node:assert/strict";
export async function checkFrames({
  owner: p,
  manual,
  shot,
  team,
  call,
  doc,
  base,
}) {
  p.setDefaultTimeout(6000);
  await p.bringToFront();
  await p.goto(base + "/#/board/" + doc);
  await p.reload();
  const open = async () => {
    await p.locator(".openFrame").first().click();
    await p.locator(".drawcontrols .black:enabled").waitFor();
  };
  await open();
  const click = (t) =>
    p
      .locator(".generate")
      .getByRole("button", { name: t, exact: true })
      .click();
  await click("场景建立");
  await click("＋ 加到提示词");
  await shot(p, "13-画面");
  await click("机位");
  const control = p.locator(".sphere>svg");
  const b = await control.boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.mouse.down();
  await p.mouse.move(
    b.x + b.width * 0.65,
    b.y + b.height / 2 - b.width * 0.15,
    { steps: 8 },
  );
  await p.mouse.up();
  await click("特写");
  await p
    .locator(".caption strong")
    .filter({ hasText: "右前方 · 俯拍" })
    .waitFor();
  await p.getByText("已保存", { exact: true }).waitFor();
  await shot(p, "14-机位");
  await p.getByTitle("下一镜", { exact: true }).click();
  await p
    .locator(".caption strong")
    .filter({ hasText: "正面 · 平视" })
    .waitFor();
  await p.getByTitle("上一镜", { exact: true }).click();
  await p.getByText("已保存", { exact: true }).waitFor();
  const state = await call(p, "/frame/workspace?space=" + team);
  const frame = state.docs.find((d) => d.id === doc).shots[0];
  assert.equal(frame.angle, "右前方 · 俯拍");
  assert.equal(frame.size, "特写");
  assert.match(frame.prompt, /环境/);
  await p.reload();
  await open();
  await click("机位");
  await p
    .locator(".caption strong")
    .filter({ hasText: "右前方 · 俯拍" })
    .waitFor();
  if (!manual) {
    await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await click("复制提示词");
    assert.match(
      await p.evaluate(() => navigator.clipboard.readText()),
      /右前方 · 俯拍/,
    );
    const downloaded = p.waitForEvent("download");
    await p.getByTitle("下载当前修订").click();
    assert.match((await downloaded).suggestedFilename(), /R1/);
    await p.locator(".drawcontrols .black").click();
    await p.getByTitle("上一图片修订").click();
    await p.locator(".revisionBar").filter({ hasText: "R1 / 2" }).waitFor();
    await p.getByTitle("下一图片修订").click();
    await p.locator(".revisionBar").filter({ hasText: "R2 / 2" }).waitFor();
    for (const width of [1040, 740, 390]) {
      await p.setViewportSize({ width, height: 740 });
      await click("机位");
      await p.waitForTimeout(200);
      await shot(p, "15-机位-" + width);
      for (const selector of [
        ".frameStudio",
        ".frameStudio main",
        ".frameStudio .panel",
        ".generate",
      ]) {
        const x = await p
          .locator(selector)
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        assert(x <= 2, selector + " overflow " + x + " at " + width);
      }
    }
    await p.getByTitle("收起面板").click();
    await p.getByTitle("展开面板").click();
  }
  console.log("机位拖动、提示词、镜头隔离和刷新恢复通过");
}
