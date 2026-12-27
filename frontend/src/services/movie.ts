import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  canEncodeVideo,
  canEncodeAudio,
} from "mediabunny";
import { read } from "../storage/media";
import { playbackTracks } from "./narration";
import { cues } from "../composables/timing";
import type { Doc, Track } from "../service";

const hz = 48000,
  fps = 24;
export type Settings = {
  height: number;
  subtitles: boolean;
  audio: boolean;
  format: "auto" | "webm";
};
type Layer = { track: Track; buffer: AudioBuffer };
const coding = { sampleRate: hz, numberOfChannels: 2, bitrate: 160000 };

async function mixTracks(tracks: Track[], signal: AbortSignal) {
  const decoder = new OfflineAudioContext(2, 1, hz);
  const layers: Layer[] = [];
  const cache = new Map<string, AudioBuffer>();
  for (const t of tracks) {
    signal.throwIfAborted();
    try {
      if (!cache.has(t.key))
        cache.set(
          t.key,
          await decoder.decodeAudioData(
            await (await read(t.key)).arrayBuffer(),
          ),
        );
      layers.push({ track: t, buffer: cache.get(t.key)! });
    } catch {
      throw Error("无法读取音轨「" + t.name + "」，请重新上传或取消勾选声音。");
    }
  }
  return layers;
}

// 每次只合成两秒立体声，时间与时间轴的裁切和淡入淡出保持一致。
function block(layers: Layer[], start: number, length: number) {
  const result = new AudioBuffer({
    length,
    sampleRate: hz,
    numberOfChannels: 2,
  });
  for (const { track: t, buffer } of layers) {
    const first = Math.round(t.start * hz) - start;
    const cut = Math.round(t.trim * hz);
    const duration = Math.min(
      Math.round((t.end - t.trim) * hz),
      buffer.length - cut,
    );
    for (let c = 0; c < 2; c++) {
      const out = result.getChannelData(c),
        input = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
      for (
        let j = Math.max(0, first);
        j < Math.min(length, first + duration);
        j++
      ) {
        const k = j - first;
        const gain =
          (t.volume / 100) *
          Math.min(
            1,
            t.fadeIn ? k / hz / t.fadeIn : 1,
            t.fadeOut ? (duration - k) / hz / t.fadeOut : 1,
          );
        out[j] += input[cut + k] * gain;
      }
    }
  }
  for (let c = 0; c < 2; c++) {
    const data = result.getChannelData(c);
    for (let j = 0; j < length; j++)
      data[j] = Math.max(-1, Math.min(1, data[j]));
  }
  return result;
}

function overlay(ctx: CanvasRenderingContext2D, text: string) {
  const { width: w, height: h } = ctx.canvas;
  let size = Math.round(h * 0.045);
  const lines: string[] = [];
  do {
    ctx.font = "600 " + size + "px system-ui, sans-serif";
    lines.length = 0;
    for (const part of text.split("\n")) {
      let line = "";
      for (const ch of part) {
        if (ctx.measureText(line + ch).width > w * 0.86) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
      lines.push(line);
    }
    if (lines.length * size * 1.35 < h * 0.65 || size <= 14) break;
    size -= 2;
  } while (true);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const lh = size * 1.35;
  const y = h * 0.93 - lh * lines.length;
  if (y < 0) throw Error("单镜字幕过长，请拆分文字或关闭字幕。");
  lines.forEach((line, i) => {
    const span = ctx.measureText(line).width + size;
    ctx.fillStyle = "rgba(10,12,14,.78)";
    ctx.fillRect((w - span) / 2, y + i * lh, span, lh + 1);
    ctx.fillStyle = "white";
    ctx.fillText(line, w / 2, y + (i + 0.5) * lh);
  });
}

export async function renderMovie(
  doc: Doc,
  settings: Settings,
  signal: AbortSignal,
  progress: (value: number, status: string) => void,
) {
  if (settings.audio) {
    const short = doc.shots.findIndex(s => s.narration && s.sec + 0.001 < s.narration.duration + 0.1);
    if (short >= 0) throw Error("第 " + (short + 1) + " 镜的旁白长于画面，请打开本镜旁白延长画面后再导出。");
  }
  const height = settings.height,
    width = (height * 16) / 9;
  const total =
    doc.shots.reduce((sum, s) => sum + Math.round(s.sec * 100), 0) / 100;
  if (!total || !Number.isFinite(total)) throw Error("请先设置镜头时长。");
  const tracks = settings.audio
    ? playbackTracks(doc).filter(
        (t) => !t.mute && t.volume > 0 && t.start < total && t.end > t.trim,
      )
    : [];
  const options = {
    width,
    height,
    bitrate: height === 720 ? 3500000 : 6500000,
    frameRate: fps,
  };
  const mp4 =
    settings.format === "auto" &&
    (await canEncodeVideo("avc", options)) &&
    (!tracks.length || (await canEncodeAudio("aac", coding)));
  if (
    !mp4 &&
    (!(await canEncodeVideo("vp9", options)) ||
      (tracks.length && !(await canEncodeAudio("opus", coding))))
  )
    throw Error("当前浏览器缺少视频编码支持，请用桌面版 Chrome 打开。");
  const ext = mp4 ? "mp4" : "webm";
  progress(
    1,
    mp4
      ? "正在准备 MP4"
      : settings.format === "auto"
        ? "当前设备不支持 MP4，将导出 WebM"
        : "正在准备 WebM",
  );
  const layers = await mixTracks(tracks, signal);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const video = new CanvasSource(canvas, {
    codec: mp4 ? "avc" : "vp9",
    bitrate: options.bitrate,
    keyFrameInterval: 2,
  });
  const audio = tracks.length
    ? new AudioBufferSource({
        codec: mp4 ? "aac" : "opus",
        bitrate: coding.bitrate,
      })
    : null;
  const target = new BufferTarget();
  const output = new Output({
    target,
    format: mp4
      ? new Mp4OutputFormat({ fastStart: "in-memory" })
      : new WebMOutputFormat(),
  });
  output.addVideoTrack(video, { frameRate: fps });
  if (audio) output.addAudioTrack(audio);
  const frames = Math.round(total * fps),
    samples = Math.round(total * hz);
  let tick = 0,
    frame = 0,
    sample = 0;
  try {
    signal.throwIfAborted();
    await output.start();
    for (const [i, s] of doc.shots.entries()) {
      signal.throwIfAborted();
      const img = new Image();
      const key = s.images[s.rev];
      if (key) {
        try {
          const url = URL.createObjectURL(await read(key));
          try {
            img.src = url;
            await img.decode();
          } finally {
            URL.revokeObjectURL(url);
          }
        } catch {
          throw Error("第 " + (i + 1) + " 镜的图片读取失败，请重新选择画面。");
        }
      }
      const endTick = tick + Math.round(s.sec * 100);
      const end = Math.round((endTick * fps) / 100);
      const lines = settings.subtitles ? cues(s) : [];
      let previous: string | undefined;
      for (; frame < end; frame++) {
        signal.throwIfAborted();
        const line =
          lines.find((l) => frame < Math.round(((tick + l.end) * fps) / 100))
            ?.line || "";
        if (line !== previous) {
          ctx.fillStyle = "#161718";
          ctx.fillRect(0, 0, width, height);
          if (key) {
            const scale = Math.min(
              width / img.naturalWidth,
              height / img.naturalHeight,
            );
            const w = img.naturalWidth * scale,
              h = img.naturalHeight * scale;
            ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
          } else {
            ctx.fillStyle = "white";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.font = "500 " + height * 0.052 + "px system-ui";
            ctx.fillText(
              s.title || "镜头 " + (i + 1),
              width / 2,
              height / 2,
              width * 0.85,
            );
          }
          if (line) overlay(ctx, line);
          previous = line;
        }
        if (audio && sample < samples && frame * hz >= sample * fps) {
          const count = Math.min(samples - sample, 2 * hz);
          await audio.add(block(layers, sample, count));
          sample += count;
        }
        await video.add(frame / fps, 1 / fps);
        if (frame % 12 === 0) {
          progress(
            2 + Math.floor((96 * frame) / frames),
            ext.toUpperCase() +
              " · 正在合成第 " +
              (i + 1) +
              " / " +
              doc.shots.length +
              " 镜",
          );
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      tick = endTick;
    }
    if (audio && sample < samples)
      await audio.add(block(layers, sample, samples - sample));
    progress(99, "正在封装视频");
    signal.throwIfAborted();
    await output.finalize();
    signal.throwIfAborted();
    return { ext, blob: new Blob([target.buffer!], { type: "video/" + ext }) };
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
}
