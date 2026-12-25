import { chromium } from "playwright";
import assert from "node:assert/strict";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const b = await chromium.launch();
const url = "http://127.0.0.1:5269";
async function account(n) {
  const p = await b.newPage({
    baseURL: url,
    viewport: { width: 1380, height: 880 },
    deviceScaleFactor: 0.65,
  });
  p.on("pageerror", (e) => console.log(e.message));
  p.setDefaultTimeout(7000);
  let actor = "",
    space = "";
  async function call(
    path,
    data,
    method = data ? "POST" : "GET",
    expect = 200,
  ) {
    const headers = {};
    if (actor) headers["X-Actor"] = actor;
    if (space) headers["X-Workspace"] = space;
    if (method !== "GET")
      headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
    const r = await p.request.fetch("/api" + path, {
      headers,
      method,
      data,
      timeout: 120000,
    });
    if (!r.ok() && r.status() !== expect)
      throw Error(path + r.status() + (await r.text()).slice(0, 180));
    if (expect !== 200) assert.equal(r.status(), expect);
    return r.json();
  }
  const username = "studio" + n + Date.now(),
    email = username + "@example.org";
  actor = (
    await call("/auth/register", {
      username,
      email,
      displayName: n,
      password: crypto.randomUUID(),
    })
  ).id;
  return {
    p,
    call,
    actor,
    email,
    set: async (id) => {
      space = id;
      await p.addInitScript(
        ([id, actor]) => sessionStorage.setItem("frame-space-" + actor, id),
        [id, actor],
      );
    },
  };
}
const a = await account("seven"),
  { p, call } = a;
const btn = (name) => p.getByRole("button", { name, exact: true });
try {
  await p.goto("/#/0");
  await p.getByLabel("创意对话").waitFor();
  assert.equal(await p.locator(".welcome:visible").count(), 0);
  assert.equal(await p.getByTitle("看板").isVisible(), false);
  assert.equal((await call("/frame/assistant")).model, "qwen3:4b");
  await btn("新建项目").click();
  assert.equal(await p.getByText("所在位置").count(), 0);
  await p.getByPlaceholder("项目名称").fill("晨跑测试");
  await btn("创建项目").click();
  await btn("绘镜助手").click();
  await p
    .getByLabel("创意对话")
    .fill("公园晨跑，日出时主角系鞋带，最后在湖边停下。");
  await p.getByTitle("发送创意").click();
  await btn("创建脚本与分镜").waitFor({ timeout: 110000 });
  await btn("创建脚本与分镜").click();
  await p.waitForURL("**/board/**", { timeout: 20000 });
  await p.getByTitle("绘镜助手").first().waitFor();
  assert.equal(await btn("审阅").count(), 0);
  assert.equal(await p.getByTitle("进入镜头审阅").count(), 0);
  const assistant = p.locator(".side .shotModes");
  await p.getByLabel("引用镜头").selectOption({ index: 1 });
  const selected = await p.getByLabel("引用镜头").inputValue();
  await p.locator(".entry6 textarea").fill("改成特写");
  await assistant.getByText("画面设计").click();
  await p.locator(".focus .shotModes").waitFor();
  assert.equal(
    await p.getByLabel("选择镜头", { exact: true }).inputValue(),
    "1",
  );
  assert.equal(await p.locator(".side .starter").count(), 0);
  await p.locator(".generate .renderAction:enabled").waitFor();
  await p.locator(".generate .switch").first().getByText("风格",{exact:true}).click();
  await p.locator(".looks button").first().click();
  await btn("预览本机调色").click();
  await btn("替换底图").waitFor();
  await p.locator(".pictureChoice").getByText("取消").click();
  await p.locator(".generate .switch").first().getByText("画面",{exact:true}).click();
  console.log("PASS local tone preview");
  await btn("预览构图").click();
  await btn("替换底图").waitFor();
  assert.equal(await p.getByText("画布尚未保存", { exact: true }).count(), 0);
  await p.locator(".pictureChoice").getByText("取消").click();
  await btn("预览构图").click();
  await btn("替换底图").click();
  await p
    .locator(".frameHead .filters")
    .getByText("元素", { exact: true })
    .click();
  assert.equal(await p.locator(".elementShelf .layer").count(), 1);
  await p.locator(".elementPictures button").first().click();
  await btn("添加为新图层").click();
  await p.getByText("画布内容 · 2").waitFor();
  await p.locator(".elementShelf").getByText("撤销").click();
  await p.getByText("画布内容 · 1").waitFor();
  console.log("PASS preview cancel, replace, explicit layer and undo");
  await p.getByText("画布尚未保存", { exact: true }).waitFor();
  p.once("dialog", (d) => d.dismiss());
  await p.locator(".focus .shotModes").getByText("脚本与运镜").click();
  await p.getByText("画布尚未保存", { exact: true }).waitFor();
  p.once("dialog", (d) => d.accept());
  await p.locator(".focus .shotModes").getByText("脚本与运镜").click();
  assert.equal(await p.getByLabel("引用镜头").inputValue(), selected);
  assert.equal(await p.locator(".entry6 textarea").inputValue(), "改成特写");
  assert(
    await p
      .locator(".sendRow")
      .evaluate((row) =>
        [...row.children].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
  );
  console.log("PASS shared selection, draft and button layout");
  let submitted;
  const sample = await p.evaluate(() =>
    document.createElement("canvas").toDataURL(),
  );
  await p.route("**/api/ai/providers", (route) =>
    route.fulfill({
      json: { providers: [{ name: "mock-image", kind: "image" }] },
    }),
  );
  await p.route("**/api/ai/images/generate", (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { images: [sample] } });
  });
  await assistant.getByText("画面设计").click();
  await p
    .locator(".focus")
    .getByLabel("画面提示词", { exact: true })
    .fill("蓝色晨光");
  p.once("dialog", (d) => d.accept());
  await p.route("**/api/ai/images/refine", (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { images: [sample] } });
  });
  await p.getByTitle("从镜头 1 开始", { exact: true }).click();
  const dragAcross = async (loc,from,to) => {
    await loc.scrollIntoViewIfNeeded();
    const rect = await loc.boundingBox();
    await p.mouse.move(rect.x+rect.width*from,rect.y+rect.height*.22);
    await p.mouse.down();
    await p.mouse.move(rect.x+rect.width*to,rect.y+rect.height*.75,{steps:8});
    await p.mouse.up();
  };
  await btn("局部重绘").click();
  await dragAcross(p.locator(".areaDialog .box"),.2,.8);
  await btn("应用选区").click();
  await btn("预览重绘").click();
  await btn("替换底图").waitFor();
  const firstImage = await p
    .locator(".sourcePicker img")
    .first()
    .evaluate(async (img) => {
      const blob = await (await fetch(img.src)).blob();
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      });
    });
  assert.equal(submitted.payload.image === firstImage, true);
  assert.match(submitted.payload.edit,/矩形/);
  await p.locator(".pictureChoice").getByText("取消").click();
  console.log("PASS selected source sent to mock refine");
  p.once("dialog", (d) => d.accept());
  await p.locator(".sourcePicker .emptyFrame").click();
  await btn("生成预览").click();
  await btn("替换底图").click();
  await p.getByText("画布尚未保存", { exact: true }).waitFor();
  assert.equal(submitted.payload.image, undefined);
  assert(submitted.payload.prompt.includes("蓝色晨光"));
  assert.equal(submitted.model, "mock-image");
  p.once("dialog", (d) => d.accept());
  await p.locator(".focus .shotModes").getByText("脚本与运镜").click();
  console.log("PASS mock image submission");
  await p.waitForTimeout(1000);
  await p.reload();
  await p.getByTitle("绘镜助手").first().waitFor();
  await p.waitForFunction(
    () => {
      const pics = [...document.querySelectorAll(".frame .pic img")];
      return pics.length === 6 && pics.every((img) => img.naturalWidth > 0);
    },
    undefined,
    { timeout: 15000 },
  );
  console.log("PASS personal AI create board reload with 6 images");
  await btn("动态预览").click();
  await p.getByLabel("播放预览", {exact:true}).click();
  await p.getByLabel("暂停预览", {exact:true}).click();
  await p.locator(".timeline .moreTime").click();
  await p.getByLabel("镜头秒数").waitFor();
  await p.locator(".timeline .moreTime").click();
  const wav=Buffer.alloc(44+16000*3);
  wav.write("RIFF");wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(wav.length-44,40);
  await p.locator(".mixer input[type=file]").first().setInputFiles({name:"test.wav",mimeType:"audio/wav",buffer:wav});
  const wave=p.locator(".wave").first();
  await wave.waitFor();
  await dragAcross(wave,.3,.8);
  assert(Number(await p.locator(".params input").first().inputValue())>0);
  await dragAcross(wave,.98,.65);
  assert(Number(await p.locator(".params input").nth(2).inputValue())<3);
  await dragAcross(wave,.02,.29);
  assert(Number(await p.locator(".params input").nth(1).inputValue())>0);
  await dragAcross(p.locator(".ticks"),.1,.7);
  console.log("PASS audio move, trim and scrub");
  await p.getByTitle("编辑当前镜头",{exact:true}).click();
  await p.getByTitle("切换镜头缩略图").click();
  await p.getByLabel("编辑第 2 镜",{exact:true}).click();
  await p.locator(".shotRail").waitFor({state:"hidden"});
  assert.equal(await p.getByLabel("选择镜头",{exact:true}).inputValue(),"1");
  await p.getByTitle("锁定当前画面",{exact:true}).click();
  await p.getByTitle("解锁当前画面",{exact:true}).click();
  await p.locator(".shotModes").getByText("元素",{exact:true}).click();
  await p.locator(".elementShelf .layer").first().click();
  await p.getByTitle("裁剪",{exact:true}).click();
  await dragAcross(p.locator(".areaDialog .box"),.1,.9);
  await p.locator(".areaDialog").getByText("取消").click();
  await p.getByTitle("裁剪",{exact:true}).click();
  await dragAcross(p.locator(".areaDialog .box"),.1,.9);
  await btn("应用选区").click();
  await p.getByText("画布尚未保存",{exact:true}).waitFor();
  await p.locator(".elementShelf").getByText("撤销").click();
  await p.getByText("画布尚未保存",{exact:true}).waitFor({state:"hidden"});
  console.log("PASS crop cancel, apply and undo");
  await p.getByTitle("退出聚焦").click();
  console.log("PASS playback, timing, edit, switch and lock");
  const t = await call("/workspaces", {
    name: "7a验收",
    description: "",
    avatar: "",
  });
  await a.set(t.id);
  await p.goto("/#/0");
  await p.reload();
  await p.getByTitle("看板").waitFor();
  await p.getByText("团队工作台", { exact: true }).waitFor();
  await btn("新建项目").click();
  await p.getByPlaceholder("项目名称").fill("团队测试");
  await btn("创建项目").click();
  await btn("新建").click();
  assert.equal(await p.locator(".top .popup button").count(), 2);
  await p.locator(".top .popup button").first().click();
  await p.getByPlaceholder("输入名称").fill("审阅测试");
  await btn("创建分镜").click();
  await btn("审阅").waitFor();
  await p.locator(".frame .pic").first().hover();
  await p.getByTitle("进入镜头审阅").first().click();
  await p.locator(".compose textarea").fill("请调整机位");
  await p.getByTitle("发送评论").click();
  await p.locator(".note-text").filter({ hasText: "请调整机位" }).waitFor();
  await p.getByTitle("收起审阅面板").click();
  await p.locator(".review-side").waitFor({state:"hidden"});
  await p.getByTitle("展开审阅面板").click();
  await p.locator(".note-text").filter({ hasText: "请调整机位" }).waitFor();
  console.log("PASS team board and comment");
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 360));
  throw e;
} finally {
  await b.close();
}
