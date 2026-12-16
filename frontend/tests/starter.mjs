import assert from "node:assert/strict";
export async function checkStarter({ owner: p, shot, team, call, doc, base }) {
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
  await p.unroute("http://127.0.0.1:11434/api/generate");
  await p.reload();
  await launch.click();
  console.log(
    "PASS 5A template, custom, script, storage, mobile, mocked Ollama validation",
  );
}
