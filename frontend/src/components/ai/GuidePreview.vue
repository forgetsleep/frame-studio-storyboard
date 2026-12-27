<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from "vue";
import { Play, Pause, Download, Sparkles } from "lucide-vue-next";
import type { Shot } from "../../service";
import { guide } from "../../services/guide";
import { listProviders, request } from "../../services/ai";
const props = defineProps<{
  rows: Shot[];
  pictures: string[];
  style: string;
  character: string;
  portrait?: string;
  topic: string;
}>();
const emit = defineEmits<{ picture: [number, string]; busy: [boolean] }>();
const pos = ref(0),
  playing = ref(false),
  recording = ref(false),
  painting = ref(false),
  notice = ref(""),
  elapsed = ref(0),
  canvas = ref<HTMLCanvasElement>();
const current = computed(() => props.rows[pos.value]);
const total = computed(() => props.rows.reduce((n, r) => n + Number(r.sec), 0));
let anim = 0,
  rec: MediaRecorder | undefined,
  control: AbortController | undefined,
  discard = false;
const cache = new Map<string, HTMLImageElement>();
function load(url: string) {
  if (!cache.has(url)) {
    const img = new Image();
    img.src = url;
    cache.set(url, img);
  }
  return cache.get(url)!;
}
function draw() {
  const surface = canvas.value;
  if (!surface) return;
  const ctx = surface.getContext("2d")!,
    img = load(props.pictures[pos.value]);
  if (!img.naturalWidth) {
    img.onload = draw;
    return;
  }
  ctx.fillStyle = "#141b20";
  ctx.fillRect(0, 0, 1280, 720);
  const fit = Math.min(1280 / img.width, 720 / img.height);
  ctx.drawImage(
    img,
    (1280 - img.width * fit) / 2,
    (720 - img.height * fit) / 2,
    img.width * fit,
    img.height * fit,
  );
  const voice = current.value.voice.trim();
  if (!voice) return;
  const pieces = Array.from(voice).reduce((lines, ch, i) => {
    if (!(i % 26)) lines.push("");
    lines[lines.length - 1] += ch;
    return lines;
  }, [] as string[]);
  const text =
    pieces[
      Math.min(pieces.length - 1, Math.floor(elapsed.value * pieces.length))
    ];
  ctx.font = "bold 35px sans-serif";
  ctx.textAlign = "center";
  const width = Math.min(ctx.measureText(text).width, 1170) + 46;
  ctx.fillStyle = "#091018cf";
  ctx.fillRect(640 - width / 2, 607, width, 65);
  ctx.fillStyle = "white";
  ctx.fillText(text, 640, 653, 1170);
}
watch(() => [props.pictures[pos.value], pos.value, current.value.voice], draw, {
  flush: "post",
});
watch(canvas, draw);
function stop() {
  cancelAnimationFrame(anim);
  playing.value = false;
  if (rec?.state === "recording") rec.stop();
}
function seek(i: number) {
  if (recording.value) return;
  stop();
  pos.value = i;
  elapsed.value = 0;
  draw();
}
async function play(exporting = false) {
  if (playing.value) {
    stop();
    return;
  }
  notice.value = "";
  if (props.rows.some((r) => !(r.sec >= 0.1 && r.sec <= 3600))) {
    notice.value = "请先修正镜头时长";
    return;
  }
  playing.value = true;
  discard = false;
  pos.value = 0;
  elapsed.value = 0;
  let stream: MediaStream | undefined;
  try {
    if (exporting) {
      recording.value = true;
      emit("busy", true);
    }
    await Promise.all(props.pictures.map((url) => load(url).decode()));
    if (!playing.value || discard) throw Error("已取消");
    draw();
    if (exporting) {
      if (!window.MediaRecorder || !MediaRecorder.isTypeSupported("video/webm"))
        throw Error("当前浏览器不支持 WebM，请用 Chrome 下载");
      stream = canvas.value!.captureStream(24);
      const output = new MediaRecorder(stream, {
        mimeType: "video/webm",
        videoBitsPerSecond: 2500000,
      });
      rec = output;
      const chunks: Blob[] = [];
      output.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      output.onerror = () => {
        discard = true;
        notice.value = "导出失败，请重试";
        stop();
      };
      output.onstop = () => {
        stream?.getTracks().forEach((t) => t.stop());
        recording.value = false;
        emit("busy", false);
        if (discard) return;
        if (!chunks.length) {
          notice.value = "没有录制到画面，请重试";
          return;
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
        a.download = "分镜初稿.webm";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        notice.value = "已生成无声字幕样片";
      };
      output.start(1000);
    }
    const start = performance.now();
    function tick() {
      let seconds = (performance.now() - start) / 1000,
        i = 0;
      while (i < props.rows.length && seconds >= props.rows[i].sec) {
        seconds -= props.rows[i].sec;
        i++;
      }
      if (i === props.rows.length) {
        stop();
        return;
      }
      pos.value = i;
      elapsed.value = seconds / props.rows[i].sec;
      draw();
      anim = requestAnimationFrame(tick);
    }
    tick();
  } catch (e) {
    stop();
    stream?.getTracks().forEach((t) => t.stop());
    recording.value = false;
    emit("busy", false);
    notice.value = (e as Error).message;
  }
}
function cancel() {
  discard = true;
  control?.abort();
  stop();
}
onUnmounted(cancel);
async function paint(firstOnly: boolean) {
  stop();
  notice.value = "正在检查绘图服务…";
  painting.value = true;
  emit("busy", true);
  control = new AbortController();
  try {
    const service = (await listProviders(control.signal)).find(
      (p) => p.kind === "image",
    );
    if (!service) {
      notice.value = "未配置绘图服务，仍可使用构图示意。";
      return;
    }
    if(props.portrait && service.name !== "本机 SDXL"){
      notice.value="角色参考图仅用于本机绘图，请启动本机 SDXL。";
      return;
    }
    const missing = props.rows
      .map((_, i) => i)
      .filter((i) => !props.rows[i].imageHistory.length);
    const todo = firstOnly ? missing.slice(0, 1) : missing;
    if (!todo.length) return;
    if (
      service.name !== "本机 SDXL" && !window.confirm(
        "将向 " +
          service.name +
          " 发送 " +
          todo.length +
          " 个镜头的描述和角色要求" +
          (service.references && !firstOnly
            ? "，后续镜头还会发送首镜参考图"
            : "") +
          "。可能产生费用，取消后已提交的请求仍可能计费。继续吗？",
      )
    ) {
      notice.value = "";
      return;
    }
    const local = service.name === "本机 SDXL";
    let anchor = props.rows[0].imageHistory.length ? props.pictures[0] : "";
    for (const i of todo) {
      if (control.signal.aborted) return;
      const r = props.rows[i];
      notice.value =
        "正在绘制第 " + (i + 1) + " 镜，共 " + props.rows.length + " 镜";
      const result = await request(
        "images/generate",
        {
          continuity: local ? [props.character,props.style].filter(Boolean).join("，") : undefined,
          framing: local ? r.size : undefined,
          angle: local ? r.angle : undefined,
          prompt: local ? [...new Set([r.desc,r.prompt,r.camera].filter(Boolean))].join("，") : [
            props.topic,
            props.style,
            props.character,
            r.prompt,
            r.desc,
            r.size,
            r.camera,
            "保持主角、服饰与场景连续，无字幕",
          ].join("，"),
          count: 1,
          ratio: "16:9",
          references: local && props.portrait ? [props.portrait] : (local || service.references) && i > 0 && anchor ? [anchor] : [],
        },
        service.name,
        control.signal,
        (v) => {
          const url = (v as { images: string[] }).images?.[0];
          if (!url || !/^data:image\/(png|jpeg|webp);base64,/.test(url))
            throw Error();
          return url;
        },
      );
      await load(result).decode();
      if (control.signal.aborted) return;
      if (i === 0) anchor = result;
      emit("picture", i, result);
      r.imageHistory.push({
        source: service.name,
        at: Date.now(),
        prompt: r.prompt,
      });
    }
    if (firstOnly) {
      seek(todo[0]);
      notice.value = "首镜已生成。确认风格后可继续生成剩余镜头。";
    } else notice.value = "已生成整组画面";
  } catch (e) {
    notice.value = control.signal.aborted
      ? "已停止，完成的画面已保留"
      : (e as Error).message + " 已有画面已保留。";
  } finally {
    painting.value = false;
    emit("busy", false);
  }
}
</script>
<template>
  <div class="guide">
    <div class="screen">
      <canvas
        ref="canvas"
        width="1280"
        height="720"
        aria-label="分镜样片"
      ></canvas>
      <div class="controls">
        <button
          class="black"
          @click="play(false)"
          :disabled="recording || painting"
        >
          <Pause v-if="playing" /><Play v-else />{{
            playing ? "停止" : "播放样片"
          }}
        </button>
        <span>{{ pos + 1 }} / {{ rows.length }} 镜</span>
        <button
          v-if="!recording"
          @click="play(true)"
          :disabled="playing || painting"
        >
          <Download />下载样片
        </button>
        <button v-else @click="cancel">取消导出</button>
      </div>
      <small
        >无声字幕样片 · WebM · {{ total.toFixed(1) }} 秒{{
          recording ? " · 正在录制，请保持页面在前台" : ""
        }}</small
      >
      <div class="strip">
        <button
          v-for="(img, i) in pictures"
          :key="i"
          :aria-pressed="pos === i"
          :aria-label="'查看第' + (i + 1) + '镜'"
          :disabled="recording"
          @click="seek(i)"
        >
          <img :src="img" /><span>{{ i + 1 }}</span>
        </button>
      </div>
    </div>
    <div class="direction">
      <small
        >{{ current.imageHistory.length ? "AI 画面" : "构图示意" }} · 第
        {{ pos + 1 }} 镜 · {{ current.sec }} 秒</small
      >
      <h2>{{ current.title }}</h2>
      <b>拍什么</b>
      <p>{{ current.desc }}</p>
      <b>拿手机怎么拍</b>
      <p>{{ guide(current) }}</p>
      <b>旁白</b>
      <p>{{ current.voice || "这一镜只留现场声。" }}</p>
      <button v-if="painting" @click="cancel">停止绘图</button>
      <div
        v-else-if="rows.some((r) => !r.imageHistory.length)"
        class="render-actions"
      >
        <button
          v-if="!rows[0].imageHistory.length"
          class="black"
          :disabled="recording"
          @click="paint(true)"
        >
          <Sparkles />先试画首镜
        </button>
        <button class="soft" :disabled="recording" @click="paint(false)">
          AI 补齐画面
        </button>
      </div>
      <small role="status">{{
        notice ||
        (rows.every((r) => r.imageHistory.length)
          ? "全部画面已生成。"
          : portrait ? "已选择角色参考，整组沿用同一张图。" : "建议先试画首镜，本机绘图将参考首镜的人物与画风。")
      }}</small>
    </div>
  </div>
</template>
<style scoped>
.guide {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
  gap: 22px;
  margin: 12px 0;
  color: #202621;
}
canvas {
  width: 100%;
  display: block;
  border-radius: 10px;
  background: #17242d;
}
.controls,
.strip {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 10px 0;
  flex-wrap: wrap;
}
.controls button:last-child {
  margin-left: auto;
}
.strip button {
  flex: 1;
  min-width: 65px;
  padding: 2px;
  position: relative;
  border: 2px solid transparent;
}
.strip img {
  display: block;
  width: 100%;
  aspect-ratio: 16/9;
  object-fit: cover;
  border-radius: 4px;
}
.strip span {
  position: absolute;
  bottom: 4px;
  left: 5px;
  border-radius: 4px;
  background: #19232bd9;
  color: white;
  padding: 0 4px;
  font-size: 11px;
}
.strip button[aria-pressed="true"] {
  border-color: #202621;
}
.direction {
  background: #f6f6f1;
  padding: 18px;
  border-radius: 10px;
  overflow-wrap: anywhere;
}
h2 {
  margin: 6px 0 14px;
  font-size: 20px;
}
p {
  margin: 4px 0 14px;
  font-size: 14px;
  line-height: 1.65;
}
small {
  color: #60665f;
  display: block;
  font-size: 12px;
  margin-top: 6px;
}
@media (max-width: 740px) {
  .guide {
    grid-template-columns: 1fr;
  }
  .controls {
    font-size: 12px;
  }
  .strip button {
    min-width: 44px;
  }
}
.render-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
</style>
