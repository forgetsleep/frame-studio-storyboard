<script setup lang="ts">
import { subtitleAt } from "./composables/timing";
import { maySetStatus, type Project } from "./api/projectRoles";
import { demo } from "./api/client";
import Transfer from "./components/Transfer.vue";
import { src, notify, read, download } from "./storage/media";
import Assistant from "./components/ai/Assistant.vue";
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
const panel = ref(-1),
  table = ref(route.query.view === 'table'),
  cols = ref(4),
  mode = ref(route.query.play ? "动态分镜" : ""),
  review = ref(route.query.review === "1"),
  elements = ref(false),
  selection = ref(false),
  chosen = ref<string[]>([]),
  more = ref(""),
  drag = ref(""),
  undo = ref<string[]>([]);
const viewMenu = ref<HTMLElement>();
const showNotes = ref(true),
  showGenerator = ref(true),
  showRevisions = ref(true);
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
function resetEditing() {
  editing.value = more.value = drag.value = "";
  chosen.value = [];
  selection.value = false;
  undo.value = [];
  redo.value = [];
  panel.value = -1;
}
const redo = ref<string[]>([]),
  help = ref<HTMLDialogElement>();
function snapshot() {
  return JSON.stringify({ shots: a.shots, columns: a.columns, hidden: a.hidden });
}
function save() {
  redo.value = [];
  undo.value.push(snapshot());
  if (undo.value.length > 35) undo.value.shift();
}
function restore(forward = false) {
  const stack = forward ? redo : undo,
    other = forward ? undo : redo;
  editing.value = "";
  if (!locked.value && stack.value.length) {
    other.value.push(snapshot());
    const existing = new Map(a.shots.map((s) => [s.id, s]));
    const state: Pick<Doc,"shots"|"columns"|"hidden"> = JSON.parse(stack.value.pop()!);
    a.hidden = state.hidden;
    a.columns = state.columns;
    const previous = state.shots;
    for (const s of previous) {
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
    a.shots = previous;
    if (!previous.some((s) => s.id === a.selected)) a.selected = previous[0].id;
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
function focus(s: Shot) {
  elements.value = false;
  toolTab.value = 0;
  if (panel.value === 2) return;
  a.selected = s.id;
  mode.value = "编辑器";
  inspector.value = true;
  more.value = "";
}
function replacePicture(key:string,target:Shot,sketch:boolean){
 if(shot.value!==target||!editor.value?.check())return;
 if(sketch)store.d.catalog[key].details["画面来源"]="构图示意";
 image(key,target,sketch);
 revisionKey.value++;
}
function image(url: string, target = shot.value,sketch=false) {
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
      source: sketch?"构图示意":store.d.scenes[url]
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
function jump(i: number) {
  if (mode.value === "动态分镜") pause();
  if (!a.shots[i] || (editor.value && !editor.value.check())) return;
  if (a.shots[i]) {
    a.selected = a.shots[i].id;
    current.value = start(i);
  }
}
function locateIssue(id:string) {
  const i = a.shots.findIndex(s=>s.id===id);
  if (i<0) return;
  jump(i);
  nextTick(()=>document.querySelectorAll(".board .frame")[i]?.scrollIntoView({block:"center",inline:"nearest"}));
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
const tabs = ["助手", "评论", "分镜脚本", "图像", "字段设置", "活动"];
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
import TableFields from "./components/storyboard/TableFields.vue";
import Directions from "./components/Directions.vue";
import Cinema from "./components/Cinema.vue";
import Director from "./components/Director.vue";
import QualityCheck from "./components/QualityCheck.vue";
import ScriptSync from "./components/ScriptSync.vue";
import ProjectAssets from "./components/assets/ProjectAssets.vue";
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
  if (
    e.isComposing ||
    (e.target as HTMLElement)?.closest(
      "input,textarea,select,[contenteditable=true]",
    )
  )
    return;
  const mod = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  if (!mode.value && !locked.value) {
    if (mod && ["a", "d", "s"].includes(k)) {
      e.preventDefault();
      if (k === "a") {
        selection.value = true;
        chosen.value = shots.value.map((s) => s.id);
      }
      if (k === "d") add(index.value + 1, shot.value);
      if (k === "s") {
        try {
          store.persistRevision(a);
          if (demo) notify("当前稿已保存");
        } catch {
          notify("存储空间不足");
        }
      }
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
              /><select
                v-model="a.status"
                aria-label="分镜状态"
                :data-status="a.status"
                :disabled="locked"
                @change="store.touch(a)"
              >
                <option
                  v-for="s in statuses"
                  :disabled="!maySetStatus(project, s)"
                >
                  {{ s }}
                </option></select
              ><small><Clock3 />{{ time(total) }}</small>
            </div>
          </div>
          <button
            title="撤销"
            :disabled="locked || !undo.length"
            @click="restore()"
          >
            <Undo2 />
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
          <div class="row toggle">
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
      <div class="row tools">
        <div class="row switch">
          <button :class="{ active: !table }" @click="table = false">
            <LayoutGrid />分镜网格</button
          ><button :class="{ active: table }" @click="table = true">
            <Table2 />镜头表
          </button>
        </div>
        <TableFields v-if="!locked" :key="a.id" :doc="a" :chosen="chosen" @open="table=true" @save="save" />
        <ScriptSync v-if="!locked" :key="a.id" :doc="a" @applied="resetEditing"/>
        <ProjectAssets :project="project" :doc="a" :shot="shot" :readonly="locked" @save="save" @locate="locateIssue" @draw="focus"/>
        <Director v-if="shot && !locked" :doc="a" :chosen="chosen" :current="shot" @save="save" @applied="table=true" />
        <QualityCheck v-if="shot && !locked" :doc="a" :chosen="chosen" @save="save" @locate="locateIssue"/>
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
        <Directions v-if="shot" :doc="a" :shot="shot" :readonly="locked || shot.locked" @before-change="save" />
        <Cinema v-if="shot" :doc="a" :shot="shot" :readonly="locked || shot.locked" @save="save" />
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
        <button title="AI 创作助手" @click="panel = 0"><Bot />助手</button
        ><button title="侧栏" @click="panel = panel < 0 ? lastPanel : -1">
          <PanelRight />
        </button>
      </div>
      <div v-if="panel === 2" class="notice">
        分镜脚本编辑中 · 保存后同步到网格
      </div>
      <Grid
        @save="save"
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
          v-for="(t, i) in tabs"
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
      <h3>{{ tabs[panel] }}</h3>
      <template v-if="panel === 0"
        ><Assistant :doc="a" :chosen="chosen" @applied="resetEditing" />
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
        <button class="black" @click="focus(shot)">
          打开画布 · 镜头 {{ index + 1 }}
        </button>
        <hr />
        <Revisions
          :shot="shot"
          :readonly="locked"
          :key="shot.id + ':' + shot.images.length"
          @change="
            save();
            store.touch(a);
          "
        />
        <hr />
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
          <button v-if="!locked" @click="shot.attachments.splice(i, 1)">
            解除
          </button>
        </div>
        <Library picker @pick="image($event)" />
        <details>
          <summary>已有镜头</summary>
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
            <button title="下载当前修订" @click="downloadRevision">
              <Download />
            </button></div
        ></CanvasEditor>
        <div v-else class="stage">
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
              v-if="mode === '编辑器'"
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
          <small v-if="editor?.dirty">画布尚未保存</small>
          <div v-if="mode === '编辑器'" class="row filters">
            <button :class="{ on: !elements }" @click="elements = false">
              画面设计
            </button>
            <button :class="{ on: elements }" @click="elements = true">
              元素与图层
            </button>
          </div>
        </div>
        <section class="stack" v-if="elements && mode === '编辑器'">
          <strong>图层 · {{ editor?.layers.length }}</strong>
          <button
            class="row layer"
            v-for="layer in editor?.layers"
            :key="layer.index"
            :class="{ active: editor?.selected === layer.index }"
            @click="editor?.selectLayer(layer.index)"
          >
            {{ layer.index + 1 }}　{{ layer.label }}
          </button>
          <hr />
          <strong>素材库</strong>
          <Library picker @pick="editor?.add($event)" />
        </section>
        <Generate
          :project="project"
          v-model:tab="toolTab"
          v-if="!elements && mode === '编辑器'"
          :key="shot.id"
          :shot="shot"
          :shots="shots"
          :ratio="editor?.ratio"
          @replace="replacePicture" @use="editor?.add($event)"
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
          <Comments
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
