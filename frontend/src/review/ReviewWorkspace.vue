<script setup lang="ts">
import { collaborative } from "../api/creationMode";
import { availableStatuses } from "../api/creationMode";
import { maySetStatus, type Project } from "../api/projectRoles";
import { useStudio } from "../store";
import { computed, ref, onMounted, onUnmounted, nextTick, watch } from "vue";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
  Maximize,
  Minus,
  Plus,
  MessageCircle,
  Pencil,
  Activity,
  Share2,
  Mic,
  Activity as ActionIcon,
  Video,
  User,
  Headphones,
  Clock3,
  Image,
} from "lucide-vue-next";
import type { Doc, Shot } from "../service";
import { fields, stamp } from "../service";
import { src } from "../storage/media";
import { useDiscussion, type Note } from "./useDiscussion";
import ActorLine from "./ActorLine.vue";
import Version from "../Version.vue";
import TeamVersionMinimal from "../TeamVersionMinimal.vue";
import { useVersionDiff } from "../useVersionDiff";
import Comments from "../Comments.vue";
import CommentBadge from "./CommentBadge.vue";
import ReviewAccess from "./ReviewAccess.vue";
const {
  doc,
  initial = "",
  external = false,
  readonly = false,
  lockedDiscussion = false,
  activity = false,
  sharing = false,
  project,
} = defineProps<{
  doc: Doc;
  initial?: string;
  external?: boolean;
  readonly?: boolean;
  lockedDiscussion?: boolean;
  activity?: boolean;
  sharing?: boolean;
  project?: Project;
}>();
const emit = defineEmits<{ edit: []; locate: [shot: string, time: number] }>();
// 审阅页状态控件：审批人（或负责人）可直接退回修改/审核通过，不必回到编辑页。
// 仅当当前账号对任一状态有权限时出现；无权限者看不到入口。
const canSetStatus = computed(
  () => !lockedDiscussion && project && availableStatuses(doc.status).some((s) => maySetStatus(project, s)),
);
function changeStatus() {
  useStudio().touch(doc, "状态变更为 " + doc.status);
}
const { feed, path, error, refresh, notes } = useDiscussion();
// 极简轮次版修正版：版本操作只在审阅模式；旧版只读预览 + 差异标记默认显示。
const vd = useVersionDiff(doc);
if (collaborative.value && !external) void vd.load();
const previewDoc = ref<Doc | null>(null);
const previewVersion = ref(doc.version);
const displayDoc = computed(() => previewDoc.value ?? doc);
const onlyChanged = ref(false);
const diffShotId = ref("");
const diffPinned = ref(false);
function onDiffHover(id: string) { if (!diffPinned.value) diffShotId.value = id; }
function onDiffPin(id: string) {
  if (diffPinned.value && diffShotId.value === id) { diffPinned.value = false; diffShotId.value = ""; }
  else { diffShotId.value = id; diffPinned.value = true; }
}
function closeDiffOutside(e: MouseEvent) {
  if (!diffPinned.value) return;
  if (!(e.target as HTMLElement).closest(".markPop,.diffDot")) { diffPinned.value = false; diffShotId.value = ""; }
}
function closeDiffEsc(e: KeyboardEvent) { if (e.key === "Escape" && diffPinned.value) { diffPinned.value = false; diffShotId.value = ""; } }
const visibleShots = computed(() => onlyChanged.value ? displayDoc.value.shots.filter((s) => vd.changedIds.value.has(s.id)) : displayDoc.value.shots);
const diffGroup = computed(() => diffShotId.value ? vd.groupOf(diffShotId.value) : undefined);
const showComments = ref(true);
const unresolvedTotal = computed(() => notes.value.filter((n) => !n.done).length);
function onVersionView(view: Doc | null, versionNo: number) {
  previewDoc.value = view;
  previewVersion.value = versionNo;
  selected.value = "";
}
function locateShot(shotId: string) {
  previewDoc.value = null;
  previewVersion.value = doc.version;
  pick(shotId);
}
const shareOnly = sharing && !external && !collaborative.value;
const selected = ref(initial),
  tab = ref(sharing ? "分享设置" : activity ? "活动" : "评论"),
  // 10.1：审片侧栏以评论为先（分享设置只在分享入口保留首位）；默认 tab 仍为评论。
  tabDefs = computed(() =>
    shareOnly
      ? [{ name: "分享设置", icon: Share2 }]
      : [
          { name: "评论", icon: MessageCircle },
          { name: "活动", icon: Activity },
          { name: "分享设置", icon: Share2 },
        ],
  ),
  menu = ref(false),
  cols = ref(3),
  zoom = ref(1);
const comments = ref<InstanceType<typeof Comments>>(),
  root = ref<HTMLElement>(),
  grid = ref<HTMLElement>(),
  cue = ref<number | null>(null);
const index = computed(() =>
    doc.shots.findIndex((s) => s.id === selected.value),
  ),
  shot = computed(() => doc.shots[index.value]);
const info = computed(() =>
  [
    ...new Set<keyof typeof fields>([
      "voice",
      "desc",
      "size",
      "camera",
      "cast",
      "sound",
      ...doc.order,
    ]),
  ].filter((k) => k !== "title" && !doc.hidden.includes(k) && shot.value?.[k]),
);
const detailIcons = {
  voice: Mic,
  desc: ActionIcon,
  size: Video,
  cast: User,
  sound: Headphones,
};
const detailKeys = Object.keys(detailIcons) as (keyof typeof detailIcons)[];
const number = (id: string) => doc.shots.findIndex((s) => s.id === id) + 1;
const label = (id: string) =>
  id ? (number(id) ? "镜头 " + number(id) : "已移除镜头") : "整个分镜";
function picture(s: Shot) {
  const image = s.images[s.rev];
  return external && image?.startsWith("asset:")
    ? "/api" + path + "/image/" + s.id + "?key=" + image
    : src(image);
}
let savedGrid = 0;
function pick(id = "", note?: Note) {
  if (!shot.value && id) savedGrid = grid.value?.scrollTop || 0;
  if (shot.value && !id)
    nextTick(() => {
      if (grid.value) grid.value.scrollTop = savedGrid;
    });
  menu.value = false;
  if (!shareOnly) tab.value = "评论";
  selected.value = id;
  cue.value = note?.offset ?? null;
  zoom.value = 1;
  if (note) nextTick(() => comments.value?.reveal(note.id));
}
const excerpts = computed(
  () => new Map(feed.value?.comments.map((c) => [c.id, c.text?.slice(0, 100)])),
);
function eventTarget(id: string, commentId?: string) {
  pick(
    id,
    feed.value?.comments.find((c) => c.id === commentId),
  );
}
import { useRoute } from "vue-router";
const route = useRoute();
let jumped = false;
watch(
  feed,
  (f) => {
    if (!f || external || jumped || route?.query.review !== "1") return;
    jumped = true;
    const comment = f.comments.find((c) => c.id === route.query.comment);
    const target = comment?.shotId || String(route.query.shot || "");
    if (!target || number(target)) eventTarget(target, comment?.id);
  },
  { immediate: true },
);
function move(n: number) {
  const s = doc.shots[index.value + n];
  if (s) pick(s.id);
}
function key(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (e.key === "Escape" && shot.value && !menu.value) {
    pick();
    return;
  }
  if (
    e.target instanceof HTMLElement &&
    e.target.closest("input,textarea,select,[contenteditable=true]")
  )
    return;
  if (e.key === "Escape") {
    if (menu.value) menu.value = false;
    else if (shot.value) pick();
    return;
  }
  if (
    shot.value &&
    !menu.value &&
    ["ArrowLeft", "ArrowRight"].includes(e.key)
  ) {
    e.preventDefault();
    move(e.key === "ArrowLeft" ? -1 : 1);
  }
}
function resize(n: number) {
  if (shot.value)
    zoom.value = Math.min(2, Math.max(0.5, zoom.value + n * 0.25));
  else cols.value = Math.min(5, Math.max(1, cols.value - n));
}
async function full() {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await root.value?.requestFullscreen();
}
watch(
  () => doc.shots.map((s) => s.id),
  () => {
    if (selected.value && !shot.value) pick();
  },
);
onMounted(() => {
  window.addEventListener("click", closeDiffOutside);
  window.addEventListener("keydown", closeDiffEsc);
  window.addEventListener("keydown", key);
  void refresh();
});
onUnmounted(() => { window.removeEventListener("keydown", key); window.removeEventListener("click", closeDiffOutside); window.removeEventListener("keydown", closeDiffEsc); });
</script>
<template>
  <div class="review-space" ref="root" @click="menu = false">
    <div class="review-head row">
      <router-link :to="external ? '/0' : '/project/' + doc.parent" class="row"
        ><ChevronLeft />返回</router-link
      >
      <b class="doc-title">{{ doc.name }}</b
      ><TeamVersionMinimal
        v-if="collaborative && !external"
        :doc="doc"
        :unresolved="unresolvedTotal"
        @view="onVersionView"
        @locate="locateShot"
        @restored="previewDoc = null"
      /><Version v-else-if="!external" :doc="doc" disabled /><small v-else
        >v{{ doc.version }}</small
      ><button v-if="collaborative && !external && vd.changedCount.value" class="changedSummary" :aria-pressed="onlyChanged" @click="onlyChanged = !onlyChanged; pick()"><span class="summaryDot"></span>本轮改了 {{ vd.changedCount.value }} 镜{{ onlyChanged ? " · 显示全部" : " · 只看改过" }}</button><span v-if="lockedDiscussion" class="readonly-badge" role="status">只读 · 已归档</span><span v-else-if="readonly" class="readonly-badge" role="status">内容只读 · 可评论与审批</span><select
        v-if="!external && !collaborative && canSetStatus"
        v-model="doc.status"
        aria-label="审阅状态"
        :data-status="doc.status"
        @change="changeStatus"
      >
        <option
          v-for="s in availableStatuses(doc.status)"
          :disabled="!maySetStatus(project, s)"
        >
          {{ s }}
        </option></select
      ><span class="grow" />
      <div class="row zoom">
        <button title="缩小" @click="resize(-1)"><Minus /></button
        >{{ shot ? zoom * 100 + "%" : cols + " 列"
        }}<button title="放大" @click="resize(1)"><Plus /></button
        ><button title="全屏" @click="full"><Maximize /></button>
      </div>
      <div class="switcher row">
        <button v-if="!external && !readonly" @click="emit('edit')">
          <Pencil />编辑</button
        ><button v-if="!shareOnly" class="chosen" @click="pick()"><MessageCircle />审阅</button>
      </div>
    </div>
    <div class="review-canvas">
      <div v-if="previewDoc" class="previewBar" role="status">
        <span>正在查看 v{{ previewVersion }} · 只读</span>
        <button @click="onVersionView(null, doc.version)">回到当前版本</button>
      </div>
      <div
        class="review-grid"
        ref="grid"
        v-show="!shot"
        :style="{ '--columns': cols }"
      >
        <div
          class="review-card"
          v-for="(s, i) in visibleShots"
          :key="s.id"
          :class="{ selected: s.id === doc.selected }"
        >
          <div class="review-picture">
            <button
              class="open-shot"
              :aria-label="'审阅镜头 ' + (i + 1)"
              @click="pick(s.id)"
            >
              <img v-if="picture(s)" :src="picture(s)" alt="" /><Image v-else />
            </button>
            <button v-if="!shareOnly && !lockedDiscussion" class="quickComment" :aria-label="'评论镜头 '+(i+1)" @click.stop="pick(s.id);tab='评论'"><MessageCircle/>评论</button>
            <button v-if="vd.changedIds.value.has(s.id)" class="diffDot" :aria-label="'镜头 '+(i+1)+' 本轮修改，看差异'" @mouseenter="onDiffHover(s.id)" @mouseleave="onDiffHover('')" @focus="onDiffHover(s.id)" @blur="onDiffHover('')" @click.stop="onDiffPin(s.id)"></button>
            <CommentBadge v-if="!shareOnly && showComments" :id="s.id" @click.stop="pick(s.id)" />
          </div>
          <button class="card-title" @click="pick(s.id)">
            <span>{{ String(i + 1).padStart(2, "0") }}</span
            ><b class="grow">{{ s.title || "未命名镜头" }}</b
            ><small v-if="s.sec">{{ s.sec }} 秒</small>
          </button>
          <div class="reviewFacts">
            <template v-for="k in detailKeys" :key="k">
              <div v-if="!doc.hidden.includes(k) && s[k]" :title="fields[k]">
                <component :is="detailIcons[k]" /><span :class="k">{{
                  s[k]
                }}</span>
              </div>
            </template>
          </div>
        </div>
        <p v-if="!displayDoc.shots.length">这份分镜还没有镜头</p>
      </div>
      <template v-if="shot">
        <div class="large-view">
          <div
            :style="{
              width: Math.max(1, zoom) * 100 + '%',
              height: Math.max(1, zoom) * 100 + '%',
            }"
          >
            <img
              v-if="picture(shot)"
              :src="picture(shot)"
              :style="{ width: Math.min(1, zoom) * 100 + '%' }"
              alt="当前镜头"
            /><small v-else>暂无画面</small>
          </div>
        </div>
        <button class="close-shot" title="返回全部分镜 (Esc)" @click="pick()">
          <X />
        </button>
        <button
          v-if="cue != null && !external && !readonly"
          class="time-link"
          @click="emit('locate', shot.id, cue)"
        >
          <Clock3 />在动态分镜查看 +{{ stamp(cue) }}
        </button>
      </template>
    </div>
    <aside class="review-side">
      <div v-if="shot" class="row navigator">
        <button title="上一镜" :disabled="index <= 0" @click="move(-1)">
          <ChevronLeft />
        </button>
        <button class="grow" :aria-expanded="menu" @click.stop="menu = !menu">
          镜头 {{ index + 1 }} / {{ doc.shots.length }}<ChevronDown />
        </button>
        <button
          title="下一镜"
          :disabled="index >= doc.shots.length - 1"
          @click="move(1)"
        >
          <ChevronRight />
        </button>
        <div class="shot-options" v-if="menu">
          <button @click="pick()">全部分镜</button
          ><button
            v-for="(s, i) in visibleShots"
            :class="{ active: s === shot }"
            @click="pick(s.id)"
          >
            镜头 {{ i + 1 }} <span>{{ s.title }}</span>
          </button>
        </div>
      </div>
      <div v-else class="row review-tabs">
        <button
          v-for="t in tabDefs"
          :key="t.name"
          class="grow"
          :class="{ current: tab === t.name }"
          @click="tab = t.name"
        >
          <component :is="t.icon" />{{ t.name }}<span v-if="t.name === '评论' && unresolvedTotal" class="tabBadge" :aria-label="unresolvedTotal + ' 条未解决'">{{ unresolvedTotal }}</span>
        </button>
      </div>
      <ReviewAccess v-if="tab === '分享设置'" :doc="doc" :external="external" />
      <div class="events" v-if="tab === '活动'">
        <ReviewAccess activity-only :doc="doc" :external="external" />
        <h3>分镜活动</h3>
        <button
          v-for="e in feed?.events"
          :key="e.id"
          :disabled="!!e.shotId && !number(e.shotId)"
          @click="eventTarget(e.shotId, e.commentId)"
        >
          <ActorLine :actor="e" /><span
            >{{ e.action }} · {{ e.shotId ? label(e.shotId) : doc.name }}</span
          >
          <span
            v-if="e.commentId && excerpts.get(e.commentId)"
            class="excerpt"
            >{{ excerpts.get(e.commentId) }}</span
          >
        </button>
        <p v-if="!feed?.events.length">暂无活动</p>
      </div>
      <Comments
        v-show="tab === '评论'"
        ref="comments"
        :doc="doc"
        :shot="shot"
        :readonly="lockedDiscussion || !!previewDoc"
        :version-filter="previewVersion"
        @jump="(c: Note) => pick(c.shotId, c)"
      >
        <div class="shot-copy" v-if="shot">
          <h2>{{ shot.title || label(shot.id) }}</h2>
          <div v-for="k in info" :key="k">
            <small>{{ fields[k] }}</small
            >{{ shot[k] }}{{ k === "sec" ? " 秒" : "" }}
          </div>
        </div>
      </Comments>
      <small v-if="error && tab !== '评论'">{{ error }}</small>
    </aside>
    <div v-if="diffGroup" class="markPop" role="dialog" aria-label="镜头差异">
      <div class="row"><b class="grow">{{ diffGroup.title }} · {{ vd.diffPair.value?.label }}</b>
</div>
      <p v-for="d in diffGroup.details" :key="d.key" class="markLine">
        <span class="markTag">{{ d.tag }}</span>{{ d.label }}：
        <s v-if="d.left">{{ d.left }}</s><template v-if="d.left && d.right"> → </template>{{ d.right }}
      </p>
    </div>
    <div v-if="collaborative && !external" class="reviewToggles" role="group" aria-label="评论与差异显隐">
      <button class="togglePill" :aria-pressed="showComments" @click="showComments = !showComments">
        <MessageCircle :size="15" />评论 {{ unresolvedTotal }} 条未解决 · {{ showComments ? "显示中" : "已隐藏" }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.tabBadge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#fff2db;color:#925715;font-size:11px;font-weight:700;line-height:1}
.review-space {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(384px, 33vw, 620px);
  grid-template-rows: 62px minmax(0, 1fr);
  color: #252723;
  background: #f5f5f1;
}
.review-head {
  grid-column: 1/-1;
  background: #fff;
  border-bottom: 1px solid var(--line);
  padding: 0 22px;
  gap: 16px;
  min-width: 0;
}
.readonly-badge{flex:none;padding:4px 9px;border-radius:999px;background:var(--ds-warning-bg,#fff2db);color:var(--ds-warning,#925715);font-size:12px;font-weight:700;white-space:nowrap}
.doc-title {
  font-size: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.review-head a {
  color: #636560;
  border-right: 1px solid var(--line);
  padding-right: 16px;
  flex: none;
}
.switcher {
  background: #171717;
  color: white;
  border-radius: 9px;
  padding: 3px;
}
.switcher button:hover,
.switcher .chosen {
  color: #171717;
  background: white;
}
.chosen,
.close-shot,
.time-link {
  background: white;
  box-shadow: 0 1px 5px #0002;
}
.zoom {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.review-canvas {
  position: relative;
  min-width: 0;
  min-height: 0;
}
.review-grid {
  height: 100%;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  align-content: start;
  gap: 20px 16px;
  padding: 26px;
}
.review-card {
  min-width: 0;
  background: white;
  border: 1px solid #e6e6e0;
  padding: 0 0 8px;
  overflow: hidden;
  border-radius: 7px;
  box-shadow: 0 1px 2px #28291308;
}
.review-card.selected {
  border-color: #8598c3;
}
.review-card:hover {
  box-shadow: 0 3px 16px #262a3612;
}
.review-picture,
.open-shot {
  position: relative;
  width: 100%;
  aspect-ratio: 16/9;
  background: #ecece8;
  border-radius: 6px;
  padding: 0;
  overflow: hidden;
}
.open-shot img {
  position: absolute;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.card-title {
  width: 100%;
  justify-content: flex-start;
  text-align: left;
  padding: 10px;
}
.card-title span {
  color: #868780;
  font-variant-numeric: tabular-nums;
}
.card-title b,
.shot-options span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.reviewFacts {
  padding: 0 10px;
  font-size: 12px;
}
.reviewFacts div {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border-top: 1px solid var(--line);
  padding: 8px 0;
  overflow-wrap: anywhere;
}
.reviewFacts svg {
  width: 14px;
  height: 14px;
  flex: none;
  margin-top: 2px;
}
.reviewFacts .size,
.reviewFacts .cast {
  border-radius: 14px;
  padding: 1px 8px;
  background: #e2edfa;
  color: #27577e;
}
.reviewFacts .cast {
  background: #e1f0e0;
  color: #316b38;
}
.large-view {
  height: 100%;
  overflow: auto;
  padding: 3% 3% 4%;
}
.large-view > div {
  display: grid;
  place-items: center;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
}
.large-view img {
  height: 100%;
  object-fit: contain;
}
.close-shot,
.time-link {
  position: absolute;
  left: 20px;
  top: 20px;
  padding: 9px;
}
.time-link {
  top: auto;
  bottom: 18px;
}
.review-side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--line);
  border-right: 0;
}
.review-tabs,
.navigator {
  flex: none;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
  height: 56px;
  position: relative;
}
.review-tabs {
  background: #f8f8f5;
  border: 1px solid var(--line);
  border-radius: 10px;
  margin: 12px 16px 0;
  padding: 4px;
  height: 46px;
}
.review-tabs button {
  height: 100%;
  border-radius: 7px;
  color: #777872;
}
.review-tabs .current {
  background: #eaeae5;
  color: #222;
  font-weight: 600;
}
.shot-options {
  position: absolute;
  top: 48px;
  left: 12%;
  right: 12%;
  max-height: 48vh;
  overflow: auto;
  padding: 6px;
  border-radius: 10px;
  background: white;
  box-shadow: 0 5px 28px #17170f24;
  z-index: 5;
}
.shot-options button {
  width: 100%;
  justify-content: flex-start;
  min-height: 38px;
}
.shot-options span {
  color: var(--gray);
}
.shot-copy {
  border-bottom: 1px solid var(--line);
  padding: 0 0 16px;
  font-size: 14px;
}
.shot-copy > div {
  display: grid;
  grid-template-columns: 72px 1fr;
  padding: 5px 0;
  white-space: pre-wrap;
}
.shot-copy small {
  align-self: start;
}
.shot-copy h2 {
  font-size: 19px;
  margin: 20px 0 12px;
}
.events {
  overflow: auto;
  padding: 0 20px;
}
.events button {
  width: 100%;
  display: block;
  text-align: left;
  white-space: normal;
  padding: 14px 5px;
  border-bottom: 1px solid var(--line);
  overflow-wrap: anywhere;
}
.events button .excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: #63655f;
  font-size: 13px;
}
.events button > span {
  display: block;
  margin: 8px 0 0 40px;
}
@media (max-width: 950px) {
  .review-grid {
    grid-template-columns: repeat(min(2, var(--columns)), minmax(0, 1fr));
    padding: 12px;
  }
}
@media (max-width: 740px) {
  .review-space {
    grid-template-columns: 1fr;
    grid-template-rows: 48px 30vh minmax(0, 1fr);
  }
  .review-head {
    gap: 7px;
    padding: 5px;
  }
  .zoom,
  .review-head small,
  .review-head svg {
    display: none;
  }
  .review-head a {
    padding-right: 6px;
  }
  .review-grid {
    gap: 8px;
  }
  .close-shot {
    top: 6px;
    left: 6px;
  }
  .review-tabs,
  .navigator {
    height: 42px;
  }
}
</style>

<style scoped>
.review-picture{position:relative}.quickComment{position:absolute;bottom:10px;right:10px;opacity:0;background:#fff;color:#2647a2;padding:6px 10px;border-radius:8px}
.review-picture:hover .quickComment,.quickComment:focus-visible{opacity:1}
@media(hover:none){.quickComment{opacity:1}}
</style>
<style scoped>
/* 差异降噪：顶栏摘要+小橙点，无橙框大标签；字号颜色写死防黑块。 */
.changedSummary{display:inline-flex;align-items:center;gap:7px;flex:none;background:#fdf3e0;color:#925715;border:1px solid rgba(146,87,21,.35);border-radius:999px;padding:6px 13px;min-height:34px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}
.changedSummary:hover{background:#fbe8c8}.changedSummary:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.changedSummary[aria-pressed="true"]{background:#b85c14;color:#fff;border-color:#b85c14}
.summaryDot{width:9px;height:9px;border-radius:50%;background:#d97b2f;flex:none}
.changedSummary[aria-pressed="true"] .summaryDot{background:#fff}
.review-picture .diffDot{position:absolute;left:4px;top:4px;z-index:3;width:28px;height:28px;min-height:0;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer}
.review-picture .diffDot::after{content:"";position:absolute;left:50%;top:50%;width:12px;height:12px;transform:translate(-50%,-50%);border:2px solid #fff;border-radius:50%;background:#d97b2f;box-shadow:0 1px 4px rgba(22,22,23,.35);transition:transform .15s ease,background .15s ease}
.review-picture .diffDot:hover::after{background:#b85c14;transform:translate(-50%,-50%) scale(1.25)}
@media (prefers-reduced-motion:reduce){.review-picture .diffDot::after{transition:none}}
.review-picture .diffDot:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.markPop{position:fixed;left:16px;bottom:64px;z-index:70;width:min(420px,calc(100vw - 32px));max-height:46vh;overflow:auto;background:rgba(255,255,255,.96);backdrop-filter:blur(16px);border:1px solid rgba(36,36,35,.14);border-radius:16px;padding:14px 16px;box-shadow:0 18px 48px rgba(0,0,0,.2);color:#242423;font-size:13px}
.markPop .row{display:flex;align-items:center;gap:8px}.markPop .grow{flex:1}
.markPop .popClose{background:#fff;color:#242423;border:1px solid rgba(36,36,35,.16);border-radius:999px;width:30px;height:30px;font-size:13px;cursor:pointer}
.markLine{margin:8px 0;line-height:1.55;color:#3d3f3c}.markTag{display:inline-block;background:#fdf3e0;color:#925715;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:700;margin-right:6px}
.previewBar{display:flex;align-items:center;gap:12px;margin:14px 26px 0;padding:10px 14px;background:#fdf3e0;border:1px solid rgba(146,87,21,.35);color:#925715;font-size:13px;font-weight:600;border-radius:12px}
.previewBar button{margin-left:auto;background:#fff;color:#242423;border:1px solid rgba(36,36,35,.16);border-radius:999px;padding:6px 14px;min-height:34px;font-size:13px;font-weight:600;cursor:pointer}
.previewBar button:focus-visible,.reviewToggles .togglePill:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.reviewToggles{position:fixed;left:16px;bottom:16px;z-index:60;display:flex;gap:8px;flex-wrap:wrap}
.reviewToggles .togglePill{display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,.92);backdrop-filter:blur(16px);color:#242423;border:1px solid rgba(36,36,35,.16);border-radius:999px;padding:8px 14px;min-height:38px;font-size:13px;font-weight:600;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.14)}
.reviewToggles .togglePill[aria-pressed="true"]{background:#edf2ff;color:#315bdb;border-color:rgba(49,91,219,.4)}
@media (max-width:760px){.review-space{grid-template-rows:auto minmax(0,1fr)}.review-head{flex-wrap:wrap;padding:8px 12px;row-gap:8px;position:relative;z-index:30}}
@media (max-width:640px){.reviewToggles{left:10px;bottom:10px}.previewBar{margin:10px 12px 0}}
</style>
