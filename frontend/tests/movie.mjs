import { chromium } from "playwright";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://127.0.0.1:5201/#/board/summer?play=1");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("导出视频");
  const modal = p.locator("dialog[open]");
  await p.setViewportSize({ width: 390, height: 760 });
  assert(await modal.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
  await click("导出并下载");
  await click("取消导出");
  await click("取消");
  await p.setViewportSize({ width: 1360, height: 850 });
  const wav = Buffer.alloc(44 + 16000 * 4);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < 32000; i++)
    wav.writeInt16LE(Math.round(5000 * Math.sin(i * 0.25)), 44 + 2 * i);
  await p
    .locator(".mixer input[type=file]")
    .last()
    .setInputFiles({ name: "test.wav", mimeType: "audio/wav", buffer: wav });
  await p.locator(".wave.voice").waitFor();
  await p
    .locator(".mixer input[type=file]")
    .first()
    .setInputFiles({ name: "music.wav", mimeType: "audio/wav", buffer: wav });
  await p.locator(".wave:not(.voice)").waitFor();
  for (const k of ["起始位置", "裁入", "淡入", "淡出"]) {
    const field = p.locator(".params").getByLabel(k, { exact: true });
    await field.fill("1");
    await field.blur();
  }
  await click("导出视频");
  async function exportFile() {
    const pending = p
      .waitForEvent("download", { timeout: 90000 })
      .catch(() => null);
    await click("导出并下载");
    await modal
      .locator("video,[role=alert]")
      .first()
      .waitFor({ timeout: 90000 });
    if (await modal.locator("[role=alert]").count())
      throw Error(await modal.innerText());
    const file = await pending;
    assert(file);
    assert((await stat(await file.path())).size > 10000);
    const video = modal.locator("video");
    await p.waitForFunction(
      () => document.querySelector("dialog[open] video")?.readyState >= 2,
    );
    const result = await video.evaluate(async (v) => {
      const c = document.createElement("canvas");
      c.width = 160;
      c.height = 90;
      const ctx = c.getContext("2d");
      const frame = async (time) => {
        await new Promise((resolve) => {
          v.onseeked = resolve;
          v.currentTime = time;
        });
        ctx.drawImage(v, 0, 0, 160, 90);
        const pixels = ctx.getImageData(0, 0, 160, 90).data;
        return new Set(pixels.filter((_, i) => i % 4 === 0)).size;
      };
      const colors = [await frame(1), await frame(v.duration * 0.65)];
      const data = await (await fetch(v.src)).arrayBuffer();
      const ac = new OfflineAudioContext(2, 1, 48000);
      const audio = await ac.decodeAudioData(data).catch(() => null);
      const peak = (s) =>
        audio
          ? Math.max(
              ...audio.getChannelData(0).slice(s * 48000, s * 48000 + 8000),
            )
          : 0;
      return {
        w: v.videoWidth,
        h: v.videoHeight,
        seconds: v.duration,
        colors,
        sound: peak(0.5),
        overlap: peak(2.2),
        fadeIn: peak(1.35),
        fadeOut: peak(3.6),
        tail: peak(6),
      };
    });
    console.log(file.suggestedFilename(), result);
    assert(result.colors.every((n) => n > 45));
    return result;
  }
  const first = await exportFile();
  assert.equal(first.w, 1280);
  assert(Math.abs(first.seconds - 30) < 0.1);
  assert(first.overlap > first.sound * 1.7);
  assert(first.fadeIn > first.sound && first.fadeIn < first.overlap);
  assert(first.fadeOut > first.sound && first.fadeOut < first.overlap);
  assert(first.sound > 0.04 && first.tail < 0.005);
  await click("调整设置");
  await modal.getByLabel("合成声音", { exact: false }).uncheck();
  await modal.getByLabel("画面字幕").uncheck();
  await modal.getByLabel("文件格式").selectOption({ label: "WebM" });
  await modal.getByLabel("清晰度").selectOption({ label: "1080p · 高清" });
  const second = await exportFile();
  assert.equal(second.w, 1920);
  assert.equal(second.sound, 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
