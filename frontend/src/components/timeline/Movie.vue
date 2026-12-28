<script setup lang="ts">
import { ref, computed, onUnmounted } from "vue";
import { Download, X } from "lucide-vue-next";
import { type Doc, stamp } from "../../service";
import { playbackTracks } from "../../services/narration";
import { download } from "../../storage/media";
const props = defineProps<{ doc: Doc; total: number; captions: boolean }>();
const emit = defineEmits<{ pause: [] }>();
const modal = ref<HTMLDialogElement>(),
  height = ref(720),
  subtitles = ref(true),
  audio = ref(true),
  webm = ref(false);
const tracks = computed(
  () =>
    playbackTracks(props.doc).filter(
      (t) => !t.mute && t.volume > 0 && t.start < props.total && t.end > t.trim,
    ) ?? [],
);
const blank = computed(
  () => props.doc.shots.filter((s) => !s.images[s.rev]).length,
);
const progress = ref(0),
  status = ref(""),
  error = ref(""),
  busy = ref(false),
  url = ref(""),
  filename = ref("");
let job: AbortController | undefined;
function reset() {
  if (url.value) URL.revokeObjectURL(url.value);
  url.value = "";
  error.value = "";
  progress.value = 0;
  status.value = "";
}
function open() {
  emit("pause");
  reset();
  subtitles.value = props.captions;
  audio.value = !!tracks.value.length;
  modal.value?.showModal();
}
function cancel() {
  job?.abort();
}
function close() {
  cancel();
  reset();
  modal.value?.close();
}
onUnmounted(() => {
  cancel();
  reset();
});
async function run() {
  if (busy.value) return;
  reset();
  const controller = new AbortController();
  job = controller;
  busy.value = true;
  status.value = "检查浏览器与素材…";
  try {
    const doc = JSON.parse(
      JSON.stringify({
        shots: props.doc.shots,
        tracks: props.doc.tracks,
        name: props.doc.name,
      }),
    );
    const { renderMovie } = await import("../../services/movie");
    const { blob, ext } = await renderMovie(
      doc,
      {
        height: height.value,
        subtitles: subtitles.value,
        audio: audio.value,
        format: webm.value ? "webm" : "auto",
      },
      controller.signal,
      (n, msg) => {
        progress.value = n;
        status.value = msg;
      },
    );
    if (controller.signal.aborted) return;
    filename.value = doc.name.replace(/[\\/:*?"<>|]/g, "_") + "." + ext;
    url.value = URL.createObjectURL(blob);
    download(blob, filename.value);
  } catch (e) {
    if (!controller.signal.aborted)
      error.value = (e as Error).message || "导出失败，请尝试 720p 或 WebM。";
  } finally {
    busy.value = false;
    job = undefined;
  }
}
defineExpose({ open });
</script>
<template>
  <button
    class="black exportMovie"
    aria-label="导出视频"
    title="导出视频"
    @click="open"
  >
    <Download /><span>导出视频</span>
  </button>
  <dialog
    ref="modal"
    aria-label="导出视频"
    @cancel.prevent="busy ? cancel() : close()"
  >
    <header>
      <strong>{{ url ? "视频已生成" : "导出视频" }}</strong
      ><button v-if="!busy" title="关闭导出" @click="close"><X /></button>
    </header>
    <p>{{ doc.name }} · {{ doc.shots.length }} 镜 · {{ stamp(total) }}</p>
    <template v-if="busy">
      <progress max="100" :value="progress" />
      <div role="status">{{ status }} · {{ progress }}%</div>
      <footer><button class="soft" @click="cancel">取消导出</button></footer>
    </template>
    <template v-else-if="url">
      <video controls playsinline :src="url" />
      <p>
        已请求下载 {{ filename }}。{{
          !webm && filename.endsWith(".webm")
            ? "设备不支持当前 MP4 编码，已使用 WebM。"
            : ""
        }}
      </p>
      <footer>
        <button @click="reset">调整设置</button
        ><a :href="url" :download="filename">再次下载</a>
      </footer>
    </template>
    <template v-else>
      <label
        >清晰度<select v-model="height" aria-label="清晰度">
          <option :value="720">720p · 快速预览</option>
          <option :value="1080">1080p · 高清</option>
        </select></label
      >
      <label>画面字幕<input type="checkbox" v-model="subtitles" /></label>
      <label
        >合成声音 · {{ tracks.length }} 条音轨<input
          type="checkbox"
          :disabled="!tracks.length"
          v-model="audio"
      /></label>
      <p>
        {{
          audio && tracks.length
            ? "将合成未静音的旁白和背景音乐。"
            : "将导出无声视频。"
        }}
      </p>
      <p v-if="blank">{{ blank }} 个镜头缺少图片，将用镜头标题代替。</p>
      <label
        >文件格式<select v-model="webm" aria-label="文件格式">
          <option :value="false">优先 MP4，备选 WebM</option>
          <option :value="true">WebM</option>
        </select></label
      >
      <p>16:9 · 24 帧/秒 · 浏览器本地合成</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button @click="close">取消</button
        ><button class="black" @click="run"><Download />导出并下载</button>
      </footer>
    </template>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(430px, 94vw);
  max-height: 90dvh;
  overflow: auto;
  border: 0;
  border-radius: 16px;
  padding: 22px;
  color: #20211f;
  box-shadow: 0 16px 60px #0002;
}
dialog::backdrop {
  background: #14161366;
}
header,
footer,
label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
strong {
  font-size: 19px;
}
label {
  padding: 12px 0;
  border-top: 1px solid #e9e9e5;
  font-size: 14px;
}
select {
  background: #f6f6f3;
  padding: 8px;
  border-radius: 6px;
  border: none;
  max-width: 100%;
}
input[type="checkbox"] {
  width: 18px;
  height: 18px;
  accent-color: #171717;
}
p {
  font-size: 13px;
  line-height: 1.65;
  color: #646660;
  overflow-wrap: anywhere;
  margin: 8px 0 14px;
}
footer {
  margin-top: 20px;
}
video,
progress {
  width: 100%;
  border-radius: 8px;
  max-height: 42dvh;
  accent-color: #30634c;
}
a {
  background: #171717;
  color: white;
  border-radius: 8px;
  padding: 9px 16px;
  text-decoration: none;
}
[role="alert"] {
  color: #a32925;
}
@media (max-width: 650px) {
  .exportMovie span {
    display: none;
  }
  .exportMovie {
    padding: 6px;
  }
}
</style>
