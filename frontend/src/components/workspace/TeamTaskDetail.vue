<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useStudio } from "../../store";
import type { Doc } from "../../service";
import { demo } from "../../api/client";
import { rights, maySetStatus } from "../../api/projectRoles";
import { suppressNextSave, versionCommand } from "../../api/workspace";
import { versions, type Snapshot } from "../../history";
import { compare } from "../../comparison";
import { provideDiscussion, type Note } from "../../review/useDiscussion";
import ShareLinks from "../../review/ShareLinks.vue";
import DatePicker from "../ui/DatePicker.vue";
import { src } from "../../storage/media";

type Person = { id: string; name: string; job: string };
const props = defineProps<{
  doc: Doc;
  people: Person[];
  canAssign: boolean;
  projectName: string;
  assignment: { owner: string; reviewer: string; due: string };
  onAssign: (field: "owner" | "reviewer" | "due", value: string) => boolean;
  onSetStatus: (status: string) => boolean;
}>();
const emit = defineEmits<{ back: [] }>();
const store = useStudio();
const doc = props.doc;
const { feed, notes, change, error: discError } = provideDiscussion(doc.id, undefined, doc);

const task = computed(() => props.assignment);
const project = computed(() => store.d.projects.find((p) => p.id === doc.parent));
const myRights = computed(() => (demo ? { manage: true, edit: true, approve: true } : rights(project.value)));
const locked = computed(() => doc.status === "已完成");
const nameOf = (id: string) => props.people.find((m) => m.id === id)?.name || "待分派";
const toast = ref("");
let toastTimer = 0;
function say(msg: string) {
  toast.value = msg;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 4200);
}

/* 版本堆叠：真实快照（GET /frame/documents/{id}/versions），手动建版走 versionCommand */
const history = ref<Snapshot[]>([]);
const histError = ref("");
const histBusy = ref(false);
const selectedVer = ref<number | null>(null);
const sortedHistory = computed(() =>
  [...history.value].sort((a, b) => b.data.version - a.data.version),
);
const selected = computed(() =>
  sortedHistory.value.find((v) => v.data.version === selectedVer.value),
);
const viewDoc = computed<Doc>(() => selected.value?.data ?? doc);
async function loadHistory() {
  histBusy.value = true;
  histError.value = "";
  try {
    history.value = await versions(doc.id);
  } catch (e) {
    histError.value = demo
      ? "无法读取本机历史，请检查浏览器存储权限。"
      : "无法读取服务器历史：" + (e as Error).message;
  } finally {
    histBusy.value = false;
  }
}
onMounted(loadHistory);
const versionNote = ref("");
const building = ref(false);
async function buildVersion() {
  if (building.value || locked.value) return;
  if (demo) {
    say("演示模式不建版，请登录正式工作空间手动建版。");
    return;
  }
  building.value = true;
  try {
    const draft = await versionCommand(doc.id, versionNote.value.trim());
    suppressNextSave();
    Object.assign(doc, draft);
    versionNote.value = "";
    selectedVer.value = null;
    await loadHistory();
    say("已手动创建新版本，当前工作稿 v" + doc.version + "。提交审阅不会自动建版。");
  } catch (e) {
    say("建版失败：" + (e as Error).message);
  } finally {
    building.value = false;
  }
}
function authorOf(v: Snapshot) {
  return v.authorName || (v.authorId ? nameOf(v.authorId) : "未记录");
}
function timeOf(at: number) {
  return at ? new Date(at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
}

/* 并排对比：comparison.compare() 真实差异清单 */
const comparing = ref(false);
const prevSnapshot = computed(() => {
  const cur = selectedVer.value ?? doc.version;
  return sortedHistory.value.find((v) => v.data.version < cur);
});
const diffs = computed(() => {
  if (!comparing.value) return [];
  const base = prevSnapshot.value?.data;
  if (!base) return [];
  return compare(base, viewDoc.value).filter((r) => r.kind !== "未变");
});
const diffShots = computed(() => {
  const set = new Set<number>();
  for (const d of diffs.value) {
    const m = d.title.match(/^镜头 (\d+)/);
    if (m) set.add(Number(m[1]));
  }
  return set;
});

/* 标注评论：useDiscussion 通道，锚 shotId + 发表时版本 */
const selShotId = ref(doc.shots[0]?.id || "");
const selShotNo = computed(() => doc.shots.findIndex((s) => s.id === selShotId.value) + 1);
const pinsOf = (shotId: string) => notes.value.filter((n) => n.shotId === shotId && !n.done).length;
const sortedNotes = computed(() =>
  [...notes.value].sort((a, b) => Number(a.done) - Number(b.done) || b.createdAt - a.createdAt),
);
const commentText = ref("");
const sending = ref(false);
async function postComment(text: string): Promise<boolean> {
  if (demo) {
    const shot = doc.shots.find((s) => s.id === selShotId.value);
    const item = { text, done: false, offset: null, version: doc.version, createdAt: Date.now() };
    if (shot) shot.comments.push(item);
    else doc.comments.push(item);
    store.touch(doc, "发表审阅意见");
    return true;
  }
  try {
    await change({
      action: "post",
      shotId: selShotId.value,
      text,
      team: !!feed.value?.internal,
    });
    return true;
  } catch (e) {
    say("评论发表失败：" + (e as Error).message);
    return false;
  }
}
async function sendComment() {
  const text = commentText.value.trim();
  if (!text) return say("先写评论内容。");
  if (sending.value) return;
  sending.value = true;
  try {
    if (await postComment(text)) {
      commentText.value = "";
      say("评论已发表，锚定" + (selShotNo.value ? "镜头 " + selShotNo.value : "整个文档") + " · 工作稿 v" + doc.version + "。");
    }
  } finally {
    sending.value = false;
  }
}
async function toggleDone(n: Note) {
  if (demo) return say("演示模式不能改评论状态。");
  try {
    await change({ id: n.id, action: n.done ? "open" : "resolve" });
  } catch (e) {
    say("操作失败：" + (e as Error).message);
  }
}
function onCommentKey(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    void sendComment();
  }
}

/* 状态流转 */
function submitReview() {
  if (props.onSetStatus("审阅中"))
    say("已提交审阅。分派/待审通知通道未接，不会发送通知，请口头提醒审阅人。");
}
async function retake() {
  const text = commentText.value.trim();
  if (!text) return say("退回必须写意见：先在上方写明要改什么。");
  if (!maySetStatus(project.value, "要求修改") && !demo)
    return say("你没有审批权限，不能退回。");
  if (sending.value) return;
  sending.value = true;
  try {
    if (!(await postComment(text))) return;
    commentText.value = "";
    if (props.onSetStatus("要求修改"))
      say("已退回需修改，意见已锚定" + (selShotNo.value ? "镜头 " + selShotNo.value : "整个文档") + "。");
  } finally {
    sending.value = false;
  }
}
function approve() {
  if (props.onSetStatus("已完成"))
    say("已批准并锁定：已完成状态下正文只读。");
}
const pillClass = computed(
  () =>
    ({
      草稿: "st-unassigned",
      制作中: "st-doing",
      审阅中: "st-review",
      要求修改: "st-retake",
      已完成: "st-approved",
    })[doc.status] || "st-unassigned",
);
</script>
<template>
  <div class="detail">
    <button class="back" @click="emit('back')">← 返回任务列表</button>
    <p v-if="toast" class="toast" role="status">{{ toast }}</p>
    <div class="head">
      <h2>{{ doc.name }}</h2>
      <span class="pill" :class="pillClass">{{ doc.status === "已完成" ? "已批准" : doc.status === "审阅中" ? "待审阅" : doc.status === "要求修改" ? "需修改" : doc.status }}</span>
      <span class="note">
        {{ projectName }} · {{ doc.type }} · 负责人 {{ nameOf(task.owner) }} · 审阅人
        {{ nameOf(task.reviewer) }} · 当前工作稿 v{{ doc.version
        }}<template v-if="locked"> · 已锁定只读</template>
      </span>
    </div>
    <div class="assignRow" aria-label="分工设置">
      <label>负责人
        <select :value="task.owner" :disabled="!canAssign" :aria-label="doc.name + '负责人'" @change="onAssign('owner', ($event.target as HTMLSelectElement).value)">
          <option value="">待分派</option>
          <option v-for="m in people" :key="m.id" :value="m.id">{{ m.name }} · {{ m.job }}</option>
        </select>
      </label>
      <label>审阅人
        <select :value="task.reviewer" :disabled="!canAssign" :aria-label="doc.name + '审阅人'" @change="onAssign('reviewer', ($event.target as HTMLSelectElement).value)">
          <option value="">待分派</option>
          <option v-for="m in people" :key="m.id" :value="m.id">{{ m.name }} · {{ m.job }}</option>
        </select>
      </label>
      <label>截止日期
        <DatePicker :model-value="task.due" :disabled="!canAssign" :aria-label="doc.name + '截止日'" placeholder="未设置" @update:model-value="onAssign('due', $event)" />
      </label>
      <span v-if="!canAssign" class="note">你没有该项目的分派权限（需项目管理权）。</span>
    </div>

    <div class="dgrid">
      <section class="panel" aria-label="版本堆叠">
        <h3>版本堆叠</h3>
        <button class="ver" :class="{ on: selectedVer === null }" @click="selectedVer = null">
          <span class="v">工作稿 v{{ doc.version }}</span>
          <span class="pill" :class="pillClass">{{ doc.status }}</span>
          <span class="m">当前稿{{ doc.versionName ? " · " + doc.versionName : "" }}{{ doc.basedOn ? " · 基于 v" + doc.basedOn : "" }}</span>
        </button>
        <p v-if="histBusy" class="note">正在读取版本…</p>
        <p v-else-if="histError" class="note err">{{ histError }} <button class="linkBtn" @click="loadHistory">重试</button></p>
        <p v-else-if="!sortedHistory.length" class="note">还没有历史快照。手动建版后，旧稿会堆叠在这里。</p>
        <button
          v-for="v in sortedHistory"
          :key="v.data.version"
          class="ver"
          :class="{ on: selectedVer === v.data.version }"
          @click="selectedVer = v.data.version"
        >
          <span class="v">v{{ v.data.version }}</span>
          <span class="m">{{ authorOf(v) }} · {{ timeOf(v.at) }}<br />{{ v.name || v.note || "提交快照" }}</span>
        </button>
        <label class="fld">新版说明（可选）
          <input v-model="versionNote" maxlength="60" placeholder="如：按意见改车站牌" :disabled="locked || building" />
        </label>
        <button class="btn" :disabled="locked || building || !myRights.edit" @click="buildVersion">
          {{ building ? "建版中…" : "手动新建版本" }}
        </button>
        <p class="note">提交审阅不自动建版，新版由编辑手动创建；改状态也不会自动建版。</p>
      </section>

      <section class="panel" aria-label="内容预览">
        <h3>
          {{ doc.type === "脚本" ? "脚本正文" : "分镜" }} ·
          {{ selectedVer === null ? "工作稿 v" + doc.version : "快照 v" + selectedVer }}
          <template v-if="comparing && prevSnapshot">（与 v{{ prevSnapshot.data.version }} 对比）</template>
        </h3>
        <div v-if="doc.type === '脚本'" class="scriptBody">{{ viewDoc.body || "（正文为空）" }}</div>
        <div v-else class="shots">
          <button
            v-for="(s, i) in viewDoc.shots"
            :key="s.id"
            class="shot"
            :class="{ sel: s.id === selShotId, diff: comparing && diffShots.has(i + 1) }"
            :aria-label="'镜头' + (i + 1) + ' ' + (s.title || '未命名') + '，点击锚定评论'"
            @click="selShotId = s.id"
          >
            <span class="img">
              <img v-if="s.images[s.rev]" :src="src(s.images[s.rev])" alt="" />
              <span v-if="pinsOf(s.id)" class="pin" :aria-label="pinsOf(s.id) + ' 条未解决意见'">{{ pinsOf(s.id) }}</span>
            </span>
            <span class="cap">镜头{{ i + 1 }} · {{ s.title || "未命名" }}<template v-if="comparing && diffShots.has(i + 1)"> · 有差异</template></span>
          </button>
          <p v-if="!viewDoc.shots.length" class="note">这个文档还没有镜头。</p>
        </div>
        <div v-if="comparing" class="diffBox">
          <p v-if="!prevSnapshot" class="note">没有更早的快照可对比，先手动建一版。</p>
          <p v-else-if="!diffs.length" class="note">与 v{{ prevSnapshot.data.version }} 相比没有差异。</p>
          <ul v-else>
            <li v-for="d in diffs" :key="d.title">
              <b>{{ d.title }}</b>（{{ d.kind }}）
              <span v-for="p in d.values" :key="p.label" class="diffVal">{{ p.label }}：{{ p.left || "空" }} → {{ p.right || "空" }}</span>
            </li>
          </ul>
        </div>
        <div class="row">
          <button class="btn" :aria-pressed="comparing" @click="comparing = !comparing">
            {{ comparing ? "关闭对比" : "与上一版并排对比" }}
          </button>
        </div>

        <h3 class="mt">客户审阅链接</h3>
        <p v-if="demo" class="note">演示模式不能生成客户链接，请登录正式工作空间。</p>
        <template v-else>
          <div class="shareWrap"><ShareLinks :doc="doc" /></div>
          <p class="note">免登录链接钉住所选版本；客户评论/审批只进链接反馈，不会自动回写文档状态，也不会发通知，需在此查看处理。</p>
        </template>
      </section>

      <section class="panel" aria-label="审阅意见">
        <h3>审阅意见 <span class="note">共 {{ notes.length }} 条</span></h3>
        <p v-if="discError" class="note err">{{ discError }}</p>
        <div v-for="n in sortedNotes" :key="n.id" class="cmt">
          <div class="m">
            {{ n.name }} · {{ n.version == null ? "版本未知" : "工作稿 v" + n.version }}
            <template v-if="n.shotId"> · 镜头 {{ doc.shots.findIndex((s) => s.id === n.shotId) + 1 || "?" }}</template>
            <span v-if="n.done" class="done"> · 已解决</span>
          </div>
          <p>{{ n.text }}</p>
          <button class="btn small" @click="toggleDone(n)">{{ n.done ? "重新打开" : "标记已解决" }}</button>
        </div>
        <p v-if="!notes.length" class="note">暂无审阅意见。</p>
        <label class="fld">写意见（锚定{{ selShotNo ? "镜头 " + selShotNo : "整个文档" }} · 工作稿 v{{ doc.version }}，Ctrl/⌘+回车发送）
          <textarea
            v-model="commentText"
            :disabled="locked"
            placeholder="写清要改什么…"
            @keydown="onCommentKey"
          />
        </label>
        <div class="row">
          <button class="btn" :disabled="locked || sending" @click="sendComment">发表评论</button>
        </div>
        <h3 class="mt">状态流转</h3>
        <div class="row">
          <button class="btn pri" :disabled="locked || doc.status === '审阅中' || !myRights.edit" @click="submitReview">提交审阅</button>
          <button class="btn warn" :disabled="locked || !myRights.approve" @click="retake">退回需修改</button>
          <button class="btn ok" :disabled="locked || !myRights.approve" @click="approve">批准并锁定</button>
        </div>
        <p class="note">
          退回必须先写意见（会作为评论发表再转状态）。批准=转「已完成」，正文随之只读。
          当前批准权按现有项目权限（管理者或被授审批权的成员），负责人独有批准尚未在服务端收紧，待确认。
          分派/待审暂无通知通道。
        </p>
      </section>
    </div>
  </div>
</template>
<style scoped>
.detail{color:#242423}
.detail button{color:#242423}
.back{background:none;border:0;color:#315bdb;font-size:15px;font-weight:600;padding:8px 0;min-height:36px;cursor:pointer}
.toast{background:#242423;color:#fff;border-radius:12px;padding:10px 16px;font-size:15px;margin:0 0 12px}
.head{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.head h2{font-size:20px;margin:0;color:#242423}
.note{font-size:13px;color:#5f5f58;line-height:1.6}
.note.err{color:#c0453e}
.pill{font-size:12px;border-radius:999px;padding:3px 10px;font-weight:600;white-space:nowrap}
.st-unassigned{background:#eeeeea;color:#55554e}.st-doing{background:#e3ecfd;color:#2449b8}.st-review{background:#fdf0d3;color:#7d5608}.st-retake{background:#fde4d3;color:#96490f}.st-approved{background:#dff2e2;color:#22663a}
.assignRow{display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin-bottom:14px}
.assignRow label,.fld{display:flex;flex-direction:column;gap:4px;font-size:13px;color:#5f5f58}
.assignRow select,.assignRow input,.fld input,.fld textarea{color:#242423;border:1px solid rgba(36,36,35,.2);border-radius:10px;padding:8px 10px;font-size:15px;background:#fff;font-family:inherit;min-height:40px;box-sizing:border-box}
.fld{margin:12px 0}
.fld textarea{min-height:72px;resize:vertical;width:100%}
.dgrid{display:grid;grid-template-columns:200px minmax(0,1fr) 300px;gap:14px;align-items:start}
.panel{background:rgba(255,255,255,.78);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(36,36,35,.1);border-radius:20px;padding:16px;min-width:0}
.panel h3{font-size:15px;margin:0 0 12px;color:#242423}
.panel h3.mt{margin-top:20px}
.ver{display:block;width:100%;text-align:left;border:1px solid rgba(36,36,35,.12);border-radius:14px;padding:10px 12px;margin-bottom:8px;cursor:pointer;background:#fff;color:#242423;min-height:44px}
.ver.on{border-color:#315bdb;background:#edf2ff}
.ver .v{font-weight:700;font-size:15px;margin-right:6px}
.ver .m{display:block;font-size:13px;color:#5f5f58;margin-top:3px;line-height:1.5}
.shots{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.shot{border-radius:14px;overflow:hidden;border:1px solid rgba(36,36,35,.12);background:#fff;cursor:pointer;position:relative;text-align:left;padding:0;width:100%;color:#242423}
.shot.sel{outline:2px solid #315bdb;outline-offset:1px}
.shot.diff{outline:2px dashed #c47f16;outline-offset:1px}
.shot .img{display:block;height:84px;position:relative;background:linear-gradient(130deg,#dbe6f7,#f4f6fb)}
.shot .img img{width:100%;height:100%;object-fit:cover;display:block}
.shot .cap{display:block;font-size:13px;padding:8px 10px;color:#242423}
.pin{position:absolute;top:8px;right:8px;min-width:22px;height:22px;padding:0 5px;border-radius:999px;background:#c0453e;color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-sizing:border-box}
.scriptBody{white-space:pre-wrap;font-size:15px;line-height:1.8;background:#fff;border:1px solid rgba(36,36,35,.1);border-radius:14px;padding:14px;max-height:420px;overflow:auto;color:#242423}
.diffBox{margin-top:12px;font-size:13px;color:#242423}
.diffBox ul{margin:0;padding-left:18px;line-height:1.7}
.diffVal{display:block;color:#5f5f58}
.shareWrap{overflow-x:auto;max-width:100%;mask-image:linear-gradient(90deg,#000 92%,transparent);-webkit-mask-image:linear-gradient(90deg,#000 92%,transparent)}
.cmt{border-bottom:1px solid rgba(36,36,35,.1);padding:10px 0;font-size:15px;line-height:1.5;color:#242423}
.cmt p{margin:4px 0 8px;white-space:pre-wrap}
.cmt .m{font-size:13px;color:#5f5f58}
.cmt .done{color:#22663a;font-weight:600}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}
.btn{border:1px solid rgba(36,36,35,.2);background:#fff;border-radius:999px;padding:8px 16px;font-size:15px;color:#242423;font-weight:600;cursor:pointer;min-height:40px}
.btn.small{padding:4px 12px;font-size:13px;min-height:36px}
.btn.pri{background:#315bdb;color:#fff;border-color:#315bdb}
.btn.ok{background:#22663a;color:#fff;border-color:#22663a}
.btn.warn{background:#fff;color:#96490f;border-color:#e0a56a}
.btn:disabled{opacity:.45;cursor:not-allowed}
.linkBtn{background:none;border:0;color:#315bdb;font-size:13px;font-weight:600;cursor:pointer;padding:4px;min-height:36px}
.detail :focus-visible{outline:2px solid #315bdb;outline-offset:2px}
@media(max-width:1080px){.dgrid{grid-template-columns:180px minmax(0,1fr)}.dgrid .panel:last-child{grid-column:1/-1}}
@media(max-width:760px){.dgrid{grid-template-columns:minmax(0,1fr)}.shots{grid-template-columns:1fr 1fr}.assignRow label{flex:1 1 140px}.assignRow select,.assignRow input{width:100%}}
@media(prefers-reduced-motion:reduce){.detail *{transition:none!important;animation:none!important}}
</style>
