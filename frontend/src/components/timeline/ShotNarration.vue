<script setup lang="ts">
import { ref, computed, onUnmounted } from "vue";
import { Mic, Square, X } from "lucide-vue-next";
import type { Doc, Shot } from "../../service";
import { useStudio } from "../../store";
import { demo } from "../../api/client";
import { content } from "../../api/assets";
import { src } from "../../storage/media";
import { narrationLength } from "../../services/narration";
const props = defineProps<{ doc: Doc; shot: Shot; locked: boolean; label?: string }>();
const emit = defineEmits<{ pause: [] }>();
const store = useStudio();
const modal = ref<HTMLDialogElement>();
const recording = ref(false), processing = ref(false), saving = ref(false);
const pendingSave = ref(false);
const seconds = ref(0), error = ref(""), notice = ref("");
const text = ref(""), syncCaptions = ref(true);
const candidate = ref<Blob>(), candidateUrl = ref(""), duration = ref(0);
const savedUrl = computed(() => props.shot.narration?.key ?
  (demo ? src(props.shot.narration.key) : content(props.shot.narration.key)) : "");
let recorder: MediaRecorder | undefined, stream: MediaStream | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let disposed = false, base = "", captureTicket = 0;
function release() {
  clearInterval(timer);
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
}
function discardCandidate() {
  if (candidateUrl.value) URL.revokeObjectURL(candidateUrl.value);
  candidateUrl.value = "";
  candidate.value = undefined;
  duration.value = 0;
}
function show() {
  emit("pause");
  base = JSON.stringify(props.shot.narration);
  text.value = props.shot.voice || props.shot.dialogue || "";
  syncCaptions.value = !props.shot.sub || props.shot.sub === text.value;
  error.value = pendingSave.value ? "旁白保存尚未确认，请重试保存。" : "";
  notice.value="";
  modal.value?.showModal();
}
async function start() {
  if (recording.value || processing.value || saving.value || props.locked) return;
  error.value = notice.value = "";
  modal.value?.querySelectorAll("audio").forEach(audio => audio.pause());
  recorder = undefined;
  const ticket = ++captureTicket;
  processing.value = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined")
      throw Error("当前浏览器不支持录音，请使用桌面版 Chrome，并通过本机地址或 HTTPS 打开。");
    const captured = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (disposed || ticket !== captureTicket || props.locked) {
      captured.getTracks().forEach(t => t.stop());
      return;
    }
    stream = captured;
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]
      .find(type => MediaRecorder.isTypeSupported(type));
    recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onerror = () => {
      if(disposed || ticket !== captureTicket)return;
      ++captureTicket;
      recording.value = processing.value = false;
      release();
      error.value = "录音设备发生错误，请检查麦克风后重试。";
    };
    recorder.onstop = async () => {
      if (disposed || ticket !== captureTicket) return;
      recording.value = false;
      release();
      processing.value = true;
      try {
        const blob = new Blob(chunks, { type: recorder?.mimeType.split(";")[0] || "audio/webm" });
        const decoder = new OfflineAudioContext(1, 1, 48000);
        const buffer = await decoder.decodeAudioData(await blob.arrayBuffer());
        if (!Number.isFinite(buffer.duration) || buffer.duration < 0.2 || buffer.duration > 125)
          throw Error("录音时长无效，请录制 0.2 秒至 2 分钟的旁白。");
        if (disposed || ticket !== captureTicket) return;
        discardCandidate();
        candidate.value = blob;
        candidateUrl.value = URL.createObjectURL(blob);
        duration.value = buffer.duration;
      } catch (e) { if (!disposed) error.value = (e as Error).message; }
      finally { if (!disposed) processing.value = false; }
    };
    seconds.value = 0;
    const began = performance.now();
    recorder.start(250);
    recording.value = true;
    timer = setInterval(() => {
      seconds.value = Math.floor((performance.now() - began) / 1000);
      if (seconds.value >= 120) stop();
    }, 200);
  } catch (e) {
    release();
    if (!disposed) error.value = (e as DOMException).name === "NotAllowedError" ?
      "麦克风权限未开启，请在浏览器地址栏和系统设置中允许录音。" : (e as Error).message;
  } finally { if (!disposed) processing.value = false; }
}
function stop() {
  if (recorder?.state === "recording") {
    processing.value = true;
    recorder.stop();
  }
}
function close() {
  if (recording.value || saving.value || (processing.value && recorder)) return;
  ++captureTicket;
  processing.value = false;
  if (candidate.value && !confirm("放弃这次尚未使用的录音？")) return;
  discardCandidate();
  modal.value?.querySelectorAll("audio").forEach(audio => audio.pause());
  modal.value?.close();
}
async function useRecording() {
  if (!candidate.value || saving.value || props.locked) return;
  if (JSON.stringify(props.shot.narration) !== base) {
    error.value = "该镜头的旁白已变化，请关闭后重新核对。";
    return;
  }
  saving.value = true;
  error.value = "";
  let applied = false;
  try {
    const type = candidate.value.type, suffix = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    const key = await store.upload(new File([candidate.value], (props.shot.title || "镜头") + "-旁白." + suffix, { type }));
    if (!key) throw Error("录音保存失败，请重试。");
    if (disposed || props.locked || !props.doc.shots.includes(props.shot) || JSON.stringify(props.shot.narration) !== base)
      throw Error("镜头已变化，本次录音文件已保留在素材库，请重新核对。");
    store.d.catalog[key].origin = {projectId:props.doc.parent,documentId:props.doc.id,shotId:props.shot.id,shotLabel:props.shot.title};
    props.shot.narration = { key, duration: duration.value, text: text.value, recordedAt: Date.now() };
    props.shot.voice = text.value;
    if (syncCaptions.value) props.shot.sub = text.value;
    props.shot.sec = Math.max(props.shot.sec, narrationLength(duration.value));
    base = JSON.stringify(props.shot.narration);
    applied = true;
    pendingSave.value = true;
    store.touch(props.doc, "保存镜头旁白");
    await store.saveNow();
    pendingSave.value = false;
    if (disposed) return;
    discardCandidate();
    notice.value = "旁白已保存，镜头时长已适配。";
  } catch (e) { if (!disposed) {if(applied)discardCandidate();error.value = (e as Error).message;} }
  finally { if (!disposed) saving.value = false; }
}
async function retrySave() {
  if(saving.value)return;
  saving.value=true;
  try {
    await store.saveNow();
    pendingSave.value=false;
    error.value="";
    notice.value="旁白已保存，镜头时长已适配。";
  } catch(e) {error.value=(e as Error).message;}
  finally {saving.value=false;}
}
async function extend() {
  if (!props.shot.narration || props.locked) return;
  props.shot.sec = Math.max(props.shot.sec, narrationLength(props.shot.narration.duration));
  store.touch(props.doc, "适配旁白时长");
  try { await store.saveNow(); } catch (e) { error.value = (e as Error).message; }
}
onUnmounted(() => {
  disposed = true;
  ++captureTicket;
  if (recorder?.state === "recording") recorder.stop();
  release();
  discardCandidate();
});
</script>
<template>
  <button class="narrationEntry" @click.stop="show"><Mic/>{{label || '旁白'}}<small v-if="shot.narration" :class="{needsTime:shot.sec < narrationLength(shot.narration.duration)}">{{shot.sec < narrationLength(shot.narration.duration) ? "需延长画面" : shot.narration.duration.toFixed(1)+" 秒"}}</small></button>
  <dialog ref="modal" class="narrationDialog" aria-label="镜头旁白" @cancel.prevent="close">
    <header><strong>{{shot.title || '当前镜头'}} · 旁白</strong><button title="关闭旁白" :disabled="recording || processing || saving" @click="close"><X/></button></header>
    <p>按这段文字录制，确认使用后会自动适配画面时长。录音暂不自动识别文字。</p>
    <textarea v-model="text" aria-label="录音提词与旁白" rows="3" maxlength="4000" :readonly="locked || saving" placeholder="填写旁白作为提词，也可以先录音后填写字幕。"/>
    <label><input type="checkbox" v-model="syncCaptions" :disabled="locked || saving"/>字幕使用旁白文字</label>
    <section v-if="savedUrl"><small>当前旁白</small><audio :src="savedUrl" controls preload="metadata"/></section>
    <section v-if="candidateUrl"><small>新录音 · {{duration.toFixed(2)}} 秒</small><audio :src="candidateUrl" controls/>
      <p>使用后镜头为 {{Math.max(shot.sec,narrationLength(duration)).toFixed(2)}} 秒，包含首尾停顿。</p>
    </section>
    <p v-if="recording" class="recording" role="status">● 正在录音 {{seconds}} 秒</p>
    <p v-if="processing && !recording" role="status">正在准备录音…</p>
    <p v-if="error" role="alert">{{error}}<button v-if="pendingSave" :disabled="saving" @click="retrySave">重试保存</button></p>
    <p v-if="notice" role="status">{{notice}}</p>
    <footer v-if="!locked">
      <button v-if="!recording" :disabled="processing || saving" @click="start"><Mic/>{{candidateUrl || savedUrl ? '重新录音' : '开始录音'}}</button>
      <button v-else @click="stop"><Square/>停止录音</button>
      <button v-if="candidateUrl" class="black" :disabled="recording || processing || saving" @click="useRecording">{{saving ? '正在保存…' : '使用这段录音'}}</button>
      <button v-if="shot.narration && shot.sec < narrationLength(shot.narration.duration)" @click="extend">延长画面以播完旁白</button>
    </footer>
  </dialog>
</template>
<style scoped>
.narrationEntry{display:flex;gap:6px;align-items:center;font-size:12px;padding:6px 10px;color:#536587}.narrationEntry svg{width:15px;height:15px}.narrationEntry small{margin-left:auto;color:#828895}
.narrationEntry .needsTime{color:#ac6b1e}
.narrationDialog{width:min(520px,94vw);max-height:90vh;overflow:auto;border:1px solid #e3e5eb;border-radius:16px;padding:22px}
.narrationDialog header,.narrationDialog footer{display:flex;align-items:center;gap:12px;justify-content:space-between}.narrationDialog header{margin-bottom:16px}
.narrationDialog p,.narrationDialog label,.narrationDialog small{font-size:13px;color:#727e90}.narrationDialog textarea{box-sizing:border-box;width:100%;border:1px solid #dce1eb;border-radius:10px;padding:12px;margin:8px 0}
.narrationDialog section{display:grid;gap:6px;margin:16px 0}.narrationDialog audio{width:100%}.narrationDialog footer{justify-content:flex-start;flex-wrap:wrap;margin-top:20px}.narrationDialog footer button{display:flex;gap:6px;padding:9px;border-radius:8px}
.narrationDialog .recording{color:#b93838;font-weight:600}.narrationDialog [role=alert]{color:#a03434}
</style>
