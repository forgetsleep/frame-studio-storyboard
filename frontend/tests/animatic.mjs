import assert from "node:assert/strict";
export async function checkAnimatic({
  owner: p,
  manual,
  shot,
  team,
  call,
  doc,
  base,
  feed,
  editor,
}) {
  p.setDefaultTimeout(7000);
  const workspace = "/frame/workspace?space=" + team;
  const frames = async () =>
    (await call(p, workspace)).docs.find((d) => d.id === doc).shots;
  const original = await frames();
  const note = await call(editor, feed, {
    action: "post",
    text: "在这里切到人物近景",
    offset: 1.25,
    shotId: original[1].id,
    team: true,
  });
  await call(editor, feed, {
    action: "post",
    text: "保留半秒环境声",
    offset: 1.25,
    shotId: original[1].id,
    team: true,
  });
  await p.bringToFront();
  await p.goto(base + "/#/board/" + doc);
  await p.reload();
  const focus = p.locator(".focus");
  const click = (name) =>
    focus.getByRole("button", { name, exact: true }).click();
  const title = (name) => focus.getByTitle(name, { exact: true }).click();
  const seconds = focus.getByLabel("镜头秒数");
  const lengths = async () => focus.locator(".track em").allTextContents();
  const saved = () => p.getByText("已保存", { exact: true }).waitFor();
  await p.locator(".openFrame").first().click();
  await p.locator(".drawcontrols .black:enabled").waitFor();
  await click("动态分镜");
  await click("滚动");
  await title("延长半秒");
  assert.deepEqual(await lengths(), ["1 · 3.5s", "2 · 2.5s", "3 · 3s"]);
  await title("撤销时长调整");
  assert.equal(await seconds.inputValue(), "3");
  await title("重做时长调整");
  assert.equal(await seconds.inputValue(), "3.5");
  await seconds.fill("99");
  await seconds.press("Enter");
  assert.equal(await seconds.inputValue(), "5.9");
  await title("撤销时长调整");
  await click("波纹");
  await seconds.fill("4.25");
  await seconds.press("Enter");
  await focus.getByLabel("旁白", { exact: true }).fill("海岸线的第一班列车。");
  await title("收起面板");
  await focus.locator(".cueLane button").first().click();
  const flash = focus.locator(".feedback.flash");
  await flash.waitFor();
  const first = await flash.getAttribute("data-comment");
  assert.equal(await focus.locator(".cueLane button").count(), 1);
  await focus.locator(".cueLane button").click();
  await focus
    .locator('.feedback.flash:not([data-comment="' + first + '"])')
    .waitFor();
  assert.equal(
    await focus.locator('[data-comment="' + note.id + '"]').count(),
    1,
  );
  assert.equal(await focus.getByLabel("选择镜头").inputValue(), "1");
  assert.equal(await focus.getByLabel("播放位置").inputValue(), "5.5");
  await saved();
  const rows = await frames();
  assert.deepEqual(
    rows.map((x) => x.sec),
    [4.25, 2.5, 3],
  );
  assert.equal(rows[0].voice, "海岸线的第一班列车。");
  await shot(p, "16-动态分镜");
  if (!manual) {
    await click("自动配时");
    const modal = focus.getByRole("dialog");
    await modal.getByRole("spinbutton").fill("12");
    await click("平均分配");
    await click("应用并从头播放");
    await title("暂停");
    assert.deepEqual(await lengths(), ["1 · 4s", "2 · 4s", "3 · 4s"]);
    await title("撤销时长调整");
    assert.deepEqual(await lengths(), ["1 · 4.25s", "2 · 2.5s", "3 · 3s"]);
    await click("从头播放");
    await title("暂停");
    assert(Number(await focus.getByLabel("播放位置").inputValue()) < 2);
    await title("播放");
    await title("暂停");
    await focus.locator(".track button").last().click();
    await click("滚动");
    assert(await seconds.isDisabled());
    await focus.locator(".track button").first().click();
    const handle = await focus.locator(".track button b").first().boundingBox();
    await p.mouse.move(handle.x + 3, handle.y + 8);
    await p.mouse.down();
    await p.mouse.move(handle.x + 30, handle.y + 8, { steps: 5 });
    await p.mouse.up();
    assert.notEqual(await seconds.inputValue(), "4.25");
    await title("撤销时长调整");
    assert.equal(await seconds.inputValue(), "4.25");
    for (const width of [1100, 740, 390]) {
      await p.setViewportSize({ width, height: 780 });
      await p.waitForTimeout(200);
      await shot(p, "17-预览-" + width);
      for (const selector of [
        ".animatic",
        ".animatic main",
        ".timeline",
        ".animatic .panel",
      ]) {
        const overflow = await p
          .locator(selector)
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        assert(
          overflow <= 2,
          selector + " overflow " + overflow + " at " + width,
        );
      }
    }
  }
  console.log("滚动、波纹、时间点评论、撤销重做与镜头文本存储通过");
}
