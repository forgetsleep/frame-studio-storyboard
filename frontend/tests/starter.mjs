import assert from "node:assert/strict";
export async function checkStarter({
  owner: p,
  shot,
  team,
  call,
  doc,
  base,
  output,
}) {
  p.setDefaultTimeout(8000);
  const path = "/frame/workspace?space=" + team;
  const state = await call(p, path);
  const original = state.docs.find((d) => d.id === doc);
  const home = base + "/#/project/" + original.parent;
  await p.goto(home);
  await p.reload();
  const button = (name) => p.getByRole("button", { name, exact: true });
  const launch = button("AI 分镜");
  const box = p.getByRole("dialog");
  await launch.click();
  await p.route("http://127.0.0.1:11434/api/tags", (r) =>
    r.fulfill({
      json: { models: [] },
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await shot(p, "29-新手创作");
  await box.getByLabel("想拍什么？").fill("记录独自旅行的一天");
  await button("生成分镜样片").click();
  await box.getByText(/把手机靠在背包/).waitFor();
  assert.equal(await box.locator(".strip img").count(), 6);
  await shot(p, "30-拍摄指导");
  await button("查看第3镜").click();
  await box.getByText(/对准手里的车票/).waitFor();
  await p.setViewportSize({ width: 390, height: 750 });
  assert(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await p.setViewportSize({ width: 1440, height: 900 });
  await button("播放样片").click();
  await button("停止").click();
  await button("修改脚本与镜头").click();
  if (!process.argv.includes("--sample"))
    for (const input of await box.locator(".spec input[type=number]").all())
      await input.fill("0.4");
  await button("查看样片").click();
  const event = p.waitForEvent("download", { timeout: 45000 });
  await button("下载样片").click();
  const download = await event;
  await download.saveAs(output + "/旅行样片.webm");
  const bytes = await (
    await import("node:fs/promises")
  ).readFile(await download.path());
  assert.equal(bytes.subarray(0, 4).toString("hex"), "1a45dfa3");
  assert(bytes.length > 2000);
  const dimensions = await p.evaluate(async (b64) => {
    const player = document.createElement("video");
    player.src = "data:video/webm;base64," + b64;
    player.muted = true;
    await player.play();
    return [player.videoWidth, player.videoHeight];
  }, bytes.toString("base64"));
  assert.deepEqual(dimensions, [1280, 720]);
  const sample = await box.locator("canvas").evaluate((c) => c.toDataURL());
  await button("先试画首镜").click();
  await box
    .getByRole("status")
    .filter({ hasText: /未启用云端绘图|仅系统管理员/ })
    .waitFor();
  await p.route("**/api/ai/providers", (r) =>
    r.fulfill({
      json: { providers: [{ name: "test", kind: "image", references: true }] },
    }),
  );
  let renders = 0;
  await p.route("**/api/ai/images/generate", (r) => {
    const body = r.request().postDataJSON();
    assert(body.confirmed);
    assert(r.request().headers()["x-csrf-token"]);
    assert.equal(body.payload.references.length, renders === 0 ? 0 : 1);
    renders++;
    if (renders === 3)
      return r.fulfill({ status: 429, json: { message: "模拟限流" } });
    return r.fulfill({ json: { images: [sample] } });
  });
  p.once("dialog", (d) => d.accept());
  await button("先试画首镜").click();
  await box.getByText(/首镜已生成/).waitFor();
  assert.equal(renders, 1);
  p.once("dialog", (d) => d.accept());
  await button("AI 补齐画面").click();
  await box.getByText(/已有画面已保留/).waitFor();
  assert.equal(renders, 3);
  p.once("dialog", (d) => d.accept());
  await button("AI 补齐画面").click();
  await box.getByText("已生成整组画面").waitFor();
  assert.equal(renders, 7);
  await p.unroute("**/api/ai/providers");
  await p.unroute("**/api/ai/images/generate");
  await p.reload();
  await launch.click();
  await button("自选风格与参数").click();
  await button("预览离线模板").click();
  await box.getByRole("alert").waitFor();
  await box.getByLabel("想拍什么？").fill("海边咖啡店");
  await button("商业").click();
  await box.getByText("产品广告", { exact: true }).click();
  const prompt = box.getByLabel("创作提示词");
  assert.match(await prompt.inputValue(), /痛点/);
  await prompt.fill("产品特写和自然光");
  await button("自己写").click();
  await prompt.fill("保留现场环境音");
  await box.getByText("产品广告", { exact: true }).click();
  assert.equal(await prompt.inputValue(), "产品特写和自然光");
  await button("全部").click();
  await shot(p, "27-风格选择");
  await p.setViewportSize({ width: 390, height: 760 });
  assert(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await p.setViewportSize({ width: 1440, height: 900 });
  await button("自己写").click();
  await button("预览离线模板").click();
  assert.equal(await box.locator(".shot").count(), 6);
  assert.match(
    await box.getByLabel("脚本 / 旁白").first().inputValue(),
    /海边咖啡店/,
  );
  await button("返回调整").click();
  await button("粘贴脚本").click();
  p.once("dialog", (d) => d.accept());
  await box.getByLabel("已有脚本").fill("推开木门。磨豆声响起。咖啡端上桌。");
  await box.getByLabel("镜头数").fill("3");
  await box.getByLabel("时长（秒）").fill("17");
  await button("预览离线模板").click();
  await box.getByText("3 镜 · 17 秒").waitFor();
  assert.equal((await call(p, path)).docs.length, state.docs.length);
  await box.getByLabel("作品名称").fill("第一杯咖啡");
  await box.getByLabel("脚本 / 旁白").first().fill("清晨，推开木门。");
  await shot(p, "28-拆镜预览");
  await button("创建脚本与分镜").click();
  await p.waitForURL(/board\//);
  await p.reload();
  const updated = await call(p, path);
  assert.equal(updated.docs.length, state.docs.length + 2);
  const board = updated.docs.find((d) => d.name === "第一杯咖啡");
  assert.equal(board.shots.length, 3);
  assert(board.shots.every((s) => s.images[0]?.startsWith("asset:")));
  assert.deepEqual(
    board.shots.map((s) => s.sec),
    [6, 6, 5],
  );
  assert.match(board.shots[0].prompt, /保留现场环境音/);
  const script = updated.docs.find((d) => d.name === "第一杯咖啡 · 脚本");
  assert.equal(script.body, "清晨，推开木门。\n磨豆声响起。\n咖啡端上桌。");
  assert.equal(script.visual.split("\n").length, 3);
  assert.deepEqual(
    updated.docs.find((d) => d.id === doc).shots,
    original.shots,
  );
  await p.goto(home);
  await p.reload();
  await launch.click();
  await button("自选风格与参数").click();
  await box.getByLabel("想拍什么？").fill("日落");
  await box.getByLabel("生成方式").selectOption("1");
  let valid = false;
  await p.route("http://127.0.0.1:11434/api/generate", async (route) => {
    const data = JSON.parse(route.request().postDataJSON().prompt);
    assert.equal(data.source, "日落");
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        response: JSON.stringify({
          shots: valid
            ? Array.from({ length: data.count }, () => ({
                title: "落日",
                desc: "天边霞光",
                voice: "日落了",
                camera: "跟拍",
                size: "远景",
                prompt: "霞光映海",
              }))
            : [],
        }),
      },
    });
  });
  await button("AI 生成分镜").click();
  await box.getByRole("alert").waitFor();
  valid = true;
  await button("AI 生成分镜").click();
  await box.getByLabel("作品名称").waitFor();
  assert.equal(
    await box.getByLabel("脚本 / 旁白").first().inputValue(),
    "日落了",
  );
  await button("关闭创作").click();
  assert.equal((await call(p, path)).docs.length, state.docs.length + 2);
  await p.reload();
  await launch.click();
  await p.route("http://127.0.0.1:11434/api/tags", (r) =>
    r.fulfill({
      json: { models: [{ name: "qwen3:4b" }] },
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await box.getByLabel("想拍什么？").fill("日落");
  await button("生成分镜样片").click();
  await box.getByText("日落了", { exact: true }).waitFor();
  await p.unroute("http://127.0.0.1:11434/api/tags");
  await p.unroute("http://127.0.0.1:11434/api/generate");
  await p.reload();
  await launch.click();
  console.log(
    "PASS 5B guided preview, video decode, mocked image references, automatic local AI, 5A template, custom, script, storage, mobile, mocked Ollama validation",
  );
}
