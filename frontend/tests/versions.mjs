import assert from "node:assert/strict";
export async function checkVersions({
  owner: p,
  writer,
  client,
  manual,
  shot,
  team,
  call,
  doc,
  base,
}) {
  p.setDefaultTimeout(7000);
  await p.bringToFront();
  await p.goto(base + "/#/board/" + doc);
  await p.reload();
  const open = async (page) =>
    page
      .locator('button[title="版本"]:visible')
      .first()
      .click({ timeout: 6500 });
  await open(p);
  await p.getByLabel("版本名称").fill("第一轮审阅");
  await p.getByLabel("修改说明").fill("确认海边车站开场");
  await p.getByRole("button", { name: "保存并创建新版" }).click();
  await p.locator(".history-box").waitFor({ state: "hidden" });
  const path = "/frame/workspace?space=" + team;
  const state = await call(p, path);
  const board = state.docs.find((d) => d.id === doc);
  assert.equal(board.version, 2);
  board.shots[0].title = "修改后的开场";
  await call(p, path, state, "PUT");
  await p.reload();
  await open(p);
  await p
    .locator(".shot-copy")
    .first()
    .getByText(/修改后的开场/)
    .waitFor();
  const search = p.getByLabel("搜索历史版本");
  await search.fill("找不到这份");
  await p.getByText("没有匹配的版本").waitFor();
  await search.fill("Julian");
  await p
    .locator(".revisions button")
    .filter({ hasText: "第一轮审阅" })
    .click();
  await search.clear();
  await p.getByText("历史版本 · 只读").waitFor();
  await p.getByText("确认海边车站开场").waitFor();
  assert.match(await p.locator(".shot-copy").first().innerText(), /镜头 1/);
  assert.equal(await p.locator(".summary input,.summary textarea").count(), 0);
  await shot(p, "18-版本历史");
  assert.equal(await client.locator('button[title="版本"]').count(), 0);
  await writer.reload();
  await writer.locator(".docs article").first().click();
  await open(writer);
  await writer
    .locator(".revisions button")
    .filter({ hasText: "第一轮审阅" })
    .click({ timeout: 6000 });
  assert.equal(await writer.locator(".history-box .black").count(), 0);
  if (process.argv.includes("--compare")) {
    await writer.locator(".toggle-compare").click();
    await writer.locator(".compare .field").first().waitFor();
    await p.locator(".revisions button").first().click();
    await p.getByLabel("版本名称").fill("第二轮审阅");
    await p.getByRole("button", { name: "保存并创建新版" }).click();
    await p.locator(".history-box").waitFor({ state: "hidden" });
    await open(p);
    await p.locator(".toggle-compare").click();
    await p.getByText("所比较的字段没有变化").waitFor();
    await p.getByLabel("基准版本").selectOption("1");
    await p.getByLabel("对照版本").selectOption("2");
    const result = p.locator(".compare .field .pair");
    assert.match(
      await result.locator("div").last().innerText(),
      /修改后的开场/,
    );
    await shot(p, "19-历史比较");
    await p.getByTitle("交换版本").click();
    assert.match(
      await result.locator("div").first().innerText(),
      /修改后的开场/,
    );
    await p.getByLabel("只看变化").uncheck();
    assert.equal(await p.locator(".compare article").count(), 3);
    await p.getByLabel("只看变化").check();
    await p.getByTitle("交换版本").click();
    assert.equal(
      (await call(p, path)).docs.find((d) => d.id === doc).version,
      3,
    );
    console.log("对照、交换、筛选、只读比较通过");
  }
  if (!manual) {
    await p.setViewportSize({ width: 390, height: 740 });
    assert(
      await p
        .locator(".history-box")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await p.bringToFront();
  console.log("命名快照、创建人检索、历史内容隔离与权限通过");
}
