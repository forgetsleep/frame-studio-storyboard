import assert from "node:assert/strict";
export async function checkShares({
  browser,
  owner: p,
  editor,
  team,
  doc,
  base,
  call,
  manual,
  shot,
}) {
  p.setDefaultTimeout(7500);
  const path = "/frame/workspace?space=" + team;
  const state = await call(p, path);
  const board = state.docs.find((d) => d.id === doc);
  const art = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await art.goto(base + "/coast/0.svg");
  const png = await art.screenshot();
  await art.close();
  const upload = await p.request.post(base + "/api/frame/assets", {
    headers: {
      "X-Workspace": team,
      "X-CSRF-TOKEN": (await call(p, "/auth/csrf")).token,
    },
    multipart: {
      workspaceId: team,
      file: { name: "test.png", mimeType: "image/png", buffer: png },
    },
  });
  assert(upload.ok(), await upload.text());
  const asset = await upload.json();
  state.preferences.catalog ??= {};
  state.preferences.catalog[asset.key] = asset.metadata;
  board.shots[0].images.push(asset.key);
  board.shots[0].rev = 1;
  board.shots[0].prompt = "隐藏提示词";
  board.shots[0].dialogue = "隐藏台词";
  await call(p, path, state, "PUT");
  const root = "/frame/documents/" + doc;
  await call(p, root + "/versions?space=" + team, {
    workspaceId: team,
    revision: (await call(p, path)).revision,
    name: "客户初审",
  });
  const next = await call(p, path);
  next.docs.find((d) => d.id === doc).shots[0].title = "内部后续草稿";
  await call(p, path, next, "PUT");
  await p.goto(base + "/#/board/" + doc + "?review=1");
  await p.reload();
  await p.getByRole("button", { name: "分享设置" }).click();
  const panel = p.locator(".share-links");
  await panel.getByPlaceholder("例如，客户初审").fill("客户 A");
  await panel.locator("input[type=password]").fill("example-4F-test");
  for (const label of ["评论", "审批", "下载镜头表"])
    await panel.getByLabel(label, { exact: true }).check();
  await panel.getByText("创建审阅链接").click();
  const href = await panel.getByLabel("免登录链接").inputValue();
  assert.equal(
    await panel.getByText("客户视角预览").getAttribute("href"),
    href,
  );
  const toggle = async (name) => {
    await panel.getByRole("switch", { name, exact: true }).click();
    await panel.getByText("设置已保存", { exact: true }).waitFor();
  };
  const dark = panel.getByRole("switch", { name: "深色模式" });
  await toggle("深色模式");
  await dark.evaluate((el) => el.blur());
  assert.notEqual(
    await dark.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(24, 24, 24)",
  );
  await toggle("允许在历史版本评论");
  await toggle("以网格展示");
  await toggle("允许动态分镜播放");
  await panel.getByLabel("字数统计").selectOption("title");
  await panel.getByText("设置已保存", { exact: true }).waitFor();
  await shot(p, "23-分享设置");
  const guest = await browser.newPage({
    viewport: { width: 1100, height: 800 },
  });
  guest.setDefaultTimeout(6500);
  await guest.goto(href);
  const pwd = guest.getByLabel("访问密码");
  await pwd.fill("wrong-password");
  await guest.getByText("打开分镜").click();
  await guest.waitForLoadState("networkidle");
  assert.equal(await guest.locator("article").count(), 0);
  await pwd.fill("example-4F-test");
  await guest.getByText("打开分镜").click();
  await guest.locator("article img[src^=blob]").waitFor();
  assert.equal(await guest.locator("article").count(), 3);
  assert.doesNotMatch(
    await guest.locator("body").innerText(),
    /内部后续草稿|隐藏台词|隐藏提示词|内部初剪/,
  );
  await guest.waitForFunction(() =>
    Array.from(document.images).every((i) => i.naturalWidth > 0),
  );
  await guest.locator(".guest.night .single").waitFor();
  assert.equal(await guest.locator("article:visible").count(), 1);
  await guest.getByTitle("下一镜头").click();
  await guest.getByText("2 / 3").waitFor();
  await guest.getByText("播放分镜").click();
  await guest.getByText("暂停").click();
  assert.match(await guest.locator(".intro").innerText(), /\d+ 字/);
  await shot(guest, "24-访客审阅");
  await guest.getByLabel("访客姓名").fill("客户甲");
  await guest.getByLabel("反馈内容").fill("保留海浪声");
  await guest.getByText("发送评论").click();
  await guest.getByText("反馈已提交给项目负责人").waitFor();
  await guest.getByText("全部镜头").click();
  await guest.locator("article").nth(1).locator(".bubble").waitFor();
  await guest.locator(".locate").click();
  await guest.getByText("2 / 3").waitFor();
  await guest.getByText("回复", { exact: true }).click();
  await guest.getByLabel("反馈内容").fill("也请保留风声");
  await guest.getByText("发送评论").click();
  await guest.locator(".child").getByText("也请保留风声").waitFor();
  await shot(guest, "26-镜头讨论");
  const file = guest.waitForEvent("download");
  await guest.getByText("下载镜头表").click();
  assert.match((await file).suggestedFilename(), /v1/);
  await guest.getByLabel("访客姓名").fill("客户甲");
  await guest.getByLabel("反馈内容").fill("开场通过");
  guest.once("dialog", (d) => d.accept());
  await guest.getByText("通过此版").click();
  await guest.getByText("反馈已提交给项目负责人").waitFor();
  await panel.getByTitle("刷新链接与反馈").click();
  await panel.locator(".responses summary").click();
  await panel.getByText(/开场通过/).waitFor();
  const topic = panel.locator(".event").filter({ hasText: "定位镜头" });
  await topic.getByText("保留海浪声").waitFor();
  await topic.getByText("回复", { exact: true }).click();
  await topic.locator("input").fill("已记录声音建议");
  await topic.getByText("发送回复").click();
  await panel.getByText("已记录声音建议", { exact: true }).waitFor();
  await guest.goto("about:blank");
  await guest.goto(await topic.locator("a").getAttribute("href"));
  await guest.getByText("2 / 3").waitFor();
  await guest.getByText("已记录声音建议").waitFor();
  await topic.getByText("解决", { exact: true }).click();
  await panel.getByRole("button", { name: "重新打开", exact: true }).waitFor();
  const postDiscussion = async (data, status) => {
    const response = await guest.request.post(base + "/api/guest/board", {
      headers: { "X-CSRF-TOKEN": (await call(guest, "/auth/csrf")).token },
      data: {
        ticket: href.split("/").pop(),
        action: "discussion",
        version: 1,
        guestName: "测试访客",
        message: "整版节奏合适",
        ...data,
      },
    });
    assert.equal(response.status(), status);
  };
  await toggle("隐藏已解决的讨论");
  await guest.reload();
  await guest.getByText("发送评论").waitFor();
  assert.equal(await guest.locator(".thread").count(), 0);
  await panel.getByRole("button", { name: "重新打开", exact: true }).click();
  await topic.getByText("解决", { exact: true }).waitFor();
  await toggle("允许在历史版本评论");
  await guest.reload();
  await guest.getByText("历史版本已关闭评论").waitFor();
  await postDiscussion({}, 403);
  await guest.getByText("已记录声音建议").waitFor();
  assert.equal(await guest.getByText("发送评论").count(), 0);
  await toggle("允许在历史版本评论");
  await toggle("允许整份分镜评论");
  await postDiscussion({}, 403);
  await postDiscussion({ shotKey: "unknown" }, 409);
  await toggle("允许整份分镜评论");
  await postDiscussion({}, 200);
  await guest.reload();
  await guest.getByText("全部镜头").click();
  await guest.getByText("整版节奏合适").waitFor();
  await guest.setViewportSize({ width: 390, height: 700 });
  assert(
    await guest
      .locator(".guest")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await guest.setViewportSize({ width: 1100, height: 800 });
  const links = root + "/links?space=" + team;
  const unauthorized = await editor.request.get(base + "/api" + links);
  assert.equal(unauthorized.status(), 403);
  await call(p, links, { label: "客户 B", days: 1 });
  const records = await call(p, links);
  const live = records.find((r) => r.label === "客户 B");
  assert.equal(live.responses.length, 0);
  assert.equal(live.appearance.dark, false);
  await toggle("允许评论");
  await guest.reload();
  await guest.getByText("通过此版").waitFor();
  assert.equal(await guest.getByText("发送评论").count(), 0);
  await toggle("允许评论");
  await guest.reload();
  await guest.getByText("发送评论").waitFor();
  const viewer = await browser.newPage({
    viewport: { width: 390, height: 700 },
  });
  viewer.setDefaultTimeout(7500);
  await viewer.goto(base + "/#/guest/" + live.ticket);
  await viewer.getByText(/内部后续草稿/).waitFor();
  assert.equal(await viewer.locator(".reply").count(), 0);
  assert(
    await viewer
      .locator(".guest")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await viewer.locator("article img[src^=blob]").waitFor();
  await shot(viewer, "25-手机只读");
  for (const action of ["approve", "download", "comment"]) {
    const r = await viewer.request.post(base + "/api/guest/board", {
      headers: { "X-CSRF-TOKEN": (await call(viewer, "/auth/csrf")).token },
      data: {
        ticket: live.ticket,
        version: 2,
        action,
        guestName: "客户",
        message: "test",
      },
    });
    assert.equal(r.status(), 403);
  }
  if (!manual) {
    await panel.getByTitle("刷新链接与反馈").click();
    const choice = panel.getByLabel("选择客户链接");
    await choice.selectOption(live.id);
    assert.equal(await dark.getAttribute("aria-checked"), "false");
    await choice.selectOption(records.find((r) => r.label === "客户 A").id);
    assert.equal(await dark.getAttribute("aria-checked"), "true");
    await panel.getByText("修改", { exact: true }).click();
    await panel
      .getByPlaceholder("新密码，至少 8 个字符")
      .fill("rotated-test-pass");
    await panel.getByText("保存密码").click();
    await panel.getByText("设置已保存", { exact: true }).waitFor();
    await guest.reload();
    await pwd.waitFor();
    await pwd.fill("rotated-test-pass");
    await guest.getByText("打开分镜").click();
    await guest.getByText("发送评论").waitFor();
  }
  await p.getByRole("button", { name: "活动", exact: true }).click();
  await p
    .locator(".client-events")
    .getByText("已记录声音建议", { exact: true })
    .waitFor();
  await p
    .locator(".client-events")
    .getByText("整版节奏合适", { exact: true })
    .waitFor();
  await p.getByRole("button", { name: "分享设置", exact: true }).click();
  await panel
    .getByLabel("选择客户链接")
    .selectOption(records.find((r) => r.label === "客户 A").id);
  if (manual) {
    await panel.getByTitle("刷新链接与反馈").click();
    await panel.getByLabel("选择客户链接").waitFor();
    await p.bringToFront();
  }
  if (!manual) {
    p.once("dialog", (d) => d.accept());
    await panel.getByText("撤销链接", { exact: true }).first().click();
    await panel.getByText("链接已撤销").waitFor();
    await guest.reload();
    await guest.getByText("暂时无法访问").waitFor();
    assert.equal(await guest.locator("article").count(), 0);
  }
  console.log("分享密码、固定版、当前稿、图片、反馈、权限隔离及链接检查通过");
}
