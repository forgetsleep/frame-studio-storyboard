import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
// 本机演示环境，无需用户账号。每次都在新的临时浏览器上下文运行。
const b = await chromium.launch();
try {
  const p = await b.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  await p.addInitScript(() => {
    window.spoken = [];
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [
          {
            name: "本地",
            localService: true,
            lang: "zh-CN",
            voiceURI: "local",
          },
          { name: "云端", localService: false, voiceURI: "remote" },
        ],
        addEventListener() {},
        removeEventListener() {},
        speak(u) {
          window.spoken.push(u.text);
        },
        cancel() {},
      },
    });
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
  });
  await p.goto("http://127.0.0.1:5201/#/board/summer?play=1");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("旁白与字幕");
  assert.equal(await p.getByLabel("本机声音").locator("option").count(), 1);
  await click("试听本镜");
  await click("从头朗读");
  await p.waitForFunction(() => window.spoken.length >= 2);
  await p.getByTitle("暂停", { exact: true }).click();
  const data = Buffer.alloc(44 + 16000 * 22);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  for (let i = 0; i < 8000 * 22; i++)
    if (i % 16000 > 2000 && i % 16000 < 14000)
      data.writeInt16LE(Math.round(1500 * Math.sin(i * 0.2)), 44 + 2 * i);
  await click("旁白与字幕");
  await p
    .locator(".uploadVoice input")
    .setInputFiles({ name: "local.wav", mimeType: "audio/wav", buffer: data });
  await p.locator(".wave.voice").waitFor();
  await p.getByText(/匹配到 [1-9]/).waitFor();
  await p.setViewportSize({ width: 390, height: 760 });
  assert(
    await p
      .locator("dialog[open]")
      .evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
  );
  await click("对齐并播放");
  await p.getByTitle("暂停", { exact: true }).click();
  assert.equal(
    Number(await p.getByLabel("播放位置").getAttribute("max")).toFixed(2),
    "22.00",
  );
  await click("旁白与字幕");
  const download = p.waitForEvent("download");
  await click("下载 SRT");
  const srt = await readFile(await (await download).path(), "utf8");
  assert.match(srt, /00:00:22,000/);
  await p.getByTitle("关闭旁白设置").click();
  await p.getByTitle("撤销时长调整").click();
  assert.equal(Number(await p.getByLabel("播放位置").getAttribute("max")), 30);
  assert.deepEqual(errors, []);
  console.log(
    "PASS mock local voice, WAV, silence alignment, mobile, SRT, undo",
  );
} finally {
  await b.close();
}
