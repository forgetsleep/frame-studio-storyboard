<script setup lang="ts">
import { ref, computed, onUnmounted } from "vue";
import { Mic, Square, X, Play, Pause, Check, Trash2 } from "lucide-vue-next";
import type { Doc, Shot, NarrationTake } from "../../service";
import { useStudio } from "../../store";
import { rights } from "../../api/projectRoles";
import { team } from "../../api/spaces";

import { src } from "../../storage/media";
import { narrationLength } from "../../services/narration";
const props = defineProps<{ doc: Doc; shot: Shot; locked: boolean; label?: string }>();
const emit = defineEmits<{ pause: [] }>();
const store = useStudio();
const readonly = computed(() => props.locked || (team.value && (
  props.doc.status === "已完成" || props.shot.status === "已完成" ||
  !rights(store.d.projects.find(p => p.id === props.doc.parent)).edit
)));
const voice = ref("Qwen · Vivian");
const generatedText = ref("");
const generatedVoice = ref("");
const modal = ref<HTMLDialogElement>();
const recording = ref(false), processing = ref(false), saving = ref(false);
const pendingSave = ref(false);
const seconds = ref(0), error = ref(""), notice = ref("");
const text = ref(""), syncCaptions = ref(true);
const candidate = ref<Blob>(), duration = ref(0);
const deleting = ref("");
const playing = ref("");
const progress = ref(0);
const player = ref<HTMLAudioElement>();
const takes = computed(() => {
  const entries = new Map<string, NarrationTake>();
  for (const take of props.shot.narrationTakes || []) entries.set(take.key, take);
  const current = props.shot.narration;
  if (current) entries.set(current.key, current);
  return [...entries.values()].sort((a,b) => b.recordedAt - a.recordedAt);
});
const busy = computed(() => recording.value || processing.value || saving.value || pendingSave.value);
const active = (take: NarrationTake) => take.key === props.shot.narration?.key;
const formatTime = (take: NarrationTake) => new Date(take.recordedAt).toLocaleTimeString("zh-CN", {hour:"2-digit", minute:"2-digit", second:"2-digit"});
function stopPreview() {
  player.value?.pause();
  playing.value = "";
  progress.value = 0;
}
async function preview(take: NarrationTake) {
  const audio = player.value;
  if (!audio) return;
  if (playing.value === take.key) return stopPreview();
  stopPreview();
  const url = src(take.key);
  if (!url) {
    error.value = "音频正在加载，请稍后再试。";
    return;
  }
  audio.src = url;
  playing.value = take.key;
  try {
    await audio.play();
  } catch {
    if (playing.value === take.key) {
      stopPreview();
      error.value = "试听失败，请检查音频文件。";
    }
  }
}
function snapshot() {
  return JSON.stringify([props.shot.id, props.shot.narration, props.shot.narrationTakes]);
}
let recorder: MediaRecorder | undefined, stream: MediaStream | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let disposed = false, base = "", captureTicket = 0;
function release() {
  clearInterval(timer);
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
}
function discardCandidate() {

  candidate.value = undefined;
  duration.value = 0;
  generatedText.value = generatedVoice.value = "";
}
function show() {
  emit("pause");
  base = snapshot();
  deleting.value = "";
  text.value = props.shot.voice || props.shot.dialogue || "";
  syncCaptions.value = !props.shot.sub || props.shot.sub === text.value;
  error.value = pendingSave.value ? "旁白保存尚未确认，请重试保存。" : "";
  notice.value="";
  modal.value?.showModal();
}
async function synthesize() {
  if (readonly.value || busy.value || candidate.value) return;
  const narration = text.value.trim();
  if (!narration || narration.length > 300) {
    error.value = "请输入 1 至 300 字的旁白。";
    return;
  }
  stopPreview();
  const selectedVoice = voice.value;
  processing.value = true;
  error.value = notice.value = "";
  const ticket = ++captureTicket;
  try {
    const response = await fetch("/local-voice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voice: selectedVoice, text: narration }),
      signal: AbortSignal.timeout(135000),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null);
      throw Error(failure?.message || "语音生成失败，请稍后重试。");
    }
    if (!response.headers.get("Content-Type")?.startsWith("audio/wav"))
      throw Error("语音返回格式无效，请重试。");
    const blob = await response.blob();
    const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
    if (audio.duration < 0.2 || audio.duration > 125) throw Error("请缩短旁白后重新生成。");
    if (disposed || ticket !== captureTicket || readonly.value) return;
    discardCandidate();
    generatedText.value = narration;
    generatedVoice.value = selectedVoice;
    duration.value = audio.duration;
    candidate.value = blob;
    await saveTake();

  } catch (e) {
    if (!disposed) error.value = (e as Error).message;
  } finally {
    if (!disposed) processing.value = false;
  }
}
async function start() {
  if (busy.value || candidate.value || readonly.value) return;
  error.value = notice.value = "";
  stopPreview();
  recorder = undefined;
  const ticket = ++captureTicket;
  processing.value = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined")
      throw Error("当前浏览器不支持录音，请使用桌面版 Chrome，并通过本机地址或 HTTPS 打开。");
    const captured = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (disposed || ticket !== captureTicket || readonly.value) {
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
    
        duration.value = buffer.duration;
        await saveTake();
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
  if (recording.value || saving.value || processing.value) return;
  ++captureTicket;
  processing.value = false;
  if (candidate.value && !confirm("放弃这次尚未使用的旁白？")) return;
  discardCandidate();
  stopPreview();
  deleting.value = "";
  modal.value?.close();
}
function canChange() {
  if (readonly.value || saving.value || pendingSave.value) return false;
  if (!props.doc.shots.includes(props.shot) || snapshot() !== base) {
    error.value = "镜头录音已更新，请重新打开旁白面板。";
    return false;
  }
  return true;
}
async function persist(action: string, message: string) {
  base = snapshot();
  pendingSave.value = true;
  store.touch(props.doc, action);
  await store.saveNow();
  pendingSave.value = false;
  notice.value = message;
}
async function saveTake() {
  if (!candidate.value || !canChange()) return;
  saving.value = true;
  error.value = "";
  try {
    const type = candidate.value.type;
    const suffix = type === "audio/wav" ? "wav" : type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    const key = await store.upload(new File([candidate.value], (props.shot.title || "镜头") + "-旁白." + suffix, { type }));
    if (!key) throw Error("音频上传失败，请重试。");
    if (disposed || readonly.value || !props.doc.shots.includes(props.shot) || snapshot() !== base)
      throw Error("镜头已更新，请重新核对录音。");
    store.d.catalog[key].origin = {projectId:props.doc.parent,documentId:props.doc.id,shotId:props.shot.id,shotLabel:props.shot.title};
    const take: NarrationTake = {
      key, duration: duration.value, text: generatedText.value || text.value,
      recordedAt: Date.now(), voicePack: generatedVoice.value || undefined,
    };
    props.shot.narrationTakes = [take, ...takes.value];
    discardCandidate();
    await persist("新增镜头录音", "已保存到录音列表，点「设为旁白」即可使用。");
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
async function updateTake(take: NarrationTake, action: "use" | "remove" | "delete") {
  if (busy.value || !canChange()) return;
  stopPreview();
  deleting.value = "";
  saving.value = true;
  notice.value = error.value = "";
  try {
    props.shot.narrationTakes = takes.value.filter(item => action !== "delete" || item.key !== take.key);
    if (action === "use") {
      props.shot.narration = { ...take };
      props.shot.voice = text.value = take.text;
      if (syncCaptions.value) props.shot.sub = take.text;
      props.shot.sec = Math.max(props.shot.sec, narrationLength(take.duration));
      await persist("切换镜头旁白", "已设为旁白，画面时长已适配。");
    } else {
      if (active(take)) props.shot.narration = undefined;
      const message = action === "remove" ? "已取消使用，录音已保留。" : "已从本镜删除录音。";
      await persist(message, message);
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
async function retrySave() {
  if(saving.value)return;
  saving.value=true;
  try {
    await store.saveNow();
    pendingSave.value=false;
    error.value="";
    notice.value="已同步到服务器。";
  } catch(e) {error.value=(e as Error).message;}
  finally {saving.value=false;}
}
async function extend() {
  if (!props.shot.narration || !canChange() || busy.value) return;
  props.shot.sec = Math.max(props.shot.sec, narrationLength(props.shot.narration.duration));
  store.touch(props.doc, "适配旁白时长");
  try { await store.saveNow(); } catch (e) { error.value = (e as Error).message; }
}
onUnmounted(() => {
  disposed = true;
  ++captureTicket;
  if (recorder?.state === "recording") recorder.stop();
  release();
  stopPreview();
  discardCandidate();
});
</script>
<template>
  <button class="narrationEntry" @click.stop="show">
    <Mic/>{{ label || '旁白' }}
    <small v-if="shot.narration" :class="{needsTime:shot.sec < narrationLength(shot.narration.duration)}">
      {{ shot.sec < narrationLength(shot.narration.duration) ? "需延长画面" : shot.narration.duration.toFixed(1)+" 秒" }}
    </small>
    <small v-else-if="takes.length">{{ takes.length }} 条待选</small>
  </button>
  <dialog ref="modal" class="narrationDialog" aria-label="镜头旁白" @cancel.prevent="close">
    <div class="voiceHeader">
      <strong>{{ shot.title || '当前镜头' }} · 旁白</strong>
      <button title="关闭旁白" :disabled="recording || processing || saving" @click="close"><X/>关闭</button>
    </div>
    <div v-if="!readonly" class="composer">
      <label  :for="'narration-text-'+shot.id">旁白文本</label>
      <textarea :id="'narration-text-'+shot.id" v-model="text" aria-label="录音提词与旁白" rows="2" maxlength="4000" :readonly="busy" placeholder="输入旁白或录音提词"/>
      <div class="voiceControls">
        <select v-model="voice" aria-label="旁白音色" :disabled="busy">
          <optgroup label="Qwen3-TTS · 本机">
            <option>Qwen · Vivian</option><option>Qwen · Serena</option><option>Qwen · Ryan</option>
          </optgroup>
          <optgroup label="系统音色">
            <option>Tingting</option><option>Flo</option><option>Eddy</option>
          </optgroup>
        </select>
        <button @click="synthesize" :disabled="busy || !!candidate || !text.trim()">生成语音</button>
        <button v-if="!recording" @click="start" :disabled="busy || !!candidate"><Mic/>开始录音</button>
        <button v-else @click="stop" class="danger"><Square/>停止录音 · {{seconds}} 秒</button>
      </div>
    </div>
    <div class="voiceHeader takeHeader">
      <strong>本镜录音 <span>{{takes.length}}</span></strong>
      <label v-if="!readonly"><input type="checkbox" v-model="syncCaptions" :disabled="busy"/>同步字幕</label>
    </div>
    <p v-if="readonly">只读 · 可试听本镜录音</p>
    <p v-else-if="!takes.length">生成或录制后，选择一条设为旁白。</p>
    <p v-else>设为旁白时会使用该条文字，必要时延长画面。</p>
    <audio ref="player" @ended="stopPreview" @timeupdate="progress = player?.currentTime || 0"/>
    <div class="takes">
      <div v-for="take in takes" :key="take.key" class="take" :class="{active:active(take)}">
        <div class="takeRow">
          <button class="listen" @click="preview(take)" :disabled="recording || processing">
            <Pause v-if="playing === take.key"/><Play v-else/>{{playing === take.key ? '停止' : '试听'}}
          </button>
          <div class="identity">
            <strong>{{take.voicePack || '麦克风录音'}}</strong>
            <span v-if="active(take)" class="badge"><Check/>当前旁白</span>
            <small>{{take.duration.toFixed(2)}} 秒 · {{formatTime(take)}}</small>
          </div>
          <div class="takeActions" v-if="!readonly">
            <button v-if="!active(take)" class="primary" @click="updateTake(take,'use')" :disabled="busy">设为旁白</button>
            <button v-else @click="updateTake(take,'remove')" :disabled="busy">取消使用</button>
            <button class="danger" @click="deleting=take.key" :disabled="busy"><Trash2/>删除</button>
          </div>
        </div>
        <progress v-if="playing===take.key" :value="progress" :max="take.duration" aria-label="播放进度"/>
        <p v-if="take.text" class="transcript">{{take.text}}</p>
        <div v-if="deleting===take.key && !readonly" class="confirm">
          <p>从本镜删除这条录音？{{active(take)?'本镜将没有旁白。':''}}保留字幕、时长和素材库原件。</p>
          <button @click="deleting=''">取消</button>
          <button class="danger" @click="updateTake(take,'delete')" :disabled="busy">确认删除</button>
        </div>
      </div>
    </div>
    <div class="voiceFeedback" aria-live="polite">
      <p v-if="saving">正在保存…</p>
      <p v-else-if="processing">正在生成音频，首次加载模型可能稍慢…</p>
      <p v-else-if="error" role="alert">{{error}}</p>
      <p v-else-if="notice">{{notice}}</p>
      <button v-if="pendingSave" :disabled="saving" @click="retrySave">重试保存</button>
      <button v-if="candidate && !busy && !readonly" @click="saveTake">重试上传</button>
      <button v-if="!readonly && shot.narration && shot.sec < narrationLength(shot.narration.duration)" :disabled="busy" @click="extend">延长画面以播完旁白</button>
    </div>
  </dialog>
</template>
<style scoped>
.narrationEntry{display:flex;gap:6px;align-items:center;font-size:12px;padding:6px 10px;color:#536587}
.narrationEntry small{margin-left:auto;color:#586577}
.narrationEntry .needsTime{color:#945514}
.narrationDialog{box-sizing:border-box;width:min(620px,94vw);max-height:90dvh;overflow:auto;border:1px solid #dce1eb;border-radius:18px;padding:22px;color:#202838;background:#fff;font-size:14px;line-height:1.5}
.narrationDialog::backdrop{background:#15223555}
.voiceHeader,.voiceControls,.takeRow,.takeActions,.confirm,.badge,label,button{display:flex;align-items:center;gap:8px}
.voiceHeader{justify-content:space-between;font-size:17px}
button,select,textarea{font:500 14px/1.5 system-ui;color:#263449;border:1px solid #dce1eb;background:white;border-radius:9px;padding:7px 11px;min-height:36px;box-sizing:border-box}
button{cursor:pointer;justify-content:center;white-space:nowrap}
button:hover:not(:disabled){background:#edf2ff;color:#244ab4}
button:disabled{opacity:.55;cursor:default}
button.primary{background:#294fce;color:white;border-color:#294fce}
button.primary:hover:not(:disabled){background:#1c3ca7;color:white}
svg{height:15px;width:15px}
.composer{margin:16px 0;padding:14px;background:#f6f8fc;border-radius:12px}
textarea{width:100%;resize:vertical;margin:6px 0 10px;display:block}
.voiceControls,.confirm{flex-wrap:wrap}
.takeHeader{font-size:15px;margin-top:18px}
.takeHeader span{color:#52607a;font-size:13px}
label,p,small{font-size:13px;color:#556278}
p{margin:6px 0;overflow-wrap:anywhere}
.takes{display:grid;gap:9px;margin-top:12px}
.take{border:1px solid #dfe4ec;padding:12px;border-radius:12px}
.take.active{background:#f5f8ff;border-color:#a9bdf8}
.takeRow{gap:12px;flex-wrap:wrap}
.identity{flex:1;min-width:125px}
.identity small{display:block;margin-top:3px}
.badge{display:inline-flex;font-size:12px;color:#2247bb;gap:3px;margin-left:5px}
.danger,[role=alert]{color:#ad3429}
button.danger:hover:not(:disabled){background:#fff0ed;color:#94251e}
.transcript{margin:8px 0 0;color:#3c4759}
progress{width:100%;height:5px;accent-color:#294fce}
.confirm{margin-top:12px;border-top:1px solid #ddd;padding-top:10px}
.confirm p{flex:1;min-width:140px}
.voiceFeedback{color:#2147aa}
.voiceFeedback p{margin:12px 0 0}
@media(max-width:560px){.narrationDialog{padding:14px}.composer{padding:10px}.takeActions{width:100%;justify-content:flex-end}.voiceControls{gap:6px}.voiceControls button,.voiceControls select{font-size:13px;padding:7px}.takeRow{gap:8px}}
</style>
