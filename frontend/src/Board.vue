<script setup lang="ts">
import { collaborative, availableStatuses } from "./api/creationMode";
import { suppressNextSave, failed as saveFailed, pending as savePending } from "./api/workspace";
import { subtitleAt } from "./composables/timing";
import { maySetStatus, type Project } from "./api/projectRoles";
import { demo } from "./api/client";
import Transfer from "./components/Transfer.vue";
import { src, notify, read, download } from "./storage/media";
import Assistant from "./components/ai/Assistant.vue";
import DesignSelect from "./components/ui/DesignSelect.vue";
import { useSaveLabel } from "./composables/useSaveLabel";
import Library from "./components/assets/Library.vue";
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
  Images,
  SlidersHorizontal,
  Activity,
  Type,
} from "lucide-vue-next";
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
// 10.3：分镜网格/镜头表也必须能直接确认保存状态，不依赖左下角全局小徽标。
const saveLabel = useSaveLabel();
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
const { counts: commentCounts } = provideDiscussion(a.id, undefined, a);
const inspector = ref(true),
  toolTab = ref(0);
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
  elements = ref(false),
  selection = ref(false),
  chosen = ref<string[]>([]),
  more = ref(""),
  drag = ref(""),
  undo = ref<string[]>([]);
const viewMenu = ref<HTMLElement>();
const showNotes = ref(true),
  showGenerator = ref(false),
  showRevisions = ref(false);
const lastPanel = ref(0);
watch(panel, (v) => {
  if (v >= 0 && v !== 2) lastPanel.value = v;
});
function openView() {
  const menu = viewMenu.value!;
  const box = menu.previousElementSibling!.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(innerWidth - 254, box.left)) + "px";
  menu.style.top =
    Math.max(8, Math.min(innerHeight - 246, box.bottom + 6)) + "px";
  menu.togglePopover();
}
const locked = computed(() => panel.value === 2 || review.value);
function afterAssistant(){
 resetEditing()
 if(integrated)panel.value=0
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
  showRail.value = false;
  elements.value = false;
  toolTab.value = 0;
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
import Revisions from "./components/assets/Revisions.vue";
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
const linkRole = ref("参考图");
function attachAsset(e: Event) {
  const input = e.target as HTMLSelectElement;
  if (input.value) {
    save();
    (shot.value.attachments ??= []).push({
      key: input.value,
      role: linkRole.value,
    });
    store.d.catalog[input.value].used = Date.now();
    input.value = "";
    store.touch(a, "关联素材");
  }
}
const editor = ref<InstanceType<typeof CanvasEditor>>();
const copyKeys = ["title","voice","desc","size","cast","sound"] as const;
const elementQuery=ref("");
const sourceTab=ref("本分镜");
const frameKeys=computed(()=>new Set(shots.value.map(s=>s.images[s.rev]).filter(Boolean)));
const elementImages=computed(()=>store.d.assets.filter(k=>{
  const file=store.d.catalog[k];
  return file && (sourceTab.value==="全部图片" || frameKeys.value.has(k)) && !file.trash && file.type.startsWith("image/") && file.name.toLowerCase().includes(elementQuery.value.trim().toLowerCase())
}));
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
import { Film, Lock, Unlock, Play as StagePlay, Pause as StagePause } from "lucide-vue-next";
const showRail = ref(false);
const rail = ref<HTMLElement>();
watch([rail,index,inspector], () => {
  const row = rail.value;
  const active = row?.children[index.value] as HTMLElement | undefined;
  if (row && active) row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth)/2;
}, {flush:"post"});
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
const tabs = ["绘镜助手", "评论", "分镜脚本", "图像", "字段设置", "活动"];
const draft = ref<Shot[]>([]),
  editing = ref("");
const library = computed(() => [
  ...new Set<string>(
    store.d.docs.flatMap((b) => b.shots.flatMap((s) => s.images)),
  ),
]);
watch(panel, (v) => {
  if (v === 2) {
    draft.value = JSON.parse(JSON.stringify(a.shots));
    selection.value = false;
    chosen.value = [];
    more.value = "";
  }
});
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
                @restored="resetEditing"
                :doc="a"
                :disabled="locked"
              /><DesignSelect
                class="status-select"
                label="分镜状态"
                v-model="a.status"
                :disabled="locked"
                :options="availableStatuses(a.status).map((s) => ({ value: s, label: s, disabled: !maySetStatus(project, s), hint: !maySetStatus(project, s) ? '当前角色不可设置' : undefined }))"
                @change="changeStatus"
              /><small><Clock3 />{{ time(total) }}</small>
              <span class="boardContext" role="status" aria-label="当前镜头与保存状态">
                <b>当前镜头 {{ index + 1 }} / {{ shots.length }}</b>
                <span>{{ shot?.title || "未命名镜头" }}</span>
                <span class="boardSave" :class="{ failed: saveFailed, pending: savePending && !saveFailed }">{{ saveLabel }}</span>
                <button v-if="saveFailed && !demo" class="boardSaveRetry" @click="void store.saveNow().catch(() => {})">重试保存</button>
              </span>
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
        <button title="显示选项" :disabled="locked" @click="openView">
          <Eye />
        </button>
        <div class="viewOptions" ref="viewMenu" popover>
          <strong>显示选项</strong>
          <template v-if="!table">
            <label
              >画面提示词<input type="checkbox" v-model="showGenerator"
            /></label>
            <label
              >脚本与镜头信息<input type="checkbox" v-model="showNotes"
            /></label>
            <label
              >图片版本与锁定<input type="checkbox" v-model="showRevisions"
            /></label>
            <button
              @click="
                showNotes =
                  showGenerator =
                  showRevisions =
                    !(showNotes || showGenerator || showRevisions)
              "
            >
              {{
                showNotes || showGenerator || showRevisions
                  ? "只看画面"
                  : "全部展开"
              }}
            </button>
          </template>
          <button
            @click="
              panel = 4;
              viewMenu?.hidePopover();
            "
          >
            <SlidersHorizontal />字段与顺序
          </button>
        </div>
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
        ><button v-if="chosen.length" @click="remove(chosen)">
          删除 {{ chosen.length }}</button
        ><span class="grow" /><button
          :disabled="locked"
          @click="add(shots.length)"
        >
          <Plus />添加镜头</button
        ><button
          class="soft"
          :disabled="panel === 2"
          @click="mode = '动态分镜'"
        >
          <Play />动态预览</button
        ><button title="快捷键" @click="help?.showModal()">⌘</button>
        <dialog ref="help" class="shortcuts">
          <h3>键盘快捷键</h3>
          <p>空格　播放或暂停　　Esc　退出聚焦</p>
          <p>← →　切换镜头　　Delete　删除选中项</p>
          <p>⌘ Z　撤销　　⌘ Shift Z　重做</p>
          <p>⌘ D　复制镜头　　⌘ A　全选镜头</p>
          <p>⌘ S　保存当前稿 / 新图片修订</p>
          <button class="black" @click="help?.close()">关闭</button>
        </dialog>
        <button title="绘镜助手" aria-label="绘镜助手" @click="panel = 0"><Bot />绘镜助手</button
        ><button title="侧栏" aria-label="切换分镜侧栏" :aria-expanded="panel >= 0" @click="panel = panel < 0 ? lastPanel : -1">
          <PanelRight />
        </button>
      </div>
      <div v-if="panel === 2" class="notice">
        分镜脚本编辑中 · 保存后同步到网格
      </div>
      <div class="shotContextBar" aria-label="当前镜头快捷操作">
        <button title="上一镜" :disabled="index === 0" @click="jump(index - 1)"><ChevronLeft /></button>
        <strong>第 {{ index + 1 }} 镜 · {{ shot?.title || "未命名镜头" }}</strong>
        <span>{{ shot?.sec || 0 }} 秒 · {{ shot?.size || "未设景别" }} · {{ shot?.camera || "未设运镜" }}</span>
        <button title="下一镜" :disabled="index === shots.length - 1" @click="jump(index + 1)"><ChevronRight /></button>
        <span class="grow" />
        <button :disabled="locked || !shot" @click="focus(shot)"><Pencil />画面设计</button>
        <button :disabled="locked || !shot" @click="panel = 3"><Images />素材与图层</button>
        <button :disabled="panel === 2" @click="mode = '动态分镜'"><Play />动态预览</button>
      </div>
      <Grid
        @review="enterReview"
        :doc="a"
        :table="table"
        :notes="showNotes"
        :generator="showGenerator"
        :revisions="showRevisions"
        :cols="cols"
        :locked="locked"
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
          v-for="(t, i) in tabs" v-show="collaborative || (i !== 1 && i !== 5)"
          :title="t"
          :class="{ active: i === panel }"
          :disabled="panel === 2 && (i === 1 || i === 5)"
          @click="i === 1 || i === 5 ? enterReview('', i === 5) : (panel = i)"
        >
          <component
            :is="
              [
                Bot,
                MessageCircle,
                FileText,
                Images,
                SlidersHorizontal,
                Activity,
              ][i]
            "
          /></button
        ><button title="关闭侧栏" @click="panel = -1"><X /></button>
      </div>
      <h3 v-if="panel !== 0">{{ tabs[panel] }}</h3>
      <template v-if="panel === 0">
        <div class="shotModes" aria-label="镜头工作区">
          <button aria-pressed="true" @click="panel = 2">脚本与运镜</button>
          <button :disabled="chosen.length > 0 || !shot" :title="chosen.length ? '请先退出多选' : '编辑当前镜头画面'" @click="focus(shot)">画面设计</button>
        </div>
        <Assistant :doc="a" :chosen="chosen" @applied="afterAssistant" />
      </template>
      <template v-if="panel === 2">
        <div class="draft" v-for="(s, i) in draft">
          <strong>镜头 {{ i + 1 }}</strong
          ><label v-for="k in a.order" :class="k"
            >{{ fields[k]
            }}<input
              v-if="k === 'sec'"
              type="number"
              v-model.number="s.sec"
            /><textarea v-else rows="1" v-model="s[k]" />
          </label>
        </div>
        <div class="row save">
          <button @click="panel = -1">取消</button
          ><button class="black" @click="apply">保存脚本</button>
        </div>
      </template>
      <template v-if="panel === 3">
        <section class="imagePanelIntro" aria-label="素材与图层说明">
          <strong>当前镜头 {{ index + 1 }} · {{ shot?.title || "未命名镜头" }}</strong>
          <p><b>图层</b>是已经放进画布、可移动/删除的内容；<b>素材</b>是素材库或已有镜头中的来源图片。关联素材只建立引用，不改变画面；从素材库选图会替换当前画面，添加图层请进入画布。</p>
          <button class="black" @click="focus(shot)">
            打开画布编辑图层 · 镜头 {{ index + 1 }}
          </button>
        </section>
        <hr />
        <details class="shot-extra"><summary>图片修订记录</summary><Revisions
          :shot="shot"
          :readonly="locked"
          :key="shot.id + ':' + shot.images.length"
          @change="
            save();
            store.touch(a);
          "
        />
        </details>
        <details class="shot-extra"><summary>关联素材（仅引用，不改画面） · {{ shot.attachments.length }}</summary>
        <div class="row wrap" v-if="!locked">
          <select v-model="linkRole">
            <option
              v-for="role in [
                '参考图',
                '角色',
                '场景',
                '道具',
                '音频',
                '视频',
                '背景音乐',
                '附件',
              ]"
            >
              {{ role }}
            </option>
          </select>
          <select @change="attachAsset">
            <option value="">关联素材…</option>
            <option
              v-for="key in store.d.assets.filter(
                (k) => !store.d.catalog[k].trash,
              )"
              :value="key"
            >
              {{ store.d.catalog[key].name }}
            </option>
          </select>
        </div>
        <div class="row" v-for="(link, i) in shot.attachments">
          {{ link.role }} · {{ store.d.catalog[link.key]?.name }}
          <button v-if="!locked" @click="save(); shot.attachments.splice(i, 1)">
            解除
          </button>
        </div>
        </details><section class="imageSource" aria-label="从素材库替换当前画面">
          <strong>从素材库替换当前画面</strong>
          <small>点击图片会成为当前镜头的画面；这不是新增图层。需要叠加文字、标注或第二张图时，请打开画布添加图层。</small>
          <Library picker @pick="image($event)" />
        </section>
        <details>
          <summary>已有镜头（选图替换当前画面）</summary>
          <div class="gallery">
            <img v-for="k in library" :src="src(k)" @click="image(k)" />
          </div>
        </details>
      </template>
      <Fields v-if="panel === 4" :doc="a" :icons="icons" />
    </aside>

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
          :shot="shot"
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
            <button v-if="mode==='编辑器' && shots.length>1" title="切换镜头缩略图" :aria-expanded="showRail" @click="showRail=!showRail"><Film/></button>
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
          <small class="focusContext">正在编辑第 {{ index + 1 }} / {{ shots.length }} 镜 · {{ shot?.title || "未命名镜头" }} · {{ saveLabel }}</small>
          <small v-if="editor?.dirty">画布图层尚未保存</small>
          <div v-if="mode === '编辑器'" class="row filters shotModes">
            <button :class="{on:!elements}" :aria-pressed="!elements" @click="elements=false">生成画面</button>
            <button :class="{on:elements}" :aria-pressed="elements" @click="elements=true">图层与素材</button>
            <span class="grow"></span>
            <button class="backScript" @click="openScriptPanel">脚本与运镜</button>
          </div>
        </div>
        <nav v-if="showRail && mode==='编辑器' && shots.length>1" ref="rail" class="shotRail" aria-label="切换编辑镜头">
          <button v-for="(frame,i) in shots" :key="frame.id" :aria-current="i===index" :title="frame.title" :aria-label="'编辑第 '+(i+1)+' 镜'" @click="jump(i); if(index===i) showRail=false">
            <img v-if="img(frame)" :src="src(img(frame))" loading="lazy" alt=""/><span>{{i+1}}</span>
          </button>
        </nav>
        <details class="frameCopy" v-if="mode==='编辑器'">
          <summary><b>文本</b><span>{{[shot.title,shot.voice,shot.desc].filter(Boolean).join(' · ') || '填写镜头文字'}}</span></summary>
          <label v-for="k in copyKeys" :key="k">{{fields[k]}}
            <textarea rows="1" :aria-label="'镜头'+fields[k]" :value="shot[k]" @input="change(shot,k,($event.target as HTMLTextAreaElement).value)" @blur="editing=''"/>
          </label>
        </details>
        <section v-if="elements && mode==='编辑器'" class="stack elementShelf">
          <div class="row"><strong class="grow">画布图层 · {{editor?.layers.length}}</strong>
          <button :disabled="!editor?.canUndo || editor?.busy" @click="editor?.undo()">撤销</button></div>
          <small v-if="!editor?.layers.length">画布尚无图层，请从下方选择素材添加。</small>
          <button v-for="layer in editor?.layers" :key="layer.index" class="row layer" :class="{active:editor?.selected===layer.index}" @click="editor?.selectLayer(layer.index)">
            <img v-if="layer.key" :src="src(layer.key)" alt=""/>
            <span>{{layer.label}}</span><small>{{layer.base?'底图图层':'叠加图层'}}</small>
          </button>
          <button v-if="editor && editor.selected>=0" class="soft" :disabled="shot.locked || editor.busy" @click="editor?.remove()">移除选中项</button>
          <hr/>
          <strong>选择素材添加为图层</strong><small>先预览素材，确认后才会把素材加入当前画布图层；素材库原图不会被改动。</small>
          <div class="row libraryFilter"><button v-for="name in ['本分镜','全部图片']" :aria-pressed="sourceTab===name" @click="sourceTab=name">{{name}}</button></div>
          <input type="search" v-model="elementQuery" placeholder="搜索图片名称" />
          <div class="elementPictures">
            <button v-for="k in elementImages" :key="k" @click="editor?.add(k)" :title="store.d.catalog[k].name"><img :src="src(k)" alt=""/><span>{{store.d.catalog[k].name}}</span></button>
          </div>
          <small v-if="!elementImages.length">没有匹配图片，可用画布下方的上传按钮选择本机文件。</small>
        </section>
        <Generate
          v-model:tab="toolTab"
          v-if="mode === '编辑器'" v-show="!elements"
          :key="shot.id + revisionKey"
          :shot="shot"
          :shots="shots"
          :ratio="editor?.ratio"
          @use="editor?.add($event)"
        />
        <template v-if="mode === '动态分镜'">
          <details class="previewText" open>
            <summary>镜头文本 · {{ shot.sec }} 秒</summary>
            <div class="textFields" @focusin="pause">
              <label v-for="(name, k) in previewFields" :key="k"
                ><span>{{ name }}</span>
                <textarea
                  :aria-label="name"
                  :disabled="locked"
                  rows="1"
                  :placeholder="'添加' + name"
                  v-model="shot[k]"
                />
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
.layersLink {align-self:flex-end;color:#495d82;font-size:12px;margin:0 18px}
.shotModes {display:flex; padding:4px; gap:4px; background:#eef1f6; border-radius:10px; margin:10px 0 16px}
.shotModes button {flex:1; justify-content:center; font-size:13px; padding:9px 5px; color:#526077; border-radius:7px}
.shotModes button[aria-pressed=true] {background:white; color:#2e4e96; font-weight:600; box-shadow:0 1px 4px #192f5318}
.shot-extra summary { cursor:pointer; padding:12px 0; font-weight:500; }
.shot-extra { border-bottom:1px solid #8883; margin-bottom:6px; }
</style>

<style scoped>
.frameHead .filters.shotModes {background:none;padding:0;margin:6px 0 0;border-radius:0;gap:24px}
.frameHead .filters.shotModes button {flex:none;background:none;font-size:15px;border-radius:0;color:#858582;padding:11px 0;border-bottom:2px solid transparent}
.frameHead .filters.shotModes .on {color:#161616;border-color:#181818;font-weight:650}
.frameHead .filters.shotModes .backScript {font-size:12px;color:#686866}
.elementShelf .layer img {width:46px;height:32px;object-fit:cover;border-radius:5px}
.elementShelf .layer span,.elementPictures span {display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:left}
.elementShelf input {background:#f6f6f3;padding:10px;border-radius:8px}
.elementPictures {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.elementPictures button {display:block;min-width:0;padding:0;font-size:12px}
.elementPictures img {width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px}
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
.libraryFilter button[aria-pressed=true] {background:#ecece8;color:#161616;font-weight:600}
</style>

<style scoped>
.shotRail{position:relative;margin:0 16px;display:flex;gap:6px;overflow-x:auto;scrollbar-width:thin;padding:8px 0;flex:none;min-width:0}
.shotRail button{position:relative;flex:0 0 70px;height:44px;border:2px solid transparent;border-radius:7px;overflow:hidden;background:#efefeb;padding:1px}
.shotRail button[aria-current=true]{border-color:#222}
.shotRail img{width:100%;height:100%;object-fit:cover;border-radius:4px}
.shotRail span{position:absolute;bottom:1px;left:1px;color:white;background:#111b;padding:1px 5px;font-size:11px;border-radius:3px}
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
