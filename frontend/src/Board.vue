<script setup lang="ts">
import { collaborative, availableStatuses } from "./api/creationMode";
import { suppressNextSave } from "./api/workspace";
import { subtitleAt } from "./composables/timing";
import { maySetStatus, type Project } from "./api/projectRoles";
import { demo } from "./api/client";
import Transfer from "./components/Transfer.vue";
import { src, notify, read, download } from "./storage/media";
import BoardChat from "./components/ai/BoardChat.vue";
import DesignSelect from "./components/ui/DesignSelect.vue";
import SaveStatusPill from "./components/ui/SaveStatusPill.vue";
import ComboField from "./components/ui/ComboField.vue";
import { computed, ref, onUnmounted, watch, nextTick } from "vue";
import { useRoute } from "vue-router";
import {
  Share2,
  Download,
  LayoutGrid,
  Table2,
  Minus,
  Plus,
  Eye,
  CheckSquare,
  Play,
  PanelRight,
  PanelLeft,
  Pencil,
  MessageCircle,
  Clock3,
  ChevronLeft,
  ChevronRight,
  Mic,
  Video,
  User,
  Headphones,
  Monitor,
  Undo2,
  Redo2,
  X,
  Bot,
  FileText,
  SlidersHorizontal,
  Activity,
  Type, ChevronDown } from "lucide-vue-next";
import { blank, id, statuses, fields, type Shot, type Doc } from "./service";
import { useStudio } from "./store";
const { doc: a, project } = defineProps<{
  doc: Doc;
  project: Project;
}>();
defineEmits(["nav"]);
const store = useStudio(),
  route = useRoute();
const shots = computed(() => a.shots),
  index = computed(() =>
    Math.max(
      0,
      a.shots.findIndex((s) => s.id === a.selected),
    ),
  ),
  shot = computed(() => shots.value[index.value]);
const total = computed(
  () => a.shots.reduce((t, s) => t + Math.round(s.sec * 100), 0) / 100,
);
const time = (t: number) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
// 保存状态统一 SaveStatusPill：网格顶栏一处，聚焦（编辑器/动态分镜）顶栏一处，
 // 右侧镜头信息与时间轴播放条不再重复文案（2026-12-28 Julian）。
const icons = {
  title: Type,
  voice: Mic,
  dialogue: Mic,
  camera: Video,
  desc: Activity,
  size: Video,
  cast: User,
  sound: Headphones,
  sub: Monitor,
  sec: Clock3,
};
import ReviewWorkspace from "./review/ReviewWorkspace.vue";
import { provideDiscussion } from "./review/useDiscussion";
const { counts: commentCounts, notes: discussionNotes } = provideDiscussion(a.id, undefined, a);
const inspector = ref(true);
const reviewTarget = ref(""),
  activityTab = ref(false);
const shareTab = ref(false);
function enterReview(target = "", activity = false, share = false) {
  if (!collaborative.value && !share) return;
  shareTab.value = share;
  if (panel.value === 2) return;
  reviewTarget.value = target;
  activityTab.value = activity;
  panel.value = -1;
  selection.value = false;
  chosen.value = [];
  more.value = "";
  review.value = true;
}
function playNote(id: string, seconds: number) {
  const i = a.shots.findIndex((s) => s.id === id);
  if (i < 0) return;
  review.value = false;
  jump(i);
  nextTick(() => locate(seconds));
}
import Grid from "./components/storyboard/Grid.vue";
const img = (s: Shot) => s.images[s.rev];
const integrated=!demo || import.meta.env.VITE_STUDIO_6B==="1"
const panel = ref(integrated && route.query.assistant==="1" ? 0 : -1),
  table = ref(false),
  cols = ref(4),
  mode = ref(route.query.play ? "动态分镜" : ""),
  review = ref(collaborative.value && route.query.review === "1"),
  selection = ref(false),
  chosen = ref<string[]>([]),
  more = ref(""),
  drag = ref(""),
  undo = ref<string[]>([]);
function setShotStatus(value: string) {
  const selectedShots = shots.value.filter(s => chosen.value.includes(s.id));
  if (locked.value || !selectedShots.length || !maySetStatus(project, value)) return;
  if (selectedShots.some(s => s.status === "已完成") && !maySetStatus(project, "已完成")) return;
  save();
  for (const s of selectedShots) s.status = value;
  if (selectedShots.length === shots.value.length) {
    a.status = value;
    lastStatus.value = value;
  }
  store.touch(a, "设置镜头状态");
}
const showNotes = ref(true), showGenerator = ref(false), showRevisions = ref(false);
const lastPanel = ref(0);
watch(panel, v => { if(v>=0 && v!==2)lastPanel.value=v; });
const locked = computed(() => panel.value === 2 || review.value);
function afterAssistant(){
 resetEditing()
 if(integrated)panel.value=0
}
// 团队版版本历史：点旧节点只读预览网格，恢复后清预览。
const previewDoc = ref<Doc | null>(null);
// 极简轮次版修正版（Julian 2026-12-27）：版本操作只在审阅模式，编辑模式无版本面板/胶囊；
// 只留差异橙点与未解决评论小标记（左下角全局开关，点开只读，不跳审阅）。
const vd = useVersionDiff(a);
if (collaborative.value) void vd.load();
watch(collaborative, (team) => { if (team) void vd.load(); });
const showComments = ref(true);
const diffShotId = ref("");
const diffPinned = ref(false);
function onDiffHover(id: string) { if (!diffPinned.value) { diffShotId.value = id; if (id) commentShotId.value = ""; } }
function onDiffPin(id: string) {
  if (diffPinned.value && diffShotId.value === id) { diffPinned.value = false; diffShotId.value = ""; }
  else { diffShotId.value = id; diffPinned.value = true; commentShotId.value = ""; }
}
function closeDiffOutside(e: MouseEvent) {
  if (!diffPinned.value) return;
  if (!(e.target as HTMLElement).closest(".markPop,.diffDot")) { diffPinned.value = false; diffShotId.value = ""; }
}
function closeDiffEsc(e: KeyboardEvent) { if (e.key === "Escape" && diffPinned.value) { diffPinned.value = false; diffShotId.value = ""; } }
window.addEventListener("click", closeDiffOutside);
window.addEventListener("keydown", closeDiffEsc);
onUnmounted(() => { window.removeEventListener("click", closeDiffOutside); window.removeEventListener("keydown", closeDiffEsc); });
const commentShotId = ref("");
const unresolvedByShot = computed(() => {
  const map = new Map<string, number>();
  for (const n of discussionNotes.value)
    if (!n.done && n.shotId) map.set(n.shotId, (map.get(n.shotId) || 0) + 1);
  return map;
});
const unresolvedTotal = computed(
  () => discussionNotes.value.filter((n) => !n.done).length,
);
const diffGroup = computed(() =>
  diffShotId.value ? vd.groupOf(diffShotId.value) : undefined,
);
const commentNotes = computed(() =>
  discussionNotes.value.filter((n) => n.shotId === commentShotId.value && !n.done),
);
function locateShot(shotId: string) {
  const target = previewDoc.value ?? a;
  const i = target.shots.findIndex((s) => s.id === shotId);
  if (i < 0) return;
  target.selected = shotId;
  if (previewDoc.value && a.shots.some((s) => s.id === shotId))
    a.selected = shotId;
  nextTick(() => {
    document
      .querySelectorAll(".frame")
      [i]?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}
function onVersionRestored() {
  previewDoc.value = null;
  resetEditing();
}
function resetEditing() {
  editing.value = more.value = drag.value = "";
  chosen.value = [];
  selection.value = false;
  undo.value = [];
  redo.value = [];
  lastStatus.value = a.status;
  panel.value = -1;
  // 版本恢复后播放头归零，避免新总长变短时播放头越界。
  pause();
  current.value = 0;
}
const redo = ref<string[]>([]),
  help = ref<HTMLDialogElement>();
// 撤销快照含镜头、状态与选中镜：只存镜头会在状态变更后撤销出“镜头回退、状态未回退”的错乱。
type BoardSnapshot = { shots: Shot[]; status: string; selected: string };
function snapshot(): string {
  return JSON.stringify({ shots: a.shots, status: a.status, selected: a.selected });
}
function parseSnapshot(raw: string): BoardSnapshot {
  const value = JSON.parse(raw);
  if (Array.isArray(value))
    return { shots: value, status: a.status, selected: a.selected };
  return value as BoardSnapshot;
}
function save() {
  redo.value = [];
  undo.value.push(snapshot());
  if (undo.value.length > 35) undo.value.shift();
}
const lastStatus = ref(a.status);
function changeStatus() {
  if (a.status === lastStatus.value) return;
  redo.value = [];
  undo.value.push(
    JSON.stringify({ shots: a.shots, status: lastStatus.value, selected: a.selected }),
  );
  if (undo.value.length > 35) undo.value.shift();
  lastStatus.value = a.status;
  store.touch(a);
}
function restore(forward = false) {
  const stack = forward ? redo : undo,
    other = forward ? undo : redo;
  editing.value = "";
  if (!locked.value && stack.value.length) {
    other.value.push(snapshot());
    if (other.value.length > 35) other.value.shift();
    const existing = new Map(a.shots.map((s) => [s.id, s]));
    const previous = parseSnapshot(stack.value.pop()!);
    // 空快照（如 0 镜文档的新增）撤销时不崩溃，补一空白镜兜底。
    if (!previous.shots.length) previous.shots.push(blank());
    for (const s of previous.shots) {
      const now = existing.get(s.id);
      if (now) s.comments = now.comments;
      if (!demo && now && now.images.length > s.images.length) {
        s.images = now.images;
        s.imageHistory = now.imageHistory;
      }
      if (now?.locked) {
        s.locked = true;
        s.images = now.images;
        s.rev = now.rev;
      }
    }
    a.shots = previous.shots;
    a.status = previous.status;
    lastStatus.value = previous.status;
    if (!previous.shots.some((s) => s.id === previous.selected))
      a.selected = previous.shots[0].id;
    else a.selected = previous.selected;
    chosen.value = [];
    more.value = "";
    store.touch(a, "撤销");
  }
}
function change(s: Shot, k: keyof typeof fields, val: string) {
  if (editing.value !== s.id + k) {
    save();
    editing.value = s.id + k;
  }
  if (k === "sec") s.sec = Math.min(3600, Math.max(0.1, Number(val) || 1));
  else s[k] = val;
  store.touch(a);
}
function add(i: number, s?: Shot) {
  if (locked.value) return;
  save();
  const n = s
    ? { ...JSON.parse(JSON.stringify(s)), id: id(), comments: [] }
    : blank();
  a.shots.splice(i, 0, n);
  a.selected = n.id;
  store.touch(a, "新增镜头");
  nextTick(() =>
    document
      .querySelectorAll(".board .frame")
      [i]?.scrollIntoView({ block: "nearest", inline: "nearest" }),
  );
}
function remove(ids: string[]) {
  if (locked.value || !confirm("删除选中的 " + ids.length + " 个镜头？"))
    return;
  save();
  a.shots = a.shots.filter((s) => !ids.includes(s.id));
  if (!a.shots.length) a.shots.push(blank());
  chosen.value = [];
  a.selected = shot.value.id;
  store.touch(a, "移除镜头");
}
function drop(i: number) {
  const j = a.shots.findIndex((s) => s.id === drag.value);
  if (locked.value || j < 0 || i === j) return;
  save();
  a.shots.splice(i, 0, ...a.shots.splice(j, 1));
  drag.value = "";
  store.touch(a, "调整镜序");
}
// 键盘/触摸排序路径（与拖拽等价，同样进撤销栈）。
function move(i: number, delta: number) {
  const j = i + delta;
  if (locked.value || j < 0 || j >= a.shots.length) return;
  save();
  a.shots.splice(j, 0, ...a.shots.splice(i, 1));
  a.selected = a.shots[j].id;
  store.touch(a, "调整镜序");
}
// 0 镜文档防护：服务端/恢复/撤销出 0 镜时自动补一空白镜，保证各处不空引用。
// 仅本地占位，不触发保存：只读打开或尚未编辑时不得因补空镜产生写入；
// 首次真实编辑会把该空白镜随改动一起保存。
watch(
  () => a.shots.length,
  (n) => {
    if (!n) {
      suppressNextSave();
      a.shots.push(blank());
    }
  },
  { immediate: true },
);
function openScriptPanel() {
  if (editor.value && !editor.value.check()) return;
  mode.value = "";
  chosen.value = [];
  selection.value = false;
  panel.value = 0;
}
function focus(s: Shot) {
  if (panel.value === 2) return;
  a.selected = s.id;
  mode.value = "编辑器";
  inspector.value = true;
  more.value = "";
}
function image(url: string, target = shot.value) {
  if (target.locked || locked.value || !a.shots.includes(target))
    return notify("当前画面已锁定");
  save();
  target.rev = target.images.push(url) - 1;
  if (!demo) {
    const item = store.d.catalog[url];
    (target.imageHistory ??= [])[target.rev] = {
      assetId: url,
      at: Date.now(),
      prompt: target.prompt,
      reference: target.reference,
      source: store.d.scenes[url]
        ? "画布"
        : item?.kind === "AI生成素材"
          ? "AI生成"
          : "上传",
      model: item?.details["模型"],
    };
  }
  store.touch(a, "更新画面");
}
function receive(e: DragEvent, i: number) {
  const key = e.dataTransfer?.getData("application/x-frame");
  if (key && store.d.catalog[key]) {
    if (!store.d.catalog[key].type.startsWith("image")) return;
    a.selected = a.shots[i].id;
    image(key);
    store.d.catalog[key].used = Date.now();
  } else drop(i);
}
import Generate from "./components/editor/Generate.vue";
import CanvasEditor from "./components/editor/CanvasEditor.vue";
const editor = ref<InstanceType<typeof CanvasEditor>>();
const copyKeys = ["title","voice","desc","size","cast","sound"] as const;
const revisionKey = ref(0);
function switchRevision(delta: number) {
  const s = shot.value;
  if (s.locked || !s.images[s.rev + delta] || !editor.value?.check()) return;
  save();
  s.rev += delta;
  revisionKey.value++;
  store.touch(a, "切换图片修订");
}
async function downloadRevision() {
  const s = shot.value,
    rev = s.rev;
  try {
    const file = await read(s.images[rev]);
    download(
      file,
      (s.title || "镜头") +
        "-R" +
        (rev + 1) +
        "." +
        (file.type.split("/")[1]?.split("+")[0] || "png"),
    );
  } catch {
    notify("无法读取当前图片修订");
  }
}
import { Lock, Unlock, Play as StagePlay, Pause as StagePause } from "lucide-vue-next";
function jump(i: number) {
  if (mode.value === "动态分镜") pause();
  if (!a.shots[i] || (editor.value && !editor.value.check())) return;
  if (a.shots[i]) {
    a.selected = a.shots[i].id;
    current.value = start(i);
  }
}
function close() {
  if (editor.value && !editor.value.check()) return;
  mode.value = "";
}
import Version from "./Version.vue";
import { useVersionDiff } from "./useVersionDiff";
import Comments from "./Comments.vue";
import type { Note } from "./review/useDiscussion";
const previewComments = ref<InstanceType<typeof Comments>>();
const movie = ref<InstanceType<typeof Movie>>();
const previewPanel = ref(true);
const previewFields = {
  title: "镜头标题",
  voice: "旁白",
  dialogue: "台词",
  desc: "动作",
  size: "景别",
  cast: "角色",
  sound: "音效",
  sub: "屏幕文字",
};
async function showCue(note: Note) {
  previewPanel.value = true;
  await nextTick();
  await previewComments.value?.reveal(note.id);
}
function togglePanel() {
  if (mode.value === "动态分镜") previewPanel.value = !previewPanel.value;
  else inspector.value = !inspector.value;
}
const tabs = ["绘镜助手", "评论", "分镜脚本", "字段设置", "活动"];
const draft = ref<Shot[]>([]),
  editing = ref("");
watch(panel, (v) => {
  if (v === 2) {
    draft.value = JSON.parse(JSON.stringify(a.shots));
    for (const row of draft.value) row.customValues ||= {};
    addedFields.value = {};
    selection.value = false;
    chosen.value = [];
    more.value = "";
  }
});
/* 分镜脚本面板：折叠卡片、空字段胶囊、未保存计数（原型 2026-12-26 Julian 验收）。 */
const addedFields = ref<Record<string, boolean>>({});
const chipFields = new Set(["size", "camera", "cast"]);
const scriptDirty = computed(() => {
  let n = 0;
  draft.value.forEach((row, i) => {
    const orig = a.shots[i];
    if (!orig) return;
    for (const k of a.order) if (String(row[k] ?? "") !== String(orig[k] ?? "")) n++;
    for (const f of a.customFields || [])
      if (String(row.customValues?.[f.id] ?? "") !== String(orig.customValues?.[f.id] ?? "")) n++;
  });
  return n;
});
const scriptTotal = computed(() =>
  draft.value.reduce((sum, row) => sum + (Number(row.sec) || 0), 0),
);
function fieldShown(i: number, k: string) {
  const v = draft.value[i]?.[k as keyof Shot];
  return (v !== "" && v !== undefined && v !== null) || addedFields.value[i + ":" + k];
}
function addField(i: number, k: string) {
  addedFields.value = { ...addedFields.value, [i + ":" + k]: true };
  nextTick(() =>
    document
      .querySelector<HTMLTextAreaElement>(`[data-script-field="${i}:${k}"]`)
      ?.focus(),
  );
}
function apply() {
  save();
  draft.value.forEach((s, i) => {
    // 脚本面板打开期间镜数可能已变，越界行直接跳过不崩溃。
    if (!a.shots[i]) return;
    for (const k of a.order) {
      if (k === "sec")
        a.shots[i].sec = Math.max(0.1, Math.min(3600, Number(s.sec) || 1));
      else a.shots[i][k] = s[k];
    }
    a.shots[i].customValues = { ...(s.customValues || {}) };
  });
  store.touch(a, "保存分镜脚本");
  panel.value = -1;
}
import Fields from "./components/Fields.vue";
import Movie from "./components/timeline/Movie.vue";
import Timeline from "./components/timeline/Timeline.vue";
import { usePlayback } from "./composables/usePlayback";
const playback = usePlayback(a, index, mode, locked, total, jump);
const { current, play, pause, undoTiming, start, locate, captions } = playback;
const line = computed(() =>
  subtitleAt(shot.value, current.value - start(index.value)),
);
function key(e: KeyboardEvent) {
  if (review.value) return;
  if (document.querySelector("dialog[open],.veil")) return;
  const mod = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  // ⌘S 在任何焦点（含输入框/文本框）都拦截：等待保存完成并反馈结果，
  // 绝不在输入框内触发浏览器“保存网页”。
  if (mod && k === "s") {
    e.preventDefault();
    if (locked.value) return;
    if (editor.value) editor.value.save();
    else void store.saveNow().catch(() => {});
    return;
  }
  if (
    e.isComposing ||
    (e.target as HTMLElement)?.closest(
      "input,textarea,select,[contenteditable=true]",
    )
  )
    return;
  if (!mode.value && !locked.value) {
    if (mod && ["a", "d"].includes(k)) {
      e.preventDefault();
      if (k === "a") {
        selection.value = true;
        chosen.value = shots.value.map((s) => s.id);
      }
      if (k === "d") add(index.value + 1, shot.value);
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(chosen.value.length ? chosen.value : [shot.value.id]);
    }
    if (e.code === "Space") {
      e.preventDefault();
      mode.value = "动态分镜";
      nextTick(play);
    }
  }
  if (e.key === "Escape") {
    if (mode.value) close();
    else panel.value = -1;
  }
  if (editor.value) {
    if (e.key === "Delete") editor.value.remove();
    if (mod && ["s", "z"].includes(k)) {
      e.preventDefault();
      if (e.key.toLowerCase() === "s") editor.value.save();
      if (e.key.toLowerCase() === "z") editor.value.undo(e.shiftKey);
    }
  }
  if (panel.value !== 2 && e.key === "ArrowLeft") jump(index.value - 1);
  if (panel.value !== 2 && e.key === "ArrowRight") jump(index.value + 1);
  if (!e.defaultPrevented && mode.value === "动态分镜" && e.code === "Space") {
    e.preventDefault();
    play();
  }
  if (!editor.value && !locked.value && (e.ctrlKey || e.metaKey) && k === "z") {
    e.preventDefault();
    if (mode.value === "动态分镜") undoTiming(e.shiftKey);
    else restore(e.shiftKey);
  }
}
window.addEventListener("keydown", key);
onUnmounted(() => window.removeEventListener("keydown", key));
</script>
<template>
  <ReviewWorkspace
    v-if="review"
    :doc="a"
    :project="project"
    :initial="reviewTarget"
    :activity="activityTab"
    :sharing="shareTab"
    @edit="review = false"
    @locate="playNote"
  />
  <template v-else>
    <main class="board" :class="{ narrow: panel >= 0 }" @click="more = ''">
      <header>
        <div class="row">
          <button class="mobile" @click="$emit('nav')"><PanelLeft /></button>
          <div class="grow">
            <nav class="trail">
              <router-link to="/0">我的工作空间</router-link> /
              <router-link :to="'/project/' + project.id">{{
                project.name
              }}</router-link>
              / 分镜
            </nav>
            <div class="row">
              <input
                class="title"
                aria-label="分镜名称"
                v-model="a.name"
                :readonly="locked"
                @change="store.touch(a)"
                :style="{ width: Math.max(6, a.name.length + 1) + 'em' }"
              /><Version
                v-if="!collaborative"
                @restored="onVersionRestored"
                @view="previewDoc = $event"
                @locate="locateShot"
                :doc="a"
                :disabled="locked"
              /><small><Clock3 />{{ time(total) }}</small>
              <span class="boardContext" aria-label="当前镜头">
                <b>当前镜头 {{ index + 1 }} / {{ shots.length }}</b>
                <span>{{ shot?.title || "未命名镜头" }}</span>
              </span>
              <!-- 聚焦（编辑器/动态分镜）打开时状态胶囊在聚焦顶栏，网格顶栏不重复渲染 -->
              <SaveStatusPill v-if="!mode" />
            </div>
          </div>
          <button
            title="撤销"
            :disabled="locked || !undo.length"
            @click="restore()"
          >
            <Undo2 />
          </button>
          <button
            title="重做"
            :disabled="locked || !redo.length"
            @click="restore(true)"
          >
            <Redo2 />
          </button>
          <Transfer
            :doc="a"
            :video="!locked"
            @movie="
              mode = '动态分镜';
              nextTick(() => movie?.open());
            "
          />
          <button
            title="分享设置"
            class="shareBoard"
            :disabled="locked"
            @click="enterReview('', false, true)"
          >
            <Share2 /><span>分享</span>
          </button>
          <div v-if="collaborative" class="row toggle">
            <button :class="{ active: !review }" @click="review = false">
              <Pencil />编辑</button
            ><button
              :class="{ active: review }"
              :disabled="panel === 2"
              @click="enterReview()"
            >
              <MessageCircle />审阅
            </button>
          </div>
        </div>
      </header>
      <div class="row tools" role="toolbar" aria-label="分镜视图与操作">
        <div class="row switch">
          <button :class="{ active: !table }" :aria-pressed="!table" @click="table = false">
            <LayoutGrid />分镜网格</button
          ><button :class="{ active: table }" :aria-pressed="table" @click="table = true">
            <Table2 />镜头表
          </button>
        </div>
        <div class="row scale" v-if="!table">
          <button
            title="缩小画面"
            :disabled="cols === 6"
            @click="cols = Math.min(6, cols + 1)"
          >
            <Minus /></button
          ><input
            type="range"
            min="2"
            max="6"
            v-model.number="cols"
            aria-label="网格列数"
            dir="rtl"
          /><button
            title="放大画面"
            :disabled="cols === 2"
            @click="cols = Math.max(2, cols - 1)"
          >
            <Plus />
          </button>
        </div>
        <button title="字段设置" :aria-pressed="panel===3" @click="panel=panel===3?-1:3"><SlidersHorizontal/>字段设置</button>
        <button
          :disabled="locked"
          :class="{ active: selection }"
          @click="
            selection = !selection;
            chosen = [];
          "
        >
          <CheckSquare />{{ selection ? "取消选择" : "选择" }}</button
        ><button v-if="selection" @click="chosen = shots.map((s) => s.id)">
          全选</button
        ><select v-if="chosen.length" aria-label="所选镜头状态" :value="''" @change="setShotStatus(($event.target as HTMLSelectElement).value)">
          <option disabled value="">设置 {{chosen.length}} 个镜头状态</option>
          <option v-for="s in ['草稿','制作中','审阅中','已完成']" :value="s" :disabled="!maySetStatus(project,s)">{{s}}</option>
        </select><button v-if="chosen.length" @click="remove(chosen)">
          删除 {{ chosen.length }}</button
        ><span class="grow" /><button
          class="soft"
          :disabled="panel === 2"
          @click="mode = '动态分镜'"
        >
          <Play />动态预览</button
        >
        <dialog ref="help" class="shortcuts">
          <h3>键盘快捷键</h3>
          <p>空格　播放或暂停　　Esc　退出聚焦</p>
          <p>← →　切换镜头　　Delete　删除选中项</p>
          <p>⌘ Z　撤销　　⌘ Shift Z　重做</p>
          <p>⌘ D　复制镜头　　⌘ A　全选镜头</p>
          <p>⌘ S　保存当前稿 / 新图片修订</p>
          <button class="black" @click="help?.close()">关闭</button>
        </dialog>
        <button title="绘镜助手" aria-label="绘镜助手" :aria-expanded="panel===0" @click="panel = panel===0 ? -1 : 0"><Bot />绘镜助手</button>
      </div>
      <div v-if="panel === 2" class="notice">
        分镜脚本编辑中 · 保存后同步到网格
      </div>
      <div v-if="previewDoc" class="preview-bar" role="status">
        <span>
          正在查看旧版本 · 只读 — v{{ previewDoc.version }}《{{ previewDoc.name }}》
        </span>
        <span class="grow" />
        <button class="black" @click="previewDoc = null">回到当前版本</button>
      </div>
      <Grid
        @diff-shot="onDiffPin($event)"
        @diff-hover="onDiffHover($event)"
        @comment-shot="commentShotId = $event; diffShotId = ''"
        :changed-ids="vd.changedIds.value"
        :show-diff="collaborative"
        :diff-summary="vd.diffSummary.value"
        :show-comments="showComments"
        :unresolved="unresolvedByShot"
        :doc="previewDoc ?? a"
        :table="table"
        :notes="showNotes"
        :generator="showGenerator"
        :revisions="showRevisions"
        :cols="cols"
        :locked="locked || !!previewDoc"
        :icons="icons"
        :focus="focus"
        :receive="receive"
        :change="change"
        :add="add"
        :remove="remove"
        :save="save"
        :move="move"
        v-model:panel="panel"
        v-model:chosen="chosen"
        v-model:selection="selection"
        v-model:more="more"
        v-model:drag="drag"
        v-model:editing="editing"
      />
    </main>
    <aside v-if="panel >= 0" class="panel side">
      <div class="row tabs">
        <button
          v-for="(t, i) in tabs" v-show="i !== 1 && i !== 4"
          :title="t"
          :class="{ active: i === panel }"
          
          @click="panel = i"
        >
          <component
            :is="
              [
                Bot,
                MessageCircle,
                FileText,
                SlidersHorizontal,
                Activity,
              ][i]
            "
          /><span>{{ ["助手", "评论", "脚本", "字段", "活动"][i] }}</span></button
        ><button class="tabClose" title="关闭侧栏" aria-label="关闭侧栏" @click="panel = -1"><X /></button>
      </div>
      <h3 v-if="panel !== 0">{{ tabs[panel] }}</h3>
      <BoardChat v-if="panel===0" :key="a.id" :doc="a" :chosen="chosen" :locked="locked || !!previewDoc"/>
      <template v-if="panel === 2">
        <section class="scriptPaperWrap" aria-label="分镜脚本">
          <div class="scriptPaper">
            <div class="scriptDocHead">
              <h3>分镜脚本</h3>
              <span>共 {{ draft.length }} 镜 · {{ scriptTotal.toFixed(1) }} 秒</span>
            </div>
            <article v-for="(row, i) in draft" :key="row.id" class="scriptShot">
              <div class="scriptRail">
                {{ i + 1 }}
                <label class="scriptSec">
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    :aria-label="'镜头 ' + (i + 1) + ' 时长（秒）'"
                    v-model.number="row.sec"
                  />s
                </label>
              </div>
              <div class="scriptShotBody">
                <template v-for="k in a.order" :key="k">
                  <label
                    v-if="k !== 'sec' && !chipFields.has(k) && fieldShown(i, k)"
                    class="scriptLine"
                    :class="'scriptF-' + k"
                  >
                    <textarea
                      rows="1"
                      :data-script-field="i + ':' + k"
                      :aria-label="'镜头 ' + (i + 1) + ' ' + fields[k]"
                      :placeholder="fields[k] + '…'"
                      v-model="row[k]"
                    />
                  </label>
                  <span
                    v-else-if="chipFields.has(k) && fieldShown(i, k)"
                    class="scriptChipWrap"
                  >
                    <ComboField
                      v-if="k === 'size' || k === 'camera'"
                      variant="chip"
                      :field-key="k"
                      :label="'镜头 ' + (i + 1) + ' ' + fields[k]"
                      :placeholder="fields[k]"
                      :model-value="String(row[k] ?? '')"
                      @update:model-value="row[k] = $event"
                    />
                    <span v-else class="scriptChip" :class="'scriptChip-' + k">
                      <input
                        :data-script-field="i + ':' + k"
                        :aria-label="'镜头 ' + (i + 1) + ' ' + fields[k]"
                        :placeholder="fields[k]"
                        v-model="row[k]"
                      />
                    </span>
                    <span
                      v-if="a.shots[i] && String(row[k] ?? '') !== String(a.shots[i][k] ?? '')"
                      class="scriptDirtyDot"
                    ></span>
                  </span>
                </template>
                <button
                  v-for="k in a.order.filter((key) => key !== 'sec' && !fieldShown(i, key))"
                  :key="'ghost-' + k"
                  class="scriptGhost"
                  :class="'scriptG-' + k"
                  @click="addField(i, k)"
                >
                  ＋ {{ fields[k] }}
                </button>
                <span v-for="f in a.customFields || []" :key="'custom-' + f.id" class="scriptChipWrap">
                  <span class="scriptCustomName">{{ f.name }}</span>
                  <ComboField
                    variant="chip"
                    :field-key="'custom:' + f.name"
                    :label="'镜头 ' + (i + 1) + ' ' + f.name"
                    :placeholder="f.name + ' 未填'"
                    :model-value="row.customValues?.[f.id] || ''"
                    @update:model-value="(row.customValues ||= {})[f.id] = $event"
                  />
                  <span
                    v-if="a.shots[i] && String(row.customValues?.[f.id] ?? '') !== String(a.shots[i].customValues?.[f.id] ?? '')"
                    class="scriptDirtyDot"
                  ></span>
                </span>
              </div>
            </article>
          </div>
          <div class="scriptPaperFoot">
            <button class="scriptBtn scriptBtnClose" @click="panel = -1">关闭</button>
            <button class="scriptBtn scriptBtnSave" :disabled="!scriptDirty" @click="apply">
              保存脚本<template v-if="scriptDirty"> · {{ scriptDirty }} 处修改</template>
            </button>
          </div>
          <p class="scriptPaperStatus">
            {{ scriptDirty ? "未保存修改 " + scriptDirty + " 处" : "点任意一行就能改，改完保存才生效" }}
          </p>
        </section>
      </template>
      <Fields v-if="panel === 3" :doc="a" :icons="icons" />
    </aside>

    <div v-if="collaborative && !mode" class="boardToggles" role="group" aria-label="评论与差异显隐">
      <button
        class="togglePill"
        :aria-pressed="showComments"
        @click="showComments = !showComments"
      >
        <MessageCircle :size="15" />评论 {{ unresolvedTotal }} 条未解决 · {{ showComments ? "显示中" : "已隐藏" }}
      </button>
    </div>
    <div v-if="diffGroup" class="markPop" role="dialog" aria-label="镜头差异">
      <div class="row"><b class="grow">{{ diffGroup.title }} · {{ vd.diffPair.value?.label }}</b>
</div>
      <p v-for="d in diffGroup.details" :key="d.key" class="markLine">
        <span class="markTag">{{ d.tag }}</span>{{ d.label }}：
        <s v-if="d.left">{{ d.left }}</s><template v-if="d.left && d.right"> → </template>{{ d.right }}
      </p>
    </div>
    <div v-if="commentShotId" class="markPop" role="dialog" aria-label="未解决评论（只读）">
      <div class="row"><b class="grow">未解决评论 · 只读</b>
        <button class="popClose" aria-label="关闭评论" @click="commentShotId = ''"><X :size="16" /></button></div>
      <p v-if="!commentNotes.length" class="markLine">这个镜头没有未解决评论。</p>
      <p v-for="n in commentNotes" :key="n.id" class="markLine">
        <b>{{ n.name }}</b>
        <span v-if="n.version != null && n.version < a.version" class="fromVer">来自 v{{ n.version }}</span>
        <br />{{ n.text }}
      </p>
      <p class="markHint">发表与解决评论在审阅模式进行。</p>
    </div>

    <div
      v-if="mode"
      class="focus"
      :class="{ frameStudio: mode === '编辑器', animatic: mode === '动态分镜' }"
    >
      <main>
        <div class="row focusbar">
          <button title="退出聚焦" @click="close"><X /></button>
          <div class="switch row">
            <button
              v-for="t in ['编辑器', '动态分镜']"
              :class="{ active: mode === t }"
              @click="if (t !== mode && (!editor || editor.check())) mode = t;"
            >
              {{ t }}
            </button>
          </div>
          <SaveStatusPill />
          <Movie
            ref="movie"
            v-if="mode === '动态分镜' && !locked"
            :doc="a"
            :total="total"
            :captions="captions"
            @pause="pause"
          />
          <button
            :title="
              (mode === '动态分镜' ? previewPanel : inspector)
                ? '收起面板'
                : '展开面板'
            "
            @click="togglePanel"
          >
            <PanelRight />
          </button>
        </div>
        <CanvasEditor
          v-if="mode === '编辑器'"
          ref="editor"
          :key="shot.id + revisionKey"
          :shot="shot" :project-id="project.id" :document-id="a.id"
          @save="image($event)"
          ><div v-if="shot.images.length" class="revisionBar row">
            <button
              title="上一图片修订"
              :disabled="editor?.busy || shot.locked || !shot.rev"
              @click="switchRevision(-1)"
            >
              <ChevronLeft />
            </button>
            <span>R{{ shot.rev + 1 }} / {{ shot.images.length }}</span>
            <button
              title="下一图片修订"
              :disabled="
                editor?.busy ||
                shot.locked ||
                shot.rev + 1 >= shot.images.length
              "
              @click="switchRevision(1)"
            >
              <ChevronRight />
            </button>
            <button v-if="!locked" :disabled="editor?.dirty || editor?.busy"
              :title="editor?.dirty ? '保存修改后可锁定' : shot.locked ? '解锁当前画面' : '锁定当前画面'"
              @click="shot.locked=!shot.locked; store.touch(a)">
              <Lock v-if="shot.locked"/><Unlock v-else/>
            </button>
            <button title="下载当前修订" @click="downloadRevision">
              <Download />
            </button></div
        ></CanvasEditor>
        <div v-else class="stage screeningStage">
          <button class="stagePlay" :class="{running:playback.playing.value}" :aria-label="playback.playing.value?'暂停预览':'播放预览'" @click="play">
            <StagePause v-if="playback.playing.value"/><StagePlay v-else/>
          </button>
          <img v-if="img(shot)" :src="src(img(shot))" /><span v-else>{{
            shot.title || "尚无画面"
          }}</span>
          <span
            class="subtitle-line"
            v-if="mode === '动态分镜' && captions && line"
            >{{ line }}</span
          >
        </div>
        <Timeline
          :showNavigator="!previewPanel"
          @edit="focus(shots[$event])"
          @cue="showCue"
          v-if="mode === '动态分镜'"
          :doc="a"
          :playback="playback"
          :index="index"
          :locked="locked"
          :total="total"
          :jump="jump"
          :drop="drop"
          v-model:drag="drag"
        />
      </main>
      <aside
        class="panel"
        v-show="mode === '动态分镜' ? previewPanel : inspector"
      >
        <div class="frameHead">
          <div class="row">
            <select
              class="grow"
              aria-label="选择镜头"
              :value="index"
              @change="
                jump(Number(($event.target as HTMLSelectElement).value));
                ($event.target as HTMLSelectElement).value = String(index);
              "
            >
              <option v-for="(frame, i) in shots" :key="frame.id" :value="i">
                镜头 {{ i + 1
                }}{{
                  frame.title && frame.title !== "镜头 " + (i + 1)
                    ? " · " + frame.title
                    : ""
                }}
              </option>
            </select>
            <button
              v-if="collaborative && mode === '编辑器'"
              title="查看镜头评论"
              @click="
                close();
                if (!mode) enterReview(shot.id);
              "
            >
              <MessageCircle />{{ commentCounts.get(shot.id) || 0 }}
            </button>
            <button
              title="上一镜"
              :disabled="editor?.busy || index === 0"
              @click="jump(index - 1)"
            >
              <ChevronLeft />
            </button>
            <button
              title="下一镜"
              :disabled="editor?.busy || index === shots.length - 1"
              @click="jump(index + 1)"
            >
              <ChevronRight />
            </button>
          </div>
          <!-- 右侧镜头信息只报镜头位置；保存状态只在聚焦顶栏 SaveStatusPill 一处，
               动态预览不写「正在编辑」，画布未保存提示只属编辑器（2026-12-28 Julian 追加验收） -->
          <small class="focusContext">{{ mode === "动态分镜" ? "预览第" : "正在编辑第" }} {{ index + 1 }} / {{ shots.length }} 镜 · {{ shot?.title || "未命名镜头" }}</small>
          <small v-if="mode === '编辑器' && editor?.dirty">画布尚未保存</small>
          <div v-if="mode === '编辑器'" class="row filters shotModes">
            <button class="on" aria-pressed="true">生成画面</button>
            <button @click="openScriptPanel">脚本与运镜</button>
          </div>
        </div>
        <details class="frameCopy" v-if="mode==='编辑器'">
          <summary><b>文本</b><span>{{[shot.title,shot.voice,shot.desc].filter(Boolean).join(' · ') || '填写镜头文字'}}</span></summary>
          <label v-for="k in copyKeys" :key="k">{{fields[k]}}
            <ComboField v-if="k === 'size'" field-key="size" :label="'镜头'+fields[k]"
              :model-value="shot.size" @update:model-value="change(shot, 'size', $event)" />
            <textarea v-else rows="1" :aria-label="'镜头'+fields[k]" :value="shot[k]" @input="change(shot,k,($event.target as HTMLTextAreaElement).value)" @blur="editing=''"/>
          </label>
          <label>运镜
            <ComboField field-key="camera" label="镜头运镜"
              :model-value="shot.camera" @update:model-value="change(shot, 'camera', $event)" />
          </label>
          <label v-for="f in a.customFields || []" :key="'copy-' + f.id">{{ f.name }}
            <ComboField :field-key="'custom:' + f.name" :label="'镜头' + f.name"
              :model-value="shot.customValues?.[f.id] || ''"
              @update:model-value="(shot.customValues ||= {})[f.id] = $event; store.touch(a)" />
          </label>
        </details>
        <Generate
          v-if="mode === '编辑器'"
          :key="shot.id + revisionKey"
          :shot="shot"
          :shots="shots"
          :ratio="editor?.ratio"
          @use="editor?.addGenerated($event)"
        />
        <template v-if="mode === '动态分镜'">
          <details class="previewText" open>
            <summary>镜头文本 · {{ shot.sec }} 秒</summary>
            <div class="textFields" @focusin="pause">
              <label v-for="(name, k) in previewFields" :key="k"
                ><span>{{ name }}</span>
                <ComboField v-if="k === 'size'" field-key="size" :label="name" :disabled="locked"
                  :placeholder="'添加' + name" :model-value="shot.size"
                  @update:model-value="shot.size = $event" />
                <textarea
                  v-else
                  :aria-label="name"
                  :disabled="locked"
                  rows="1"
                  :placeholder="'添加' + name"
                  v-model="shot[k]"
                />
              </label>
              <label><span>运镜</span>
                <ComboField field-key="camera" label="运镜" :disabled="locked"
                  placeholder="添加运镜" :model-value="shot.camera"
                  @update:model-value="shot.camera = $event" />
              </label>
              <label v-for="f in a.customFields || []" :key="'preview-' + f.id"><span>{{ f.name }}</span>
                <ComboField :field-key="'custom:' + f.name" :label="f.name" :disabled="locked"
                  :placeholder="'添加' + f.name" :model-value="shot.customValues?.[f.id] || ''"
                  @update:model-value="(shot.customValues ||= {})[f.id] = $event" />
              </label>
            </div>
          </details>
          <Comments v-if="collaborative"
            ref="previewComments"
            :doc="a"
            :shot="shot"
            :key="shot.id"
            :offset="Math.min(shot.sec, Math.max(0, current - start(index)))"
            @locate="locate"
            @pause="pause"
        /></template>
      </aside>
    </div>
  </template>
</template>

<style scoped>
.frameStudio main {
  min-height: 0;
  overflow: hidden;
}
.frameStudio .focusbar {
  flex: none;
  padding: 14px 20px;
}
.frameStudio .focusbar > button {
  background: white;
  border: 1px solid #e6e6e0;
  padding: 9px;
}
.frameStudio .focusbar .switch {
  background: white;
  border-radius: 24px;
  border: 1px solid #e9e9e2;
}
.frameStudio .switch button {
  border-radius: 20px;
  padding: 7px 13px;
}
.frameStudio .switch .active {
  background: #edede8;
  color: #171715;
}
.frameStudio .panel {
  padding: 0;
  background: white;
  box-shadow: -6px 0 18px #28281508;
  overscroll-behavior: contain;
}
.frameStudio .frameHead {
  padding: 16px 18px 0;
  position: sticky;
  top: 0;
  z-index: 3;
  background: white;
  border-bottom: 1px solid #e9e9e3;
}
.revisionBar {
  background: white;
  border: 1px solid #e7e7e0;
  border-radius: 9px;
  font-size: 12px;
  gap: 3px;
  position: absolute;
  bottom: 0;
  left: 0;
  z-index: 1;
}
.revisionBar button {
  padding: 6px;
}
.frameStudio .frameHead select {
  margin: 0;
  background: white;

  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  max-width: 100%;
  min-width: 0;
  flex: 1;
}
.frameHead .row {
  gap: 5px;
}
.frameHead .row > button {
  flex: none;
}
.frameHead .row:first-child button {
  padding: 8px;
  background: #fafaf7;
  border: 1px solid #ebebe5;
}
.frameHead .filters {
  margin: 7px 0 0;
  gap: 20px;
}
.frameHead .filters button {
  font-size: 14px;
  padding: 10px 0;
}
.frameStudio .panel > section:not(.generate) {
  padding: 16px;
}
@media (max-width: 800px) {
  .frameStudio .panel {
    height: 54%;
    border-top: 1px solid #deded8;
  }
  .frameStudio .focusbar {
    padding: 5px 10px;
  }
  .frameStudio .frameHead {
    padding: 8px 12px 0;
  }
  .frameHead .filters {
    margin: 0;
  }
  .frameStudio .focusbar .switch button {
    padding: 4px 8px;
  }
}
@media (max-width: 800px), (max-height: 580px) {
  .frameStudio .frameHead {
    position: static;
  }
  .revisionBar {
    bottom: 0;
    opacity: 0.88;
  }
  .revisionBar button {
    padding: 4px;
  }
}
@media (max-height: 500px) and (min-width: 580px) {
  .frameStudio.focus {
    flex-direction: row;
  }
  .frameStudio .panel {
    width: 42%;
    height: 100%;
  }
}

.animatic main {
  min-height: 0;
  overflow: auto;
}
.animatic .focusbar {
  padding: 10px 16px;
}
.animatic .stage {
  min-height: 140px;
  margin: 0 14px 10px;
}
.animatic .panel {
  padding: 0 18px 14px;
  background: white;
}
.animatic .frameHead {
  position: sticky;
  top: 0;
  z-index: 2;
  background: white;
  padding: 14px 0;
  border-bottom: 1px solid #e6e6df;
}
.animatic .frameHead select {
  margin: 0;
  background: white;
}
.previewText {
  border-bottom: 1px solid #e6e6df;
  padding: 12px 0;
}
.previewText summary {
  cursor: pointer;
  font-weight: 600;
}
.textFields {
  display: grid;
  gap: 4px;
  margin-top: 10px;
}
.textFields label {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.textFields span {
  width: 54px;
  flex: none;
  color: #757671;
  font-size: 12px;
}
.textFields textarea {
  flex: 1;
  padding: 7px 8px;
  background: #f8f8f5;
  border-radius: 5px;
  resize: vertical;
  field-sizing: content;
  max-height: 130px;
}
@media (max-width: 800px) {
  .animatic .focusbar {
    padding: 5px 10px;
  }
  .animatic .panel {
    height: 36%;
    border-top: 1px solid #deded8;
  }
  .animatic .stage {
    min-height: 125px;
  }
  .animatic .frameHead {
    padding: 6px 0;
  }
}
</style>

<style scoped>
.shotModes {display:flex; padding:4px; gap:4px; background:#eef1f6; border-radius:10px; margin:10px 0 16px}
.shotModes button {flex:1; justify-content:center; font-size:13px; padding:9px 5px; color:#526077; border-radius:7px}
.shotModes button[aria-pressed=true] {background:white; color:#2e4e96; font-weight:600; box-shadow:0 1px 4px #192f5318}
</style>

<style scoped>
.frameHead .filters.shotModes {background:none;padding:0;margin:6px 0 0;border-radius:0;gap:24px}
.frameHead .filters.shotModes button {flex:none;background:none;font-size:15px;border-radius:0;color:#858582;padding:11px 0;border-bottom:2px solid transparent}
.frameHead .filters.shotModes .on {color:#161616;border-color:#181818;font-weight:650}
.frameHead .filters.shotModes .backScript {font-size:12px;color:#686866}
</style>
<style scoped>
.frameCopy {padding:11px 18px;border-bottom:1px solid #e9e9e4;font-size:13px}
.frameCopy summary {cursor:pointer;display:flex;gap:12px;align-items:center}
.frameCopy summary::-webkit-details-marker{display:none}
.frameCopy summary b,.frameCopy label {color:#73736d;font-size:12px}
.frameCopy summary span {flex:1;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.frameCopy summary:after {content:'⌄';padding:2px 7px 5px;border-radius:5px;background:#f6f6f3}
.frameCopy[open] summary:after {transform:rotate(180deg)}
.frameCopy label {display:grid;grid-template-columns:44px 1fr;align-items:center;margin:8px 0}
.frameCopy textarea {field-sizing:content;min-width:0;padding:8px;color:#242421;line-height:1.5;border:1px solid #edede8;border-radius:7px}
</style>

<style scoped>
</style>

<style scoped>
.screeningStage{position:relative;isolation:isolate}
.stagePlay{position:absolute;inset:0;display:grid;place-items:center;width:100%;height:100%;background:transparent!important;z-index:2;opacity:0;transition:opacity .15s}
.stagePlay:hover,.stagePlay:focus-visible{opacity:1}
.stagePlay.running:hover:not(:focus-visible){animation:fadePlay 1s ease-out forwards}
@keyframes fadePlay{0%,35%{opacity:1}100%{opacity:0}}
.stagePlay svg{background:#141414b8;border:1px solid #ffffff60;color:white;border-radius:50%;width:52px;height:52px;padding:14px}
.frameHead button[aria-expanded=true]{background:#eee}
</style>

<style scoped>
.assistantHeading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}
.assistantHeading h3{margin:0;font-size:18px}
.panel.side:has(.boardChat){display:flex;flex-direction:column;overflow:hidden}
.panel.side:has(.boardChat)>.tabs,.panel.side:has(.boardChat)>h3{flex:none}
</style>

<style scoped>
/* 侧栏分段控件贴近助手原型：玻璃底、图标加文字标签。 */
.panel.side > .tabs {
  gap: 2px;
  padding: 3px;
  border: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 12px;
  background: rgba(246, 246, 241, 0.72);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
}
.panel.side > .tabs button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 38px;
  padding: 0 6px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ds-muted, #5f625c);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.panel.side > .tabs button svg { width: 16px; height: 16px; flex: none; }
.panel.side > .tabs button.active {
  background: #fff;
  color: var(--ds-ink, #242423);
  box-shadow: 0 1px 4px rgba(24, 26, 40, 0.1);
}
.panel.side > .tabs .tabClose { flex: none; width: 40px; padding: 0; }
@media (prefers-reduced-motion: reduce) {
  .panel.side > .tabs button { transition: none !important; }
}
</style>

<style scoped>
/* 分镜脚本面板：与绘镜助手、字段设置同一套浅色玻璃。 */
.scriptPanel {
  padding: 16px;
  border: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 20px;
  background:
    radial-gradient(420px 240px at 88% -60px, rgba(49, 91, 219, 0.16), transparent 65%),
    radial-gradient(360px 260px at -80px 108%, rgba(29, 122, 76, 0.1), transparent 65%),
    linear-gradient(168deg, #f4f6fb 0%, #f6f6f1 46%, #f2f4ef 100%);
  box-shadow: 0 18px 44px rgba(24, 26, 40, 0.1);
}
.scriptHead { display: flex; align-items: flex-end; gap: 10px; padding: 2px 4px 4px; }
.scriptHead p { flex: 1; margin: 0; font-size: 13px; line-height: 1.55; color: var(--ds-muted, #5f625c); }
.scriptHead span { flex: none; font-size: 13px; color: var(--ds-muted, #5f625c); font-variant-numeric: tabular-nums; }
.scriptCard {
  margin-top: 12px;
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 2px 10px rgba(24, 26, 40, 0.04);
  overflow: hidden;
  transition: box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptCard.open { box-shadow: 0 10px 28px rgba(24, 26, 40, 0.09); }
.scriptCardHead {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
}
.scriptThumb { flex: none; width: 56px; height: 38px; border-radius: 9px; object-fit: cover; }
.scriptThumbFallback {
  background:
    radial-gradient(circle at 50% 38%, #fff3d6 0 6px, rgba(255, 243, 214, 0) 7px),
    linear-gradient(180deg, #f7c98b 0%, #e88ca0 42%, #5b7fb8 43%, #33507e 100%);
}
.scriptShotMain { flex: 1; min-width: 0; }
.scriptShotMain b {
  display: block; font-size: 15px; line-height: 1.4;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.scriptShotMain small {
  display: block; margin-top: 2px; font-size: 13px; color: var(--ds-muted, #5f625c);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.scriptDur {
  flex: none; min-height: 28px; padding: 0 10px;
  display: flex; align-items: center;
  border-radius: 999px; background: rgba(36, 36, 35, 0.05);
  color: var(--ds-ink-2, #3d3f3c); font-size: 13px; font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.scriptChev { flex: none; color: #9a9d96; transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1); }
.scriptCard.open .scriptChev { transform: rotate(180deg); }
.scriptBody { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 280ms cubic-bezier(0.22, 1, 0.36, 1); }
.scriptCard.open .scriptBody { grid-template-rows: 1fr; }
.scriptBodyIn { overflow: hidden; min-height: 0; }
.scriptFields { padding: 2px 12px 12px; display: flex; flex-direction: column; }
.scriptField {
  display: flex; gap: 10px; padding: 8px; border-radius: 12px;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptField:hover { background: rgba(255, 255, 255, 0.75); }
.scriptField:focus-within { background: #fff; box-shadow: 0 0 0 2px rgba(49, 91, 219, 0.28); }
.scriptFlabel {
  flex: none; width: 64px; padding-top: 3px;
  display: flex; align-items: flex-start; gap: 6px;
  font-size: 13px; font-weight: 600; color: var(--ds-muted, #5f625c);
}
.scriptDot { flex: none; width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; }
.scriptField textarea, .scriptField input {
  flex: 1; min-width: 0; padding: 0;
  border: 0; outline: none; resize: none; background: transparent;
  font: inherit; font-size: 15px; line-height: 1.65; color: var(--ds-ink, #242423);
  field-sizing: content;
}
.scriptEdited {
  flex: none; width: 7px; height: 7px; margin-top: 8px; border-radius: 50%;
  background: var(--ds-accent, #315bdb); opacity: 0; transform: scale(0.4);
  transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptField.dirty .scriptEdited { opacity: 1; transform: scale(1); }
.scriptAddRow { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px; }
.scriptAdd {
  min-height: 36px; padding: 0 12px;
  border: 1px dashed rgba(36, 36, 35, 0.22); border-radius: 999px;
  background: transparent; color: var(--ds-muted, #5f625c);
  font-size: 13px; font-weight: 600;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptAdd:hover {
  background: var(--ds-accent-soft, #edf2ff);
  color: var(--ds-accent, #315bdb);
  border-color: rgba(49, 91, 219, 0.4);
  border-style: solid;
}
.scriptFoot {
  position: sticky; bottom: 0;
  display: flex; align-items: center; gap: 10px;
  margin-top: 14px; padding: 10px;
  border: 1px solid rgba(255, 255, 255, 0.7); border-radius: 18px;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(28px);
  -webkit-backdrop-filter: blur(28px);
  box-shadow: 0 10px 28px rgba(24, 26, 40, 0.1);
}
.scriptStatus {
  flex: 1; min-width: 0; font-size: 13px; color: var(--ds-muted, #5f625c);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.scriptCancel {
  min-height: 42px; padding: 0 16px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: #fff; color: var(--ds-ink-2, #3d3f3c);
  font-size: 15px; font-weight: 600;
}
.scriptSave {
  min-height: 42px; padding: 0 22px;
  border: 0; border-radius: 999px;
  background: var(--ds-accent, #315bdb); color: #fff;
  font-size: 15px; font-weight: 600;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptSave:hover:not(:disabled) { transform: translateY(-1px); }
.scriptSave:disabled { background: #e3e3dc; color: #8f9189; }
@media (prefers-reduced-motion: reduce) {
  .scriptPanel * { transition: none !important; }
}
</style>

<style scoped>
/* 分镜脚本面板 v2：剧本纸面（参考 Boords，Julian 2026-12-27 验收）。 */
.scriptPaper {
  border: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 18px;
  background: #faf8f2;
  box-shadow: 0 14px 36px rgba(60, 50, 20, 0.08);
  padding: 20px 18px 8px;
}
.scriptDocHead {
  display: flex; align-items: baseline; gap: 10px;
  padding: 0 2px 14px;
  border-bottom: 1px solid rgba(36, 36, 35, 0.1);
}
.scriptDocHead h3 { margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
.scriptDocHead span {
  margin-left: auto; font-size: 13px; color: #8a8d86;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.scriptShot { display: flex; gap: 14px; padding: 18px 2px; }
.scriptShot + .scriptShot { border-top: 1px solid rgba(36, 36, 35, 0.06); }
.scriptRail {
  flex: none; width: 34px; padding-top: 4px; text-align: right;
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font-size: 13px; font-weight: 700;
}
.scriptSec {
  display: flex; align-items: baseline; justify-content: flex-end; gap: 1px;
  margin-top: 4px; font-weight: 400; font-size: 11px; color: #8a8d86;
}
.scriptSec input {
  width: 34px; padding: 0; border: 0; outline: none; background: transparent;
  font: inherit; color: inherit; text-align: right;
  font-variant-numeric: tabular-nums;
}
.scriptSec input:focus { color: var(--ds-ink, #242423); }
.scriptShotBody { flex: 1; min-width: 0; border-left: 2px solid var(--ds-ink, #242423); padding-left: 16px; }
.scriptLine {
  display: block; margin: 0 -8px; padding: 3px 8px; border-radius: 8px;
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptLine:hover { background: rgba(255, 255, 255, 0.8); }
.scriptLine:focus-within { background: #fff; box-shadow: 0 0 0 2px rgba(49, 91, 219, 0.25); }
.scriptLine textarea {
  width: 100%; padding: 0; border: 0; outline: none; resize: none; background: transparent;
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, "PingFang SC", monospace;
  font-size: 15px; line-height: 1.75; field-sizing: content;
}
.scriptF-title textarea { color: #c2606a; font-weight: 700; }
.scriptF-voice textarea { color: #c07a2e; }
.scriptF-desc textarea { color: #3a7ca5; }
.scriptF-sound textarea { color: #c07a2e; }
.scriptF-dialogue textarea { color: var(--ds-ink, #242423); }
.scriptF-sub textarea { color: #7a9bb8; }
.scriptChip {
  display: inline-flex; align-items: center;
  min-height: 28px; margin: 3px 6px 3px 0; padding: 0 12px;
  border-radius: 999px;
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, "PingFang SC", monospace;
  font-size: 13px;
  transition: filter 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptChip:hover { filter: brightness(0.96); }
.scriptChip input {
  min-width: 2em; padding: 0; border: 0; outline: none; background: transparent;
  font: inherit; color: inherit; field-sizing: content;
}
.scriptChip-size { background: #e3efe0; color: #3d6b34; }
.scriptChipWrap { display: inline-flex; align-items: flex-start; gap: 4px; margin: 3px 6px 3px 0; vertical-align: top; }
.scriptCustomName { font-size: 12px; font-weight: 600; color: #5f625c; padding-top: 7px; white-space: nowrap; }
.scriptChip-camera { background: #e8e8e4; color: #55584f; }
.scriptChip-cast { background: #f6e3d3; color: #9a5a2e; }
.scriptDirtyDot {
  flex: none; width: 7px; height: 7px; margin-left: 8px;
  border-radius: 50%; background: var(--ds-accent, #315bdb);
}
.scriptGhost {
  display: block; width: 100%; padding: 3px 0;
  border: 0; background: transparent; text-align: left;
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, "PingFang SC", monospace;
  font-size: 15px; line-height: 1.75; opacity: 0.42;
  transition: opacity 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptGhost:hover { opacity: 0.85; }
.scriptG-voice, .scriptG-sound { color: #c07a2e; }
.scriptG-dialogue { color: var(--ds-ink, #242423); }
.scriptG-sub { color: #7a9bb8; }
.scriptG-cast { color: #9a5a2e; }
.scriptG-size { color: #3d6b34; }
.scriptG-camera { color: #55584f; }
.scriptG-title { color: #c2606a; }
.scriptG-desc { color: #3a7ca5; }
.scriptPaperFoot { display: flex; gap: 12px; margin-top: 14px; }
.scriptBtn {
  flex: 1; min-height: 52px; border-radius: 14px;
  font-size: 16px; font-weight: 700;
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.scriptBtnClose { border: 0; background: #efeee9; color: var(--ds-ink, #242423); }
.scriptBtnClose:hover { background: #e6e5de; }
.scriptBtnSave { border: 0; background: #f0d9ae; color: #8a6d3b; }
.scriptBtnSave:not(:disabled) { background: #e8b34b; color: #4a3405; }
.scriptBtnSave:not(:disabled):hover { transform: translateY(-1px); }
.scriptPaperStatus {
  margin: 10px 2px 0; min-height: 18px;
  font-size: 13px; color: #8a8d86; text-align: center;
}
@media (prefers-reduced-motion: reduce) {
  .scriptPaperWrap * { transition: none !important; }
}
</style>

<style scoped>
/* 版本面板打开时顶栏换行、主区可收缩，面板不被推出屏幕。 */
.board { min-width: 0; }
.board header > .row { flex-wrap: wrap; min-width: 0; }
.board header .grow { min-width: 0; }
/* 团队版旧版本只读预览黄条（原型 v2）。 */
.preview-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin: 0 0 12px;
  padding: 10px 14px;
  border-radius: 12px;
  background: #fdf3e0;
  border: 1px solid rgba(146, 87, 21, 0.35);
  color: #925715;
  font-size: 13px;
  font-weight: 600;
}
.preview-bar .grow { flex: 1; }
.preview-bar button {
  min-height: 36px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: #161617;
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
</style>

<style scoped>
/* 极简轮次版修正版：左下角全局开关 + 只读标记弹窗。字号颜色写死防黑块。 */
.boardToggles{position:fixed;left:16px;bottom:16px;z-index:60;display:flex;gap:8px;flex-wrap:wrap}
.boardToggles .togglePill{display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,.92);backdrop-filter:blur(16px);color:#242423;border:1px solid rgba(36,36,35,.16);border-radius:999px;padding:8px 14px;min-height:38px;font-size:13px;font-weight:600;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.14)}
.boardToggles .togglePill[aria-pressed="true"]{background:#edf2ff;color:#315bdb;border-color:rgba(49,91,219,.4)}
.boardToggles .togglePill:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.markPop{position:fixed;left:16px;bottom:66px;z-index:61;width:min(380px,calc(100vw - 32px));max-height:50vh;overflow:auto;background:rgba(255,255,255,.95);backdrop-filter:blur(20px);border:1px solid rgba(36,36,35,.14);border-radius:16px;box-shadow:0 16px 48px rgba(0,0,0,.2);padding:14px 16px;color:#242423}
.markPop b{font-size:14px}
.markPop .popClose{background:#fff;color:#242423;border:1px solid rgba(36,36,35,.14);border-radius:8px;min-height:32px;padding:4px 8px;cursor:pointer}
.markPop .popClose:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.markLine{font-size:13px;line-height:1.6;margin:8px 0;color:#3d3f3c;overflow-wrap:anywhere}
.markTag{display:inline-block;background:#fdf3e0;color:#925715;font-size:11px;font-weight:700;border-radius:6px;padding:2px 7px;margin-right:6px}
.fromVer{display:inline-block;background:#fdf3e0;color:#925715;font-size:11px;font-weight:700;border-radius:999px;padding:1px 7px;margin-left:6px}
.markHint{font-size:12px;color:#5f625c;margin:10px 0 0}
@media (max-width:640px){.boardToggles{left:10px;bottom:10px}.markPop{left:10px;bottom:60px}}
</style>
