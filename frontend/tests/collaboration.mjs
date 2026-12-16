import assert from "node:assert/strict";
export async function checkCollaboration({
  owner,
  editor,
  writer,
  client,
  team,
  doc,
  feed,
  call,
  manual,
  shot,
  base,
  start,
  stop,
}) {
  const path = "/frame/inbox?activity=true&space=" + team;
  const workspace = "/frame/workspace?space=" + team;
  const editorId = (await call(editor, "/auth/me")).id;
  const state = await call(owner, workspace);
  const shotId = state.docs.find((d) => d.id === doc).shots[1].id;
  await owner.locator(".docs article").first().click();
  await owner.getByRole("button", { name: "审阅", exact: true }).click();
  await owner.locator(".open-shot").nth(1).click();
  await owner.getByLabel("提醒成员").selectOption(editorId);
  const text = "请确认第二个镜头的转场";
  await owner.locator(".compose textarea").fill(text);
  await owner.locator(".compose .black").click();
  await owner.getByText(text, { exact: true }).waitFor({ timeout: 5000 });
  const result = await call(editor, path);
  assert.equal(result.inbox.length, 1);
  const n = result.inbox[0];
  assert.equal(n.shotId, shotId);
  assert.equal(n.seen, false);
  assert(result.onlineIds.includes(editorId));
  assert(result.activity.some((i) => i.commentId === n.commentId));
  assert.equal((await call(writer, path)).inbox.length, 0);
  assert.equal((await client.request.get(base + "/api" + path)).status(), 403);
  assert(
    !(await call(client, feed)).comments.some((c) => c.id === n.commentId),
  );
  await editor.bringToFront();
  await editor.goto(base + "/#/2");
  const entry = editor.locator(".team-feed .entry").filter({ hasText: text });
  await entry.waitFor({ timeout: 9000 });
  await shot(editor, "10-提醒");
  await entry.click();
  await editor.locator(".large-view").waitFor({ timeout: 5000 });
  await editor.getByText(text, { exact: true }).waitFor();
  await shot(editor, "11-定位镜头");
  assert((await call(editor, path)).inbox[0].seen);
  await call(editor, feed, {
    action: "post",
    team: true,
    parent: n.commentId,
    shotId,
    text: "已调整转场",
  });
  const notices = await call(owner, path);
  assert.equal(notices.inbox[0].action, "回复了你");
  await owner.bringToFront();
  await owner.goto(base + "/#/2");
  await owner.locator(".team-feed .entry").first().waitFor();
  await owner.getByRole("button", { name: "团队动态", exact: true }).click();
  await owner
    .locator(".team-feed .entry")
    .filter({ hasText: "回复评论" })
    .first()
    .waitFor();
  await shot(owner, "12-动态");
  await owner.getByRole("button", { name: /^未读/ }).click();
  if (!manual) {
    await owner.getByRole("button", { name: "全部标为已读" }).click();
    await owner.getByText("暂无未读提醒").waitFor();
    await call(owner, workspace, state, "PUT");
    const stale = await owner.request.put(base + "/api" + workspace, {
      headers: { "X-CSRF-TOKEN": (await call(owner, "/auth/csrf")).token },
      data: state,
    });
    assert.equal(stale.status(), 409);
    await owner.goto(base + "/#/0");
    await owner.locator(".addFolder").first().click();
    await owner.getByPlaceholder("项目名称").fill("冲突草稿");
    await owner.locator(".dialog .black").click();
    const downloading = owner.waitForEvent("download", { timeout: 8000 });
    await owner.getByText("下载本地草稿").click({ timeout: 6000 });
    const { readFile } = await import("node:fs/promises");
    const backup = JSON.parse(
      await readFile(await (await downloading).path(), "utf8"),
    );
    assert(backup.data.projects.some((p) => p.name === "冲突草稿"));
    assert(
      !(await call(editor, workspace)).projects.some(
        (p) => p.name === "冲突草稿",
      ),
    );
    for (const page of [owner, editor, client, writer])
      await page.goto("about:blank");
    await stop();
    await start();
    await call(owner, "/auth/login", {
      username: "julian",
      password: "isolated-4d1-test",
    });
    assert((await call(owner, path)).inbox[0].seen);
  }
  console.log("定向提醒、权限隔离、定位、回复和动态验证通过");
}
