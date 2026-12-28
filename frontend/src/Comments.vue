<script setup lang="ts">
import { demo } from "./api/client";
import { computed, nextTick, ref, watch } from "vue";
import {
  Download,
  LockKeyhole,
  Globe2,
  Clock3,
  Check,
  RotateCcw,
  Ellipsis,
} from "lucide-vue-next";
import { type Doc, type Shot, stamp } from "./service";
import { useDiscussion, type Note } from "./review/useDiscussion";
import ActorLine from "./review/ActorLine.vue";
import CommentComposer from "./review/CommentComposer.vue";
const { doc, shot, offset, readonly = false, versionFilter } = defineProps<{
  doc: Doc;
  shot?: Shot;
  offset?: number;
  readonly?: boolean;
  /** 当前查看的版本号（旧版只读时传旧版号）；评论默认看该版+未解决，历史已解决折叠。 */
  versionFilter?: number;
}>();
const emit = defineEmits<{
  jump: [note: Note];
  pause: [];
  locate: [seconds: number];
}>();
const { feed, notes, change, mine, refresh, error } = useDiscussion();
const filter = ref("全部评论"),
  query = ref(""),
  flash = ref(""),
  menu = ref(""),
  failure = ref("");
const scroll = ref<HTMLElement>(),
  composer = ref<InstanceType<typeof CommentComposer>>();
const number = computed(() =>
  shot ? doc.shots.findIndex((s) => s.id === shot.id) + 1 : 0,
);
// 评论版本戳 = 发表时的工作稿编号（提交快照 v1 后工作稿变为 v2，此后意见打 v2）。
// 无版本戳的历史评论显示“版本未知”，不得误标 v1；未知意见归入更早版本区。
const versionLabel = (c: Note) => (c.version == null ? "版本未知" : "工作稿 v" + c.version);
const currentVersion = computed(() => versionFilter ?? doc.version);
const isOlder = (c: Note) => c.version == null || c.version < currentVersion.value;
// 修正版：默认只显示当前版 + 未解决；历史已解决折叠，点开看。
const showHistory = ref<Record<string, boolean>>({});
const visibleItems = (g: { id: string; items: Note[] }) =>
  showHistory.value[g.id]
    ? g.items
    : g.items.filter((c) => !c.done || !isOlder(c));
const foldedCount = (g: { id: string; items: Note[] }) =>
  g.items.length - visibleItems(g).length;
const groups = computed(() => {
  const targets = shot ? [shot] : [undefined, ...doc.shots];
  const byId = new Map(notes.value.map((c) => [c.id, c]));
  const related = new Set(
    notes.value.filter((c) => mine(c)).map((c) => c.parent),
  );
  return targets
    .map((s) => ({
      id: s?.id || "",
      title: s
        ? "镜头 " +
          (doc.shots.indexOf(s) + 1) +
          (s.title ? " · " + s.title : "")
        : "整个分镜的评论",
      items: notes.value.filter(
        (c) =>
          c.shotId === (s?.id || "") &&
          (shot ||
            ((c.name + c.text)
              .toLowerCase()
              .includes(query.value.trim().toLowerCase()) &&
              (filter.value === "全部评论" ||
                (filter.value === "未解决" && !c.done) ||
                (filter.value === "已解决" && c.done) ||
                (filter.value === "与我相关" &&
                  (mine(c) ||
                    related.has(c.id) ||
                    !!(
                      c.parent &&
                      byId.has(c.parent) &&
                      mine(byId.get(c.parent)!)
                    ))) ||
                (filter.value === "仅团队可见" && c.team)))),
      ).sort(
        // 10.1：未解决在前，其次按版本新旧；已解决沉底但仍可见。
        (x, y) => Number(x.done) - Number(y.done) || Number(isOlder(x)) - Number(isOlder(y)),
      ),
    }))
    .filter((g) => g.items.length);
});
const count = computed(() =>
  groups.value.reduce((n, g) => n + g.items.length, 0),
);
let previous = 0,
  timeout = 0;
watch(
  () => shot?.id,
  async (id, old) => {
    if (!old) previous = scroll.value?.scrollTop || 0;
    menu.value = failure.value = "";
    await nextTick();
    if (scroll.value) scroll.value.scrollTop = id ? 0 : previous;
  },
);
async function reveal(id: string) {
  if (!shot && !groups.value.some((g) => g.items.some((c) => c.id === id))) {
    filter.value = "全部评论";
    query.value = "";
  }
  await nextTick();
  const el = scroll.value?.querySelector<HTMLElement>(
    '[data-comment="' + CSS.escape(id) + '"]',
  );
  if (!el) return;
  el.scrollIntoView({ block: "center" });
  flash.value = id;
  clearTimeout(timeout);
  timeout = window.setTimeout(() => (flash.value = ""), 2000);
}
defineExpose({ reveal });
function go(c: Note) {
  if (offset != null) {
    if (c.offset != null) emit("locate", c.offset);
  } else if (c.shotId) emit("jump", c);
  else void reveal(c.id);
}
async function begin(c: Note, edit = false) {
  if (c.shotId && !shot) {
    emit("jump", c);
    await nextTick();
  }
  if ((shot?.id || "") === c.shotId) composer.value?.start(c, edit);
}
async function act(c: Note, action: string) {
  menu.value = "";
  if (action === "delete" && !confirm("删除自己的评论？已有回复会保留。"))
    return;
  try {
    await change({ id: c.id, action });
    failure.value = "";
  } catch (e) {
    failure.value = (e as Error).message;
  }
}
async function download() {
  await refresh();
  if (error.value) return;
  const data = groups.value.map((g) => ({
    documentId: doc.id,
    shotId: g.id,
    title: g.title,
    comments: g.items,
  }));
  const link = document.createElement("a");
  link.download = doc.name + "-评论.json";
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
</script>
<template>
  <section
    class="discussion"
    :class="{ compact: offset != null }"
    @click="menu = ''"
  >
    <div v-if="!shot" class="overview-tools">
      <div class="row">
        <strong class="grow">全部评论 · {{ notes.length }}</strong>
        <select aria-label="评论筛选" v-model="filter">
          <option
            v-for="f in [
              '全部评论',
              '未解决',
              '已解决',
              '与我相关',
              ...(feed?.internal ? ['仅团队可见'] : []),
            ]"
          >
            {{ f }}
          </option>
        </select>
        <button title="导出当前评论" @click="download"><Download /></button>
      </div>
      <input v-model="query" type="search" placeholder="搜索评论或姓名" />
    </div>
    <small v-if="failure || error" role="alert">{{ failure || error }}</small>
    <div class="note-scroll" ref="scroll">
      <slot />
      <strong v-if="shot" class="detail-count">评论 · {{ count }}</strong>
      <p v-if="!count" class="empty">
        {{
          feed || demo
            ? "暂无符合条件的评论"
            : error
              ? "评论暂时不可用"
              : "正在读取评论…"
        }}
      </p>
      <section v-for="g in groups" :key="g.id">
        <div v-if="!shot" class="row group-name">
          <b class="grow">{{ g.title }}</b
          >{{ g.items.length }}
        </div>
        <template v-for="(c, i) in visibleItems(g)" :key="c.id">
        <div v-if="i > 0 && isOlder(c) && !isOlder(visibleItems(g)[i - 1])" class="older-divider">
          以下为更早版本（含版本未知）的意见
        </div>
        <div
          class="feedback"
          :data-comment="c.id"
          :class="{ flash: flash === c.id, reply: c.parent, 'note-open': !c.done, 'note-resolved': c.done }"
          @click="go(c)"
        >
          <ActorLine :actor="c" :me="mine(c)">
            <small :title="c.team ? '仅团队可见' : '所有审阅者可见'"
              ><LockKeyhole v-if="c.team" /><Globe2 v-else />{{
                c.team ? "团队" : "所有人"
              }}</small
            >
            <small class="ver" :title="c.version == null ? '历史评论，未记录发表时的工作稿版本' : '发表时工作稿为 v' + c.version + '（提交快照后工作稿编号递增）'">{{ versionLabel(c) }}</small>
            <div v-if="mine(c) && !readonly" class="relative">
              <button
                title="评论操作"
                @click.stop="menu = menu === c.id ? '' : c.id"
              >
                <Ellipsis />
              </button>
              <div
                v-if="menu === c.id"
                class="note-menu"
                @click.stop="menu = ''"
              >
                <button @click="begin(c, true)">编辑</button
                ><button @click="act(c, 'delete')">删除</button>
              </div>
            </div>
          </ActorLine>
          <small v-if="c.parent" class="quote"
            >回复
            {{
              notes.find((n) => n.id === c.parent)?.name || "已删除的评论"
            }}</small
          >
          <button class="note-text" @click.stop="go(c)">
            {{ c.text
            }}<img v-if="c.attachment" :src="c.attachment" alt="评论图片" />
          </button>
          <div class="row note-actions" @click.stop>
            <button v-if="c.offset != null" @click="go(c)">
              <Clock3 />+{{ stamp(c.offset) }}
            </button>
            <button v-if="!demo" @click="begin(c)">回复</button
            ><span class="grow" />
            <button
              :class="{ done: c.done }"
              :disabled="readonly || (!feed?.internal && !mine(c))"
              :title="c.done ? '重新打开' : '标为已解决'"
              @click="act(c, c.done ? 'open' : 'resolve')"
            >
              <RotateCcw v-if="c.done" /><Check v-else />{{
                c.done ? "已解决" : "未解决"
              }}
            </button>
          </div>
        </div>
        </template>
        <button
          v-if="foldedCount(g) || showHistory[g.id]"
          class="history-fold"
          :aria-expanded="!!showHistory[g.id]"
          @click="showHistory[g.id] = !showHistory[g.id]"
        >
          {{ showHistory[g.id] ? "收起历史已解决" : "历史版本已解决 " + foldedCount(g) + " 条，点开看" }}
        </button>
      </section>
    </div>
    <small v-if="offset != null"
      >镜内 +{{ stamp(offset) }} · 输入时暂停播放</small
    >
    <small v-if="demo" style="padding: 12px"
      >本地预览可查看示例评论，登录正式工作空间后可参与讨论。</small
    >
    <small v-else-if="readonly" style="padding: 12px">只读状态下不能发表或修改评论。</small>
    <CommentComposer
      v-else
      ref="composer"
      :target="shot?.id || ''"
      :number="number"
      :offset="offset"
      @pause="emit('pause')"
      @sent="reveal"
    />
  </section>
</template>
<style scoped>
.discussion {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  background: white;
}
.note-scroll {
  overflow: auto;
  overscroll-behavior: contain;
  flex: 1;
  min-height: 0;
  padding: 0 20px 30px;
  overflow-wrap: anywhere;
}
.overview-tools {
  padding: 14px 20px;
  border-bottom: 1px solid var(--line);
}
.overview-tools strong,
.detail-count {
  font-size: 15px;
}
.detail-count {
  display: block;
  padding: 18px 0 5px;
}
.overview-tools input {
  margin-top: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 7px;
}
.group-name {
  font-size: 13px;
  background: #f4f4f0;
  border-radius: 6px;
  padding: 8px 10px;
  margin-top: 16px;
  color: #565853;
}
.older-divider {
  font-size: 12px;
  color: #858680;
  border-top: 1px dashed var(--line);
  padding: 10px 5px 2px;
  margin-top: 10px;
}
.ver {
  font-variant-numeric: tabular-nums;
  color: #858680;
  background: #f4f4f0;
  border-radius: 8px;
  padding: 1px 6px;
  margin-left: 4px;
  white-space: nowrap;
}
.feedback {
  padding: 15px 5px 10px;
  border-bottom: 1px solid var(--line);
  cursor: pointer;
  transition: background 0.25s;
}
.feedback:hover {
  background: #fafaf8;
}
.feedback.flash {
  background: #fff0c3;
  box-shadow: inset 3px 0 #e6ac32;
}
.reply {
  margin-left: 20px;
  border-left: 2px solid var(--line);
  padding-left: 12px;
}
.note-text {
  display: block;
  text-align: left;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  width: 100%;
  font-size: 14px;
  line-height: 1.65;
  padding: 8px 0 6px 40px;
  background: none;
}
.note-text img {
  display: block;
  max-width: 100%;
  max-height: 190px;
  margin-top: 7px;
}
.note-actions {
  margin-left: 34px;
  color: #686b70;
  flex-wrap: wrap;
}
.quote {
  margin: 7px 0 0 40px;
}
.note-actions button,
.relative button {
  font-size: 12px;
  min-height: 25px;
  padding: 3px 6px;
}
.done {
  color: #217054;
  background: #eaf6ee;
}
/* 10.1：未解决意见视觉层级更高——左缘强调色；已解决整体降淡 */
.note-open {
  border-left: 3px solid var(--accent, #315bdb);
  padding-left: 10px;
}
.note-resolved {
  opacity: 0.72;
}
.note-menu {
  background: white;
  border: 1px solid var(--line);
  position: absolute;
  right: 0;
  top: 100%;
  padding: 5px;
  box-shadow: 0 3px 15px #0001;
  border-radius: 8px;
  z-index: 3;
  display: flex;
}
.empty {
  text-align: center;
  color: #858680;
  padding: 25px 0;
}
.compact {
  display: block;
}
.compact .note-scroll {
  padding: 0;
  max-height: 38vh;
}
.compact :deep(.compose) {
  margin: 8px 0;
}
.history-fold {
  display: block;
  width: 100%;
  text-align: left;
  font-size: 13px;
  font-weight: 600;
  color: #315bdb;
  background: #edf2ff;
  border: 1px solid rgba(49,91,219,.3);
  border-radius: 9px;
  padding: 8px 11px;
  margin: 10px 0;
  cursor: pointer;
}
.history-fold:hover { background: #dfe9ff; }
.history-fold:focus-visible { outline: 2px solid #315bdb; outline-offset: 2px; }
</style>
