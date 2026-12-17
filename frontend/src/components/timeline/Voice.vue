<script setup lang="ts">
import { computed, ref, shallowRef, watch, onUnmounted } from "vue";
import { Mic, Play, X, Download } from "lucide-vue-next";
import { type Doc } from "../../service";
import { alignVoice, narration, srt } from "../../composables/timing";
const props = defineProps<{
  doc: Doc;
  index: number;
  playing: boolean;
  current: number;
  locked: boolean;
  upload: (event: Event) => Promise<string | undefined>;
}>();
const emit = defineEmits<{
  pause: [];
  apply: [values: number[]];
  start: [];
  jump: [index: number];
}>();
const modal = ref<HTMLDialogElement>();
const speech = window.speechSynthesis;
const voices = shallowRef<SpeechSynthesisVoice[]>([]);
const choice = ref(""),
  rate = ref(1),
  active = ref(false),
  notice = ref("");
const tracks = computed(
  () => props.doc.tracks?.filter((t) => t.kind === "配音" && !t.mute) ?? [],
);
const selected = ref("");
const recording = computed(() =>
  tracks.value.find((t) => t.id === selected.value),
);
const plan = computed(() =>
  recording.value ? alignVoice(props.doc.shots, recording.value) : null,
);
const script = computed(() => srt(props.doc.shots));
const text = computed(() => narration(props.doc.shots[props.index]));
const voice = computed(() =>
  voices.value.find((v) => v.voiceURI === choice.value),
);
function refresh() {
  voices.value = (speech?.getVoices() || []).filter((v) => v.localService);
  if (!voice.value)
    choice.value =
      (voices.value.find((v) => /^zh/i.test(v.lang)) ?? voices.value[0])
        ?.voiceURI ?? "";
}
refresh();
speech?.addEventListener("voiceschanged", refresh);
let utterance: SpeechSynthesisUtterance | undefined;
function stop() {
  if (utterance) {
    utterance = undefined;
    speech.cancel();
  }
}
function speak(line: string) {
  stop();
  if (!voice.value || !line) return;
  const u = new SpeechSynthesisUtterance(line);
  utterance = u;
  u.voice = voice.value;
  u.lang = voice.value.lang;
  u.rate = rate.value;
  u.onend = () => {
    if (utterance === u) utterance = undefined;
  };
  u.onerror = () => {
    if (utterance === u) {
      utterance = undefined;
      active.value = false;
      notice.value = "本机朗读失败，请换一个声音。";
    }
  };
  speech.speak(u);
}
watch(
  () => [props.index, props.playing, active.value],
  () => {
    stop();
    if (props.playing && active.value) speak(text.value);
  },
);
watch(
  () => props.current,
  (v, old) => {
    if (
      v < old &&
      props.playing &&
      active.value &&
      props.doc.shots.length === 1
    )
      speak(text.value);
  },
);
watch(
  () => tracks.value.length,
  (n) => {
    if (n) active.value = false;
  },
);
onUnmounted(() => {
  stop();
  speech?.removeEventListener("voiceschanged", refresh);
});
function show() {
  emit("pause");
  refresh();
  notice.value = "";
  selected.value = tracks.value[0]?.id || "";
  modal.value?.showModal();
}
function close() {
  stop();
  modal.value?.close();
}
function readAll() {
  close();
  active.value = true;
  emit("start");
}
function apply() {
  if (!plan.value?.values.length) return;
  close();
  active.value = false;
  emit("apply", plan.value.values);
}
const loading = ref(false);
async function uploadFile(event: Event) {
  stop();
  loading.value = true;
  notice.value = "";
  try {
    const id = await props.upload(event);
    if (id) selected.value = id;
    else notice.value = "未能添加配音，请检查文件格式后重试。";
  } finally {
    loading.value = false;
  }
}
function download() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF", script.value], { type: "text/plain;charset=utf-8" }),
  );
  a.download = props.doc.name + ".srt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
</script>
<template>
  <button class="voiceEntry" :aria-pressed="active" @click="show">
    <Mic />旁白与字幕
  </button>
  <dialog ref="modal" aria-label="旁白与字幕" @cancel="stop">
    <header>
      <strong>旁白与字幕</strong
      ><button title="关闭旁白设置" @click="close"><X /></button>
    </header>
    <section v-if="recording && plan">
      <strong>按配音停顿分镜</strong>
      <select v-model="selected" aria-label="配音轨道">
        <option v-for="t in tracks" :key="t.id" :value="t.id">
          {{ t.name }}
        </option>
      </select>
      <p>
        匹配到
        {{ plan.hits }} 个停顿，其余按旁白长度估算。请试听确认，应用后可以撤销。
      </p>
      <div class="cuts">
        <button
          v-for="(v, i) in plan.values"
          :key="doc.shots[i].id"
          @click="
            close();
            emit('jump', i);
          "
        >
          <small>{{ i + 1 }}</small
          ><span>{{
            narration(doc.shots[i]) || doc.shots[i].title || "无旁白"
          }}</span
          >{{ v }} 秒
        </button>
      </div>
      <button v-if="!locked && plan.values.length" class="black" @click="apply">
        <Play />对齐并播放
      </button>
      <p v-else-if="!plan.values.length">
        配音长度超出可分配范围，请检查音轨裁切。
      </p>
    </section>
    <section v-else>
      <label v-if="!locked" class="uploadVoice"
        >{{ loading ? "正在解析波形…" : "上传配音并预览切点"
        }}<input
          type="file"
          accept="audio/*,.wav,.mp3"
          :disabled="loading"
          @change="uploadFile"
      /></label>
      <strong>本机试读</strong>
      <p>第 {{ index + 1 }} 镜 · {{ text || "这一镜没有台词" }}</p>
      <template v-if="voices.length">
        <select aria-label="本机声音" v-model="choice" @change="stop">
          <option v-for="v in voices" :key="v.voiceURI" :value="v.voiceURI">
            {{ v.name }} · {{ v.lang }}
          </option>
        </select>
        <label
          >语速 {{ rate }}×<input
            aria-label="语速"
            type="range"
            min=".6"
            max="1.6"
            step=".1"
            v-model.number="rate"
        /></label>
        <div class="actions">
          <button class="soft" :disabled="!text" @click="speak(text)">
            试听本镜</button
          ><button class="black" :disabled="!script" @click="readAll">
            <Play />从头朗读</button
          ><button
            v-if="active"
            @click="
              active = false;
              stop();
            "
          >
            关闭朗读
          </button>
        </div>
        <p>每镜从句首读起，切镜时停止。试读仅供预览，不会写入音轨。</p>
      </template>
      <p v-else>浏览器没有提供本地声音。可在时间轴下方点「配音」上传录音。</p>
      <p v-if="notice" role="alert">{{ notice }}</p>
    </section>
    <footer>
      <span
        >字幕随镜头时长更新<br /><small
          >屏幕文字优先，其次旁白、对白</small
        ></span
      ><button class="soft" :disabled="!script" @click="download">
        <Download />下载 SRT
      </button>
    </footer>
  </dialog>
</template>
<style scoped>
.uploadVoice {
  position: relative;
  cursor: pointer;
  background: #f4f3ef;
  justify-content: center;
  margin: 0 0 16px;
  padding: 12px;
  border-radius: 8px;
}
.uploadVoice input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.uploadVoice:focus-within {
  outline: 2px solid #4775ae;
}
dialog {
  width: min(460px, 94vw);
  max-height: 88dvh;
  border: 0;
  border-radius: 16px;
  padding: 20px;
  color: #252524;
}
header,
footer,
.actions,
.cuts button,
label {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: space-between;
  flex-wrap: wrap;
}
dialog::backdrop {
  background: #14161366;
}
header {
  font-size: 18px;
}
section {
  border-block: 1px solid #e6e6df;
  margin: 14px 0;
  padding: 18px 0;
}
select {
  width: 100%;
  padding: 9px;
  border: 1px solid #ddd;
  border-radius: 8px;
  background: white;
  margin: 10px 0;
}
p,
small {
  font-size: 13px;
  color: #62655e;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
label input {
  flex: 1;
}
.actions {
  margin-top: 14px;
  justify-content: flex-start;
}
.cuts {
  max-height: 26dvh;
  overflow: auto;
  margin-bottom: 14px;
}
.cuts button {
  width: 100%;
  font-variant-numeric: tabular-nums;
}
.cuts span {
  flex: 1;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  text-align: left;
}
.voiceEntry[aria-pressed="true"] {
  color: #26634a;
  background: #e1f3e9;
}
</style>
