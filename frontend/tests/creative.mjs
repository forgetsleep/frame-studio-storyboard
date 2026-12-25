import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
export function wave() {
  const wav = Buffer.alloc(32044);
  wav.write("RIFF");
  wav.write("WAVEfmt ", 8);
  wav.write("data", 36);
  for (const [i, n] of [
    [4, 32036],
    [16, 16],
    [24, 8000],
    [28, 16000],
    [40, 32000],
  ])
    wav.writeUInt32LE(n, i);
  for (const [i, n] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    wav.writeUInt16LE(n, i);
  for (let i = 0; i < 16000; i++)
    wav.writeInt16LE(Math.round(Math.sin(i / 20) * 1000), 44 + i * 2);
  return wav;
}
export async function creative(browser) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("http://localhost/**", (route) =>
    route.fulfill({
      path:
        "dist-demo/" +
        (new URL(route.request().url()).pathname.slice(1) || "index.html"),
    }),
  );
  await p.goto("http://localhost/");
  const l = (s) => p.locator(s),
    click = (s) => l(s).first().click(),
    title = (t) => click('button[title="' + t + '"]'),
    text = (t) => p.getByText(t, { exact: true }).first().click();
  const snap = async (name) => {
    const { width, height } = p.viewportSize();
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.screenshot({
      path: "proof/creative-" + name + "-" + width + "x" + height + ".png",
    });
  };
  async function create(i, name) {
    await click(".top .relative .black");
    if (i !== 2) await l(".top .popup button").nth(i).click();
    await l(".dialog input").fill(name);
    await click(".dialog .black");
  }
  await create(2, "海边日记");
  await l(".brief").waitFor();
  await create(1, "晴日脚本");
  await l(".paper textarea").fill("清晨出发\n面朝大海");
  await text("转为分镜");
  await title("绘镜助手");
  await l(".assistant textarea").fill("将当前视频压缩到10秒");
  await text("生成建议");
  assert.equal(await l(".data input").first().inputValue(), "3");
  await snap("suggest");
  await click(".assistant .save .black");
  await l(".assistant").waitFor({ state: "hidden" });
  assert.equal(await l(".data input").first().inputValue(), "5");
  await click(".revision button");
  await l(".library input[type=file]").setInputFiles({
    name: "海边.svg",
    mimeType: "image/svg+xml",
    buffer: readFileSync("public/coast/1.svg"),
  });
  await l(".library article").first().dragTo(l(".pic").first());
  await l(".pic img").first().waitFor();
  await snap("assets");
  await p.setViewportSize({ width: 1273, height: 723 });
  await l(".pic").first().dblclick();
  await l(".drawcontrols .black:enabled").waitFor();
  await title("矩形");
  const box = await l(".workspace canvas").boundingBox();
  await p.mouse.move(box.x + 50, box.y + 50);
  await p.mouse.down();
  await p.mouse.move(box.x + 210, box.y + 180, { steps: 8 });
  await p.mouse.up();
  await title("撤销画布");
  await title("重做画布");
  await snap("editor");
  await click(".drawcontrols .black");
  await l(".drawcontrols .black:enabled")
    .filter({ hasText: /^保存新修订$/ })
    .waitFor();
  await title("退出聚焦");
  await text("滑动对比");
  assert.equal(await l(".compare img").count(), 2);
  await snap("revisions");
  await text("动态预览");
  await l(".mixer input[type=file]")
    .first()
    .setInputFiles({ name: "节拍.wav", mimeType: "audio/wav", buffer: wave() });
  await l(".wave").waitFor();
  await title("播放");
  await p.waitForFunction(
    () =>
      Number(document.querySelector(".timeline input[type=range]").value) > 0.2,
  );
  await l(".focus .comment input").fill("节拍");
  await click(".focus .comment button");
  await l(".focus .cue").waitFor();
  await snap("audio");
  await p.setViewportSize({ width: 390, height: 844 });
  await snap("mobile");
  await title("退出聚焦");
  await p.setViewportSize({ width: 1440, height: 900 });
  await title("版本");
  await text("保存并创建新版");
  await l(".history-box").waitFor({ state: "hidden" });
  await title("导出与恢复");
  const dl = p.waitForEvent("download");
  await text("项目备份包");
  const file = await dl;
  await title("导出与恢复");
  await l(".transfer input[type=file]").setInputFiles({
    name: file.suggestedFilename(),
    mimeType: "application/zip",
    buffer: readFileSync(await file.path()),
  });
  await l(".crumb").filter({ hasText: "导入" }).waitFor();
  await click(".docs article:has(.cover img)");
  await l(".frame").first().waitFor();
  await p.reload();
  await p.waitForFunction(
    () => document.querySelector(".pic img")?.naturalWidth > 0,
  );
  await l(".pic").first().dblclick();
  await l(".drawcontrols .black:enabled").waitFor();
  await title("退出聚焦");
  await text("动态预览");
  await l(".focus .cue").waitFor();
  await l(".wave").waitFor();
  await snap("restore");
  assert.deepEqual(errors, []);
  console.log("PASS creative workflow and restored tracks");
  await p.close();
}
