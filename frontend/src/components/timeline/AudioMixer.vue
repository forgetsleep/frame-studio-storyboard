<script setup lang="ts">
import { watch, ref, onUnmounted, computed } from "vue";
import { Music, Mic, Trash2 } from "lucide-vue-next";
import { useStudio } from "../../store";
import { type Doc, type Track, id } from "../../service";
import { team } from "../../api/spaces";
import { playbackTracks } from "../../services/narration";
import { content } from "../../api/assets";
import { read, notify } from "../../storage/media";
const { doc, current, playing, total, locked } = defineProps<{
  doc: Doc;
  current: number;
  playing: boolean;
  total: number;
  locked: boolean;
}>();
const emit = defineEmits<{ pause: [] }>();
const store = useStudio(),
  busy = ref(false),
  open = ref("");
const players = new Map<string, HTMLAudioElement>();
const tracks = computed(()=>playbackTracks(doc));
let disposed = false;
async function attach(t: Track) {
  try {
    const blob = t.key.startsWith("asset:") ? null : await read(t.key);
    if (disposed || !tracks.value.some((a) => a.id === t.id)) return;
    const audio = new Audio();
    audio.preload = "metadata";
    audio.onerror = () => notify("音频读取失败，请检查登录或素材文件");
    audio.src = blob ? URL.createObjectURL(blob) : content(t.key);
    players.set(t.id, audio);
    sync();
  } catch {
    notify("音频无法读取，请恢复备份");
  }
}
async function add(e: Event, kind: string) {
  const input = e.target as HTMLInputElement,
    f = input.files?.[0];
  if (!f || busy.value || locked) return;
  input.value = "";
  emit("pause");
  busy.value = true;
  try {
    const buffer = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(
      await f.arrayBuffer(),
    );
    const samples = buffer.getChannelData(0);
    const peaks = Array.from({ length: 320 }, (_, i) => {
      let peak = 0;
      for (
        let j = Math.floor((i * samples.length) / 320);
        j < ((i + 1) * samples.length) / 320;
        j++
      )
        peak = Math.max(peak, Math.abs(samples[j]));
      return Math.round(peak * 100);
    });
    const key = await store.upload(f);
    if (!key || disposed || locked) return;
    const t = {
      id: id(),
      key,
      kind,
      name: f.name,
      start: 0,
      trim: 0,
      end: buffer.duration,
      duration: buffer.duration,
      volume: 80,
      mute: false,
      fadeIn: 0,
      fadeOut: 0,
      peaks,
    };
    (doc.tracks ??= []).push(t);
    open.value = t.id;
    store.touch(doc, "添加" + kind);
    return t.id;
  } catch {
    notify("无法解码音频，请尝试 MP3 或 WAV");
  } finally {
    busy.value = false;
  }
}
// 播放头是唯一时钟。跳转、循环和恢复播放时对齐媒体时间。
function sync() {
  for (const t of tracks.value) {
    const audio = players.get(t.id);
    if (!audio) continue;
    const offset = current - t.start,
      remaining = t.end - t.trim - offset;
    if (!playing || offset < 0 || remaining <= 0) {
      if (!audio.paused) audio.pause();
      if (offset >= 0 && remaining > 0 && audio.readyState)
        audio.currentTime = t.trim + offset;
      continue;
    }
    const position = t.trim + offset;
    if (audio.paused || Math.abs(audio.currentTime - position) > 0.09)
      audio.currentTime = position;
    audio.volume = t.mute
      ? 0
      : (t.volume / 100) *
        Math.min(
          1,
          t.fadeIn ? offset / t.fadeIn : 1,
          t.fadeOut ? remaining / t.fadeOut : 1,
        );
    if (audio.paused)
      audio.play().catch((e) => {
        if (e.name !== "AbortError") {
          emit("pause");
          notify("浏览器未能播放音频");
        }
      });
  }
}
watch(() => [current, playing], sync);
watch(
  () => tracks.value,
  () => {
    for (const id of players.keys())
      if (!tracks.value.some((t) => t.id === id)) release(id);
    for (const t of tracks.value) if (!players.has(t.id)) void attach(t);
    sync();
  },
  { deep: true },
);
for (const track of tracks.value) attach(track);
function release(id: string) {
  const a = players.get(id);
  if (a) {
    a.pause();
    if (a.src.startsWith("blob:")) URL.revokeObjectURL(a.src);
    a.removeAttribute("src");
    a.load();
    players.delete(id);
  }
}
function remove(t: Track) {
  if (!confirm("移除此音轨？素材仍保留。")) return;
  release(t.id);
  doc.tracks = doc.tracks.filter((a) => a.id !== t.id);
  store.touch(doc);
}
onUnmounted(() => {
  disposed = true;
  players.forEach((_, k) => release(k));
});
const params = {
  start: "起始位置",
  trim: "裁入",
  end: "裁出",
  volume: "音量 %",
  fadeIn: "淡入",
  fadeOut: "淡出",
};
function set(t: Track, k: keyof typeof params, e: Event) {
  const el = e.target as HTMLInputElement;
  const max =
    k === "volume"
      ? 100
      : k === "trim"
        ? t.end - 0.01
        : k === "start"
          ? Math.max(0, total - 0.05)
          : t.duration;
  t[k] = Math.min(
    max,
    Math.max(k === "end" ? t.trim + 0.01 : 0, Number(el.value) || 0),
  );
  el.value = String(t[k]);
  store.touch(doc);
}
const draft = ref<Pick<Track, "id" | "start" | "trim" | "end">>();
const visible = (t: Track) => (draft.value?.id === t.id ? draft.value : t);
let suppress = "";
function dragClip(e: PointerEvent, t: Track) {
  if (locked || !e.isPrimary || e.button !== 0) return;
  suppress = "";
  const button = e.currentTarget as HTMLElement;
  const edge = (e.target as HTMLElement).dataset.edge;
  const width = button.parentElement!.clientWidth;
  const { start, trim, end, id } = t;
  const clamp = (n: number, min: number, max: number) =>
    Math.min(max, Math.max(min, n));
  const cuts = [0, current, total];
  for (const shot of doc.shots)
    cuts.push((cuts.length === 3 ? 0 : cuts[cuts.length - 1]) + shot.sec);
  button.setPointerCapture(e.pointerId);
  button.onpointermove = (ev) => {
    if (!draft.value && Math.abs(ev.clientX - e.clientX) < 3) return;
    if (!draft.value) emit("pause");
    const origin = edge === "end" ? start + end - trim : start;
    const pos = origin + ((ev.clientX - e.clientX) * total) / width;
    const near = cuts.reduce((a, b) =>
      Math.abs(pos - a) < Math.abs(pos - b) ? a : b,
    );
    const delta =
      (ev.altKey || (Math.abs(pos - near) * width) / total > 6 ? pos : near) -
      origin;
    const change = { start, trim, end, id };
    if (edge === "trim") {
      const amount = clamp(
        delta,
        -Math.min(trim, start),
        Math.min(end - trim - 0.01, total - start - 0.01),
      );
      change.start += amount;
      change.trim += amount;
    } else if (edge === "end")
      change.end = clamp(end + delta, trim + 0.01, t.duration);
    else change.start = clamp(start + delta, 0, Math.max(0, total - 0.05));
    draft.value = change;
  };
  const clear = () => {
    draft.value = undefined;
    button.onpointermove =
      button.onpointerup =
      button.onlostpointercapture =
      button.onpointercancel =
        null;
  };
  button.onpointerup = () => {
    if (draft.value && !locked) {
      suppress = id;
      Object.assign(t, draft.value);
      store.touch(doc, "调整音轨");
      sync();
    }
    clear();
  };
  button.onlostpointercapture = button.onpointercancel = clear;
}
function toggleTrack(t: Track, e: MouseEvent) {
  if (suppress !== t.id || !e.detail)
    open.value = open.value === t.id ? "" : t.id;
  suppress = "";
}
defineExpose({ add });
</script>
<template>
  <section class="mixer">
    <div class="row" v-if="!locked">
      <label v-for="kind in (team ? ['背景音乐','配音'] : ['背景音乐'])" class="upload row soft"
        ><Mic v-if="kind === '配音'" /><Music v-else />{{ kind
        }}<input
          type="file"
          :disabled="busy"
          accept="audio/*,.mp3,.wav"
          @change="add($event, kind)"
      /></label>
      <small>{{
        busy ? "解析波形…" : "拖动波形移动，拖两端裁剪 · 按住 ⌥ 取消吸附"
      }}</small>
    </div>
    <div v-for="(t, index) in doc.tracks" :key="t.id">
      <div class="laneAudio">
        <output v-if="draft?.id === t.id"
          >{{ draft.start.toFixed(2) }} s —
          {{ (draft.start + draft.end - draft.trim).toFixed(2) }} s</output
        >
        <button
          class="wave"
          :title="t.name"
          @pointerdown="dragClip($event, t)"
          :class="{ voice: t.kind === '配音' }"
          :style="{
            marginLeft: (visible(t).start / total) * 100 + '%',
            width: ((visible(t).end - visible(t).trim) / total) * 100 + '%',
            opacity: t.mute ? 0.4 : 1,
          }"
          @click="toggleTrack(t, $event)"
        >
          <svg
            :viewBox="
              [
                (visible(t).trim / t.duration) * 320,
                0,
                ((visible(t).end - visible(t).trim) / t.duration) * 320,
                100,
              ].join(' ')
            "
            preserveAspectRatio="none"
          >
            <path
              v-for="(v, i) in t.peaks"
              :d="'M' + i + ' ' + (50 - v / 2) + 'v' + Math.max(v, 1)"
              stroke="currentColor"
            /></svg
          ><span>{{ t.kind === "配音" ? "旁白" : t.kind }} · {{ t.name }}</span>
          <b v-if="!locked" data-edge="trim" title="裁剪开头" />
          <b v-if="!locked" data-edge="end" title="裁剪结尾" /></button
        ><i :style="{ left: (current / total) * 100 + '%' }" />
      </div>
      <div v-if="open === t.id && !locked" class="row wrap params">
        <label v-for="(name, k) in params"
          >{{ name
          }}<input
            type="number"
            :step="k === 'volume' ? 1 : 0.1"
            :value="+t[k].toFixed(2)"
            @focus="emit('pause')"
            @change="set(t, k, $event)"
        /></label>
        <button
          :disabled="!index"
          @click="
            doc.tracks.splice(index - 1, 0, ...doc.tracks.splice(index, 1))
          "
        >
          上移
        </button>
        <button @click="t.mute = !t.mute">
          {{ t.mute ? "取消静音" : "静音" }}</button
        ><button title="移除音轨" @click="remove(t)"><Trash2 /></button>
      </div>
    </div>
  </section>
</template>
<style scoped>
.mixer {
  margin-top: 6px;
  font-size: 12px;
}
.mixer .upload {
  margin: 0;
  padding: 5px 9px;
  cursor: pointer;
  border-radius: 5px;
}
.laneAudio {
  background: #f7f7f4;
  height: 36px;
  position: relative;
  overflow: hidden;
  margin-top: 4px;
}
.wave b {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 10px;
  background: #23344b45;
  cursor: ew-resize;
  border-inline: 3px solid transparent;
  background-clip: content-box;
}
.wave b:hover {
  background: #313a4c;
}
.wave b[data-edge="trim"] {
  left: 0;
}
.wave b[data-edge="end"] {
  right: 0;
}
.laneAudio output {
  position: absolute;
  z-index: 2;
  top: 5px;
  left: 10px;
  padding: 3px 6px;
  border-radius: 5px;
  background: #222;
  color: white;
  pointer-events: none;
  font-size: 12px;
}
.wave {
  touch-action: none;
  cursor: grab;
  user-select: none;
  position: relative;
  background: #dcebea;
  color: #3b827e;
  height: 100%;
  padding: 0;
  overflow: hidden;
  min-width: 16px;
}
.voice {
  background: #e8e5fa;
  color: #7369ab;
}
.wave svg {
  width: 100%;
  height: 100%;
  opacity: 0.7;
}
.wave span {
  position: absolute;
  left: 4px;
  top: 1px;
  font-size: 10px;
  background: #ffffffb3;
  padding: 0 3px;
}
.laneAudio i {
  position: absolute;
  top: 0;
  height: 100%;
  width: 2px;
  background: black;
  pointer-events: none;
}
.params {
  padding: 6px;
}
.params input {
  display: block;
  width: 66px;
  border: 1px solid var(--line);
  padding: 5px;
}
</style>
