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
  if (process.argv.includes("--restore")) {
    const button = (name) => p.getByRole("button", { name, exact: true });
    const current = async () =>
      (await call(p, path)).docs.find((d) => d.id === doc);
    await button("返回历史").click();
    const { wave } = await import("./creative.mjs");
    const response = await p.request.post(base + "/api/frame/assets", {
      headers: {
        "X-CSRF-TOKEN": (await call(p, "/auth/csrf")).token,
        "X-Workspace": team,
      },
      multipart: {
        workspaceId: team,
        file: { name: "节拍.wav", mimeType: "audio/wav", buffer: wave() },
      },
    });
    assert(response.ok(), await response.text());
    const audio = await response.json();
    const media = await call(p, path);
    const draft = media.docs.find((d) => d.id === doc);
    media.preferences.catalog ??= {};
    media.preferences.catalog[audio.key] = audio.metadata;
    draft.tracks = [
      {
        id: crypto.randomUUID(),
        key: audio.key,
        name: "节拍",
        kind: "音乐",
        start: 0,
        trim: 0,
        end: 1,
        duration: 1,
        volume: 61,
        mute: false,
        fadeIn: 0,
        fadeOut: 0,
        peaks: [],
      },
    ];
    const oldImage = draft.shots[0].images[0];
    const addedImage = draft.shots[1].images[0];
    draft.shots[0].rev = draft.shots[0].images.push(addedImage) - 1;
    await call(p, path, media, "PUT");
    const feed = "/frame/reviews/" + team + "/" + doc;
    await call(p, feed, {
      action: "post",
      team: true,
      text: "保留节拍",
      shotId: draft.shots[0].id,
      offset: 1,
    });
    await p.reload();
    await open(p);
    await p
      .locator(".revisions button")
      .filter({ hasText: "第一轮审阅" })
      .click();
    const start = () => button("从 v1 恢复为新稿").click();
    await start();
    await p.locator(".restore-check").waitFor();
    await shot(p, "20-确认恢复");
    await button("取消").click();
    assert.equal((await current()).version, 3);
    await start();
    await button("确认恢复").click();
    await button("撤回上次恢复").waitFor();
    const restored = await current();
    assert.equal(restored.version, 5);
    assert.equal(restored.status, "草稿");
    assert.equal(restored.shots[0].title, "镜头 1");
    assert.equal(restored.tracks.length, 0);
    assert.equal(restored.shots[0].images[restored.shots[0].rev], oldImage);
    assert((await call(p, feed)).comments.some((c) => c.text === "保留节拍"));
    await shot(p, "21-恢复成功");
    await p.reload();
    await open(p);
    await button("撤回上次恢复").click();
    assert.match(await p.locator(".restore-check").innerText(), /恢复到 v3/);
    await button("确认恢复").click();
    await p.locator(".receipt").filter({ hasText: "草稿 v7" }).waitFor();
    const undone = await current();
    assert.equal(undone.version, 7);
    assert.equal(undone.tracks[0].volume, 61);
    assert.equal(undone.shots[0].images[undone.shots[0].rev], addedImage);
    const audioRead = await p.request.get(
      base +
        "/api/frame/assets/" +
        audio.key.slice(6) +
        "/content?space=" +
        team,
      { headers: { Range: "bytes=0-15" } },
    );
    assert.equal(audioRead.status(), 206);
    assert((await call(p, feed)).comments.some((c) => c.text === "保留节拍"));
    assert.equal(undone.shots[0].title, "修改后的开场");
    await p
      .locator(".revisions button")
      .filter({ hasText: "第一轮审阅" })
      .click();
    await start();
    if (!manual) {
      await p.setViewportSize({ width: 390, height: 740 });
      await shot(p, "22-窄屏恢复");
      const latest = await call(p, path);
      latest.docs.find((d) => d.id === doc).shots[0].title = "其他页面已更新";
      await call(p, path, latest, "PUT");
      await button("确认恢复").click();
      await p.locator(".history-box [role=alert]").waitFor();
      assert.equal((await current()).shots[0].title, "其他页面已更新");
      assert.equal((await current()).version, 7);
    }
    console.log("取消、恢复、刷新后撤回及版本检查通过");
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
