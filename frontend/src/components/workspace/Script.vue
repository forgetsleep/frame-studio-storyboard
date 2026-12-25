<script setup lang="ts">
import { collaborative, availableStatuses } from "../../api/creationMode";
import { maySetStatus, type Project } from "../../api/projectRoles";
import Comments from "../../Comments.vue";
import Transfer from "../Transfer.vue";
import { ref, computed, watch, onUnmounted, nextTick } from "vue";
import { PanelLeft, Undo2, Redo2 } from "lucide-vue-next";
import Version from "../../Version.vue";
import { type Doc, documentOf, blank } from "../../service";
import { splitScript, scriptHash } from "../../services/scriptSplit";
import { archive } from "../../history";
import { user } from "../../api/auth";
import { status as saveStatus, pending, failed } from "../../api/workspace";
import { useStudio } from "../../store";
const props = defineProps<{
  doc: Doc;
  current?: Project;
}>();
const emit = defineEmits<{ nav: []; open: [doc: Doc] }>();
import Assistant from "../ai/Assistant.vue";
import DesignSelect from "../ui/DesignSelect.vue";
import { useSaveLabel } from "../../composables/useSaveLabel";
const ai = ref(false);
const review = ref(false),
  store = useStudio(),
  d = store.d;
const preview = ref(false);
const shots = computed(() =>
  splitScript(
    props.doc.body,
    props.doc.visual,
    props.doc.dual,
    props.current?.seconds,
  ),
);
const totalSec = computed(
  () => Math.round(shots.value.reduce((n, s) => n + s.sec, 0) * 10) / 10,
);
const hash = computed(() =>
  scriptHash(props.doc.body, props.doc.visual, props.doc.dual),
);
// 已由本脚本拆出的分镜；脚本指纹变化时提示可能受影响，不自动改镜头。
const derived = computed(() =>
  d.docs.filter((a) => a.type === "分镜" && a.sourceScriptId === props.doc.id),
);
const stale = computed(() =>
  derived.value.filter(
    (a) => a.sourceScriptHash && a.sourceScriptHash !== hash.value,
  ),
);
// 仅允许原始顺序、文本和时长均未人工调整的分镜原位更新。
function baseline(board: Doc) {
  return scriptHash(
    JSON.stringify(
      board.shots.map(({ id, title, voice, desc, sec }) => [
        id,
        title,
        voice,
        desc,
        sec,
      ]),
    ),
    "",
    false,
  );
}
function safeUpdate(board: Doc) {
  if (
    board.parent !== props.doc.parent ||
    !board.sourceShotHash ||
    board.sourceShotHash !== baseline(board) ||
    board.shots.length !== shots.value.length ||
    board.shots.some((s) => s.locked)
  )
    return false;
  const changes = board.shots.filter(
    (old, i) =>
      old.voice !== shots.value[i].voice || old.desc !== shots.value[i].desc,
  );
  return changes.length === 1;
}
const eligible = computed(() => derived.value.filter(safeUpdate));
const converting = ref(false);
async function convert() {
  if (converting.value || !shots.value.length) return;
  converting.value = true;
  try {
    const a = props.doc;
    const b = documentOf(
      a.name + " · 分镜",
      a.parent,
      "分镜",
      shots.value.map((s) => ({ ...blank(), ...s })),
    );
    b.sourceScriptId = a.id;
    b.sourceScriptHash = hash.value;
    b.sourceShotHash = baseline(b);
    d.docs.unshift(b);
    store.touch(b, "从脚本拆分");
    preview.value = false;
    emit("open", b);
  } finally {
    converting.value = false;
  }
}
// 更新已拆分镜：按顺序对位，保留已编辑画面/图层/锁定/评论，更新前存历史版本。
async function updateBoard(board: Doc) {
  if (converting.value || !safeUpdate(board)) return;
  converting.value = true;
  try {
    await archive(board, "脚本更新分镜前", () => {});
    if (!safeUpdate(board)) return;
    const next = shots.value.map((s, i) => {
      const old = board.shots[i];
      return old
        ? { ...old, title: s.title, voice: s.voice, desc: s.desc, sec: s.sec }
        : { ...blank(), ...s };
    });
    board.shots = next;
    board.sourceShotHash = baseline(board);
    board.sourceScriptHash = hash.value;
    board.version++;
    store.touch(board, "按脚本更新分镜");
    preview.value = false;
    emit("open", board);
  } catch (error) {
    alert("更新未完成，请检查保存状态。" + (error as Error).message);
  } finally {
    converting.value = false;
  }
}
// 脚本编辑撤销：输入防抖入栈，撤销/重做恢复正文与画面栏。
type Snap = { body: string; visual: string; dual: boolean };
const undoStack = ref<Snap[]>([]),
  redoStack = ref<Snap[]>([]);
let timer = 0;
const snap = (): Snap => ({
  body: props.doc.body,
  visual: props.doc.visual,
  dual: props.doc.dual,
});
undoStack.value = [snap()];
onUnmounted(() => clearTimeout(timer));
function edited() {
  store.touch(props.doc);
  backupDraft();
  const now = snap();
  const last = undoStack.value.at(-1)!;
  if (
    last.body === now.body &&
    last.visual === now.visual &&
    last.dual === now.dual
  )
    return;
  if (timer && last.dual === now.dual) undoStack.value.pop();
  undoStack.value.push(now);
  if (undoStack.value.length > 50) undoStack.value.shift();
  redoStack.value = [];
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = 0;
  }, 600);
}
function restore(s: Snap) {
  clearTimeout(timer);
  timer = 0;
  props.doc.body = s.body;
  props.doc.visual = s.visual;
  props.doc.dual = s.dual;
  store.touch(props.doc);
  backupDraft();
}
function undo() {
  if (undoStack.value.length < 2) return;
  redoStack.value.push(undoStack.value.pop()!);
  restore(undoStack.value.at(-1)!);
}
function redo() {
  const s = redoStack.value.pop();
  if (!s) return;
  undoStack.value.push(s);
  restore(s);
}
// 本地草稿：输入即备份，保存成功后清除；打开时若与服务器稿不同提示恢复。
const draftKey =
  "huijing-script-draft-" + (user.value?.id || "demo") + "-" + props.doc.id;
const recovered = ref<(Snap & { at: number }) | null>(null);
try {
  const saved = JSON.parse(localStorage.getItem(draftKey) || "null");
  if (
    saved &&
    (saved.body !== props.doc.body ||
      saved.visual !== props.doc.visual ||
      saved.dual !== props.doc.dual)
  )
    recovered.value = saved;
} catch {}
watch(saveStatus, (v) => {
  if (v === "已保存" && !pending.value && !recovered.value) {
    try {
      if (localStorage.getItem(draftKey) === lastDraft)
        localStorage.removeItem(draftKey);
    } catch {}
  }
});
let lastDraft = "";
function backupDraft() {
  try {
    localStorage.setItem(
      draftKey,
      (lastDraft = JSON.stringify({ ...snap(), at: Date.now() })),
    );
  } catch {}
}
function discardRecovered() {
  recovered.value = null;
  localStorage.removeItem(draftKey);
}
function applyRecovered() {
  if (!recovered.value) return;
  if (review.value) return;
  props.doc.dual = recovered.value.dual;
  props.doc.body = recovered.value.body;
  props.doc.visual = recovered.value.visual;
  recovered.value = null;
  edited();
}
const chars = computed(
  () =>
    props.doc.body.replace(/\s/g, "").length +
    (props.doc.dual ? props.doc.visual.replace(/\s/g, "").length : 0),
);
// 10.1：保存状态进顶栏（已保存 / 正在保存 / 未保存 + 重试），不再只放左下角。
const saveLabel = useSaveLabel();
const bodyRef = ref<HTMLTextAreaElement>();
function cancelPreview() {
  preview.value = false;
  nextTick(() => bodyRef.value?.focus());
}
</script>
<template>
  <main class="script">
    <header class="row">
      <button class="mobile" @click="$emit('nav')"><PanelLeft /></button>
      <div class="grow">
        <router-link :to="'/project/' + current?.id"
          >{{ current?.name }} / 脚本</router-link
        >
        <div class="row">
          <input
            class="title"
            v-model="doc.name"
            :readonly="review"
            @change="store.touch(doc)"
          /><Version :doc="doc" :disabled="review" /><span class="script-save" role="status" :class="{ failed }">{{ saveLabel }}</span><button v-if="failed" class="saveRetry" title="重新保存" @click="void store.saveNow().catch(() => {})">重试</button><DesignSelect
            label="脚本状态"
            v-model="doc.status"
            :disabled="review"
            :options="availableStatuses(doc.status).map((s) => ({ value: s, label: s, disabled: !maySetStatus(current, s), hint: !maySetStatus(current, s) ? '当前角色不可设置' : undefined }))"
            @change="store.touch(doc)"
          />
        </div>
      </div>
      <Transfer :doc="doc" /><button @click="ai = !ai">绘镜助手</button
      ><button v-if="collaborative" @click="review = !review">
        {{ review ? "返回编辑" : "审阅" }}</button
      ><button
        class="black"
        :disabled="review || !shots.length"
        @click="preview = true"
      >
        转为分镜
      </button>
    </header>
    <div class="tools row">
      <button
        :class="{ active: !doc.dual }"
        @click="
          doc.dual = false;
          edited();
        "
        :disabled="review"
      >
        空白脚本</button
      ><button
        :class="{ active: doc.dual }"
        @click="
          doc.dual = true;
          edited();
        "
        :disabled="review"
      >
        双栏视听</button
      ><button
        title="撤销编辑"
        :disabled="review || undoStack.length < 2"
        @click="undo"
      >
        <Undo2 /></button
      ><button
        title="重做编辑"
        :disabled="review || !redoStack.length"
        @click="redo"
      >
        <Redo2 /></button
      ><small
        >每行一镜，双栏按行配对，跳过空行并保留原稿。共 {{ shots.length }} 行 ·
        {{ chars }} 字，修改自动保存。</small
      >
    </div>
    <p v-if="recovered && !review" class="script-stale" role="status">
      发现未保存的本地草稿（{{
        new Date(recovered.at).toLocaleString()
      }}），与当前稿不同。
      <button @click="applyRecovered">恢复草稿</button>
      <button @click="discardRecovered">放弃草稿</button>
    </p>
    <p v-if="stale.length" class="script-stale" role="status">
      脚本已修改，以下已拆分镜可能受影响（不会自动改镜头）：
      <button v-for="a in stale" :key="a.id" @click="$emit('open', a)">
        {{ a.name }}（{{ a.shots.length }} 镜）
      </button>
      需要时重新「转为分镜」生成新版，旧版保留。
    </p>
    <div class="paper row">
      <label v-if="doc.dual"
        >画面<textarea
          :readonly="review"
          placeholder="每行一段动作"
          v-model="doc.visual"
          @input="edited"
        /></label
      ><label
        >{{ doc.dual ? "声音" : "正文"
        }}<textarea
          ref="bodyRef"
          :readonly="review"
          placeholder="从第一段开始写…每行将拆成一个镜头"
          v-model="doc.body"
          @input="edited"
        />
      </label>
    </div>
    <p v-if="!shots.length && !review" class="script-empty">
      脚本还是空的：每行写一个镜头（双栏可分开写画面与声音），或打开绘镜助手生成初稿，再点「转为分镜」预览确认。
    </p>
    <Comments v-if="review" :doc="doc" />
    <div
      v-if="preview"
      class="script-preview"
      role="dialog"
      aria-label="拆镜预览"
    >
      <div class="script-preview-card">
        <h3>拆镜预览 · {{ shots.length }} 镜 · 共 {{ totalSec }} 秒</h3>
        <small v-if="current?.seconds"
          >按项目目标时长
          {{
            current.seconds
          }}
          秒依旁白量分配；确认后生成新分镜文档，原脚本保留。</small
        ><small v-else
          >项目未设目标时长，按旁白朗读量估时；确认后生成新分镜文档，原脚本保留。</small
        >
        <p v-if="eligible.length">
          更新将同步改动行，并重新分配镜头时长。原版会存入历史。
          本次只改动 1 行，其余 {{ shots.length - 1 }} 镜不动。
        </p>
        <p v-if="derived.length > eligible.length">
          仅单行改动可更新未锁定、未调整文本、顺序和时长的原分镜。其他情况请生成新分镜，保留旧版。
        </p>
        <ol>
          <li v-for="(s, i) in shots.slice(0, 100)" :key="i">
            <b>{{ i + 1 }}. {{ s.title }}</b>
            <span>{{ s.sec }}s</span>
            <p v-if="s.desc">画面：{{ s.desc }}</p>
            <p v-if="s.voice">声音：{{ s.voice }}</p>
          </li>
        </ol>
        <p v-if="shots.length > 100">
          仅预览前 100 镜，确认后将生成全部 {{ shots.length }} 镜。
        </p>
        <div class="row">
          <button :disabled="converting" @click="cancelPreview">取消</button>
          <button
            v-for="a in eligible"
            :key="a.id"
            :disabled="converting"
            @click="updateBoard(a)"
          >
            更新「{{ a.name }}」（保留画面）
          </button>
          <button class="black" :disabled="converting" @click="convert">
            {{ converting ? "生成中…" : "确认生成新分镜" }}
          </button>
        </div>
      </div>
    </div>
  </main>
  <aside class="side panel" v-if="ai && !review">
    <button @click="ai = false">关闭助手</button><Assistant :doc="doc" />
  </aside>
</template>
<style scoped>
/* 10.1：正文为视觉主体，加宽纸面；保存状态进顶栏 */
.script .paper {
  width: min(96%, 1060px);
}
.script-save {
  font-size: 12px;
  color: #6d7069;
  white-space: nowrap;
}
.script-save.failed {
  color: #b3261e;
  font-weight: 600;
}
.saveRetry {
  font-size: 12px;
  padding: 4px 10px;
}
.script-empty {
  color: #66738b;
  font-size: 13px;
  margin: 8px 0;
}
.script-stale {
  background: #fff6e0;
  border: 1px solid #ecd9a0;
  border-radius: 8px;
  padding: 8px 12px;
  margin: 8px 0;
  font-size: 13px;
}
.script-stale button {
  text-decoration: underline;
  padding: 0 4px;
}
.script-preview {
  position: fixed;
  inset: 0;
  background: #14161c66;
  display: grid;
  place-items: center;
  z-index: 60;
  padding: 16px;
}
.script-preview-card {
  background: #fff;
  color: #181a20;
  border-radius: 14px;
  max-width: 640px;
  width: 100%;
  max-height: 86vh;
  overflow: auto;
  padding: 18px;
}
.script-preview-card ol {
  padding-left: 20px;
}
.script-preview-card li {
  margin: 10px 0;
}
.script-preview-card li span {
  float: right;
  color: #66738b;
}
.script-preview-card p {
  margin: 2px 0;
  color: #444c5c;
  font-size: 13px;
}
.script-preview-card .row {
  justify-content: flex-end;
  gap: 8px;
}
</style>
