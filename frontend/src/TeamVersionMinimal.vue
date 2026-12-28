<script setup lang="ts">
/**
 * 团队极简轮次版（Julian 2026-12-27 修正版确认，原型 team-version-minimal-2026-12-27）。
 * Google 设计技能逐项：
 * - gemini-frontend-design：层级只留胶囊+一个动作，首屏版本控件 2-3 个；
 * - DESIGN.md token：--blue #315bdb / --ink #242423 / --muted #5f625c / 状态四色，字号写死 17/15/14/13/12；
 * - Atmospheric Glass 浅色：下拉/弹窗 rgba(255,255,255,.92)+blur，浅底不压内容；
 * - modern-web-guidance：原生 dialog、aria-haspopup/expanded、Esc 关闭、点击外部关闭；
 * - a11y：focus-visible 蓝色焦点环、按钮颜色字号逐类写死（防黑块白字大字）、触控 ≥36px；
 * - 响应式：下拉 max-width calc(100vw-28px)，390 窄屏不溢出。
 * 只在审阅模式挂载（版本操作不进编辑模式）。后端复用里程碑/检查点模型。
 */
import { computed, onMounted, onUnmounted, ref } from "vue";
import { ChevronDown, Lock } from "lucide-vue-next";
import { api, demo } from "./api/client";
import { suppressNextSave, applyVersionResult } from "./api/workspace";
import { archive } from "./history";
import type { Doc } from "./service";
import { assignRestoredDoc } from "./services/scriptSync";
import { useStudio } from "./store";
import {
  canApprove, canManage, diffGroups, inReview, isApproved, nodeLabel, nodeTime,
  statusLabel, type VersionNode,
} from "./teamVersion";
import { useVersionDiff } from "./useVersionDiff";
import TeamDiffList from "./TeamDiffList.vue";

const { doc, unresolved = 0 } = defineProps<{ doc: Doc; unresolved?: number }>();
const emit = defineEmits<{
  view: [doc: Doc | null, versionNo: number];
  locate: [shotId: string];
  restored: [];
}>();
const store = useStudio();
const base = "/frame/documents/" + encodeURIComponent(doc.id);
const vd = useVersionDiff(doc);
const { milestones, checkpoints, latest, role } = vd;

const open = ref(false);
const allOpen = ref(false);
const checkpointsOpen = ref(false);
const busy = ref("");
const error = ref("");
const toast = ref("");
let toastTimer = 0;
function say(text: string) {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 3200);
}
function fail(e: unknown) {
  error.value = (e as Error)?.message || "操作失败，请重试";
  say(error.value);
}

const latestNo = computed(() => latest.value?.versionNo ?? doc.version);
const latestStatus = computed(() =>
  latest.value ? statusLabel(latest.value.status) : statusLabel(doc.status),
);
const pillClass = (n?: VersionNode) =>
  ({ 已批准: "ok", 待审阅: "review", 已退回: "back", 已完成: "ok" })[
    n ? statusLabel(n.status) : latestStatus.value
  ] || "doing";
const timeText = (n: VersionNode) =>
  new Date(nodeTime(n)).toLocaleString("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
const initial = (name?: string) => (name || "?").trim().slice(0, 1) || "?";
const suggestedTitle = computed(() =>
  latestStatus.value === "已退回"
    ? "按退回意见修改版"
    : latestStatus.value === "已批准"
      ? "客户终审版"
      : "节奏定稿版",
);

// ---- 对话框 ----
type DialogKind = "submit" | "create" | "approve" | "return" | "diff" | "share" | "restore";
const dialog = ref<{ kind: DialogKind; node?: VersionNode }>();
const formTitle = ref("");
const formOpinion = ref("");
const shareDays = ref(7);
const sharePassword = ref("");
const shareUrl = ref("");
const dialogEl = ref<HTMLDialogElement>();

function openDialog(kind: DialogKind, node?: VersionNode) {
  open.value = false;
  error.value = "";
  formTitle.value = suggestedTitle.value;
  formOpinion.value = "";
  shareUrl.value = "";
  sharePassword.value = "";
  shareDays.value = 7;
  dialog.value = { kind, node };
  requestAnimationFrame(() => dialogEl.value?.showModal());
}
function closeDialog() {
  dialogEl.value?.close();
  dialog.value = undefined;
}
const diffPairOf = (n: VersionNode) => {
  const list = milestones.value;
  const i = list.findIndex((m) => m.versionNo === n.versionNo);
  const prev = i >= 0 ? list[i + 1] : undefined;
  return prev?.data && n.data ? { older: prev.data, newer: n.data } : undefined;
};
const approveDiff = computed(() =>
  dialog.value?.node ? diffPairOf(dialog.value.node) : undefined,
);
const approveCount = computed(() =>
  approveDiff.value
    ? diffGroups(approveDiff.value.older, approveDiff.value.newer).reduce(
        (n, g) => n + g.details.length, 0)
    : 0,
);

async function run(key: string, job: () => Promise<void>) {
  if (busy.value) return;
  busy.value = key;
  error.value = "";
  try {
    await job();
  } catch (e) {
    fail(e);
  } finally {
    busy.value = "";
  }
}

async function createMilestone(title: string): Promise<VersionNode> {
  if (demo) {
    const revision: Doc = {
      ...JSON.parse(JSON.stringify(doc)),
      version: doc.version + 1,
      status: "草稿",
    };
    await archive(revision, "", () => store.persistRevision(revision), Date.now(), title);
    assignRestoredDoc(doc, revision);
    store.touch(doc, "定格版本");
    await vd.load(true);
    const node = vd.latest.value;
    if (!node) throw Error("定格失败");
    return node;
  }
  await store.saveNow();
  const result = await api<{ revision: number; data: Doc; node: VersionNode }>(
    base + "/milestones", "POST", { title, description: "" },
  );
  if (result.data) {
    suppressNextSave();
    assignRestoredDoc(doc, result.data);
    applyVersionResult(result.revision, result.data);
  }
  if (result.node) vd.replaceNode(result.node);
  else await vd.load(true);
  return result.node || vd.latest.value!;
}

async function submitDialog() {
  const current = dialog.value;
  if (!current || busy.value) return;
  const node = current.node;
  await run(current.kind, async () => {
    if (current.kind === "submit" || current.kind === "create") {
      const title = formTitle.value.trim() || suggestedTitle.value;
      const created = await createMilestone(title);
      if (current.kind === "create") {
        say("已定格 v" + (created.versionNo ?? created.ref) + "「" + title + "」，未提交、不通知");
      } else if (demo) {
        vd.replaceNode({ ...created, status: "待审阅" }, created);
        doc.status = "审阅中";
        store.touch(doc, "提交新版");
        say("v" + (created.versionNo ?? created.ref) + " 已定格并提交审阅（演示）");
      } else {
        try {
          const returned = await api<VersionNode>(
            base + "/milestones/" + (created.versionNo ?? created.ref) + "/submit",
            "POST", {},
          );
          vd.replaceNode(returned, created);
          doc.status = "审阅中";
          say("v" + (created.versionNo ?? created.ref) + " 已定格并提交审阅，已通知所有者");
        } catch (e) {
          throw Error(
            "已定格 v" + (created.versionNo ?? created.ref) +
            "，但提交审阅失败：" + ((e as Error)?.message || "请重试"),
          );
        }
      }
    } else if (!node) return;
    else if (current.kind === "approve") {
      if (demo) {
        vd.replaceNode({ ...node, status: "已批准", locked: true }, node);
        doc.status = "已完成";
        store.touch(doc, "批准版本");
      } else {
        const returned = await api<VersionNode>(
          base + "/milestones/" + (node.versionNo ?? node.ref) + "/approve", "POST", {},
        );
        vd.replaceNode(returned, node);
        doc.status = "已完成";
      }
      say("v" + (node.versionNo ?? node.ref) + " 已批准并锁定");
    } else if (current.kind === "return") {
      if (!formOpinion.value.trim()) throw Error("退回必须填写意见");
      if (demo) {
        vd.replaceNode(
          { ...node, status: "已退回", returnOpinion: formOpinion.value.trim() }, node,
        );
        doc.status = "要求修改";
        store.touch(doc, "退回版本");
      } else {
        const returned = await api<VersionNode>(
          base + "/milestones/" + (node.versionNo ?? node.ref) + "/return",
          "POST", { opinion: formOpinion.value.trim() },
        );
        vd.replaceNode(returned, node);
        doc.status = "要求修改";
      }
      say("已退回，意见已变建版人的待办");
    } else if (current.kind === "restore") {
      if (demo) throw Error("演示模式无后端，恢复已禁用");
      await store.saveNow();
      const result = await api<{ revision: number; data: Doc }>(
        base + "/restore-node", "POST", { kind: node.kind, ref: node.ref },
      );
      suppressNextSave();
      assignRestoredDoc(doc, result.data);
      applyVersionResult(result.revision, result.data);
      await vd.load(true);
      emit("view", null, doc.version);
      emit("restored");
      say("已恢复，恢复前状态已另存检查点");
    } else if (current.kind === "share") {
      if (demo) throw Error("演示模式无后端，分享链接已禁用");
      if (node.versionNo == null) throw Error("该版本没有版本号，无法固定版本分享");
      const created = await api<{ id: string }>(base + "/links", "POST", {
        label: nodeLabel(node),
        pinned: node.versionNo,
        password: sharePassword.value,
        days: shareDays.value,
        commenting: true,
        approval: false,
        downloads: false,
      });
      const links = await api<{ id: string; ticket?: string }[]>(base + "/links");
      const link = links.find((l) => l.id === created.id);
      if (!link?.ticket) throw Error("链接已创建但未取到 ticket，请到分享设置里查看。");
      shareUrl.value = location.origin + location.pathname + "#/guest/" + link.ticket;
      say("分享链接已创建，请复制");
      return;
    }
    closeDialog();
  });
}

function viewNode(n: VersionNode) {
  open.value = false;
  allOpen.value = false;
  if (!n.data) {
    fail(Error("该版本未返回文档数据，无法只读预览。"));
    return;
  }
  if (n.versionNo === latestNo.value) {
    emit("view", null, doc.version);
    return;
  }
  emit("view", JSON.parse(JSON.stringify(n.data)) as Doc, n.versionNo ?? doc.version);
  say("正在查看 v" + (n.versionNo ?? n.ref) + "，只读");
}
async function copyShareUrl() {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    say("链接已复制");
  } catch {
    error.value = "复制失败，请选中链接手动复制。";
  }
}
function onDocClick(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest(".tvm")) open.value = false;
}
onMounted(() => {
  void vd.load();
  document.addEventListener("click", onDocClick);
});
onUnmounted(() => document.removeEventListener("click", onDocClick));
</script>

<template>
  <div class="tvm">
    <button
      class="tvm-capsule"
      aria-haspopup="true"
      :aria-expanded="open"
      @click.stop="open = !open"
    >
      v{{ latestNo }} · {{ latestStatus }}<ChevronDown :size="15" />
    </button>
    <template v-if="latest && inReview(latest)">
      <template v-if="canApprove(role)">
        <button class="tvm-btn tvm-primary" :disabled="!!busy" @click="openDialog('approve', latest)">批准</button>
        <button class="tvm-btn" :disabled="!!busy" @click="openDialog('return', latest)">退回</button>
      </template>
      <span v-else class="tvm-wait">等所有者批准</span>
    </template>
    <button v-else class="tvm-btn tvm-primary" :disabled="!!busy" @click="openDialog('submit')">
      提交新版
    </button>

    <div v-if="open" class="tvm-dropdown" role="menu" aria-label="最近版本">
      <p class="tvm-ddhead">最近版本 · 点一行动作看差异 / 分享 / 查看</p>
      <p v-if="vd.loading.value" class="tvm-muted">正在读取版本…</p>
      <p v-else-if="vd.error.value" class="tvm-muted" role="alert">读取版本失败：{{ vd.error.value }}</p>
      <p v-else-if="!milestones.length" class="tvm-muted">还没有版本，点「提交新版」定格第一版。</p>
      <div v-for="n in milestones.slice(0, 4)" :key="String(n.ref)" class="tvm-row">
        <b>v{{ n.versionNo ?? n.ref }} · {{ n.title || "未命名版本" }}</b>
        <span class="tvm-pill" :class="pillClass(n)">{{ statusLabel(n.status) }}</span>
        <span v-if="n.locked || isApproved(n)" class="tvm-pill lock"><Lock :size="11" />已锁定</span>
        <span class="tvm-rowacts">
          <button
            class="tvm-mini"
            :disabled="!diffPairOf(n)"
            :title="diffPairOf(n) ? '' : '首版，无对比'"
            @click="openDialog('diff', n)"
          >看差异</button>
          <button class="tvm-mini" @click="openDialog('share', n)">分享此版本</button>
          <button class="tvm-mini" @click="viewNode(n)">查看此版</button>
        </span>
        <small class="tvm-meta">
          <span class="tvm-avatar">{{ initial(n.authorName) }}</span>{{ n.authorName || "未记录" }} · {{ timeText(n) }}
        </small>
      </div>
      <div class="tvm-ddfoot">
        <button class="tvm-btn" @click="openDialog('create')">新建版本</button>
        <button class="tvm-btn" @click="open = false; allOpen = true">全部版本</button>
      </div>
    </div>

    <div v-if="allOpen" class="tvm-all" role="dialog" aria-label="全部版本">
      <div class="tvm-allwrap">
        <button class="tvm-btn" @click="allOpen = false">← 回到分镜</button>
        <h3>全部版本</h3>
        <div v-for="n in milestones" :key="String(n.ref)" class="tvm-row big">
          <b>v{{ n.versionNo ?? n.ref }} · {{ n.title || "未命名版本" }}</b>
          <span class="tvm-pill" :class="pillClass(n)">{{ statusLabel(n.status) }}</span>
          <span v-if="n.locked || isApproved(n)" class="tvm-pill lock"><Lock :size="11" />已锁定</span>
          <span class="tvm-rowacts">
            <button class="tvm-mini" :disabled="!diffPairOf(n)" :title="diffPairOf(n) ? '' : '首版，无对比'" @click="openDialog('diff', n)">看差异</button>
            <button class="tvm-mini" @click="openDialog('share', n)">分享此版本</button>
            <button class="tvm-mini" @click="viewNode(n)">查看此版</button>
            <button
              v-if="canManage(role)"
              class="tvm-mini"
              @click="openDialog('restore', n)"
            >恢复</button>
          </span>
          <small class="tvm-meta">
            <span class="tvm-avatar">{{ initial(n.authorName) }}</span>{{ n.authorName || "未记录" }} · {{ timeText(n) }}
          </small>
          <small v-if="n.approvedByName" class="tvm-trace ok">{{ n.approvedByName }} 已批准</small>
          <small v-if="n.returnedByName" class="tvm-trace bad">
            {{ n.returnedByName }} 已退回<template v-if="n.returnOpinion"> ·「{{ n.returnOpinion }}」</template>
          </small>
        </div>
        <div class="tvm-autosave">
          <button
            class="tvm-autosave-head"
            :aria-expanded="checkpointsOpen"
            @click="checkpointsOpen = !checkpointsOpen"
          >
            自动保存已开启 · 恢复到某个时间点 {{ checkpointsOpen ? "▾" : "›" }}
          </button>
          <template v-if="checkpointsOpen">
            <p v-if="!checkpoints.length" class="tvm-muted">暂无自动检查点（有改动时每 15 分钟存一个）。</p>
            <div v-for="c in checkpoints" :key="String(c.ref)" class="tvm-checkpoint">
              <span class="tvm-avatar">{{ initial(c.authorName) }}</span>
              <span>{{ timeText(c) }} {{ c.authorName || "未记录" }} {{ c.summary || "自动保存" }}</span>
              <button
                class="tvm-mini"
                :disabled="!canManage(role) || demo"
                :title="demo ? '演示模式无后端，恢复已禁用' : canManage(role) ? '' : '成员只看'"
                @click="openDialog('restore', c)"
              >恢复到这里</button>
            </div>
          </template>
        </div>
      </div>
    </div>

    <dialog ref="dialogEl" class="tvm-dialog" @close="dialog = undefined">
      <template v-if="dialog">
        <template v-if="dialog.kind === 'submit' || dialog.kind === 'create'">
          <h3>{{ dialog.kind === "submit" ? "提交新版" : "新建版本（只定格，不提交）" }}</h3>
          <p class="tvm-hint">
            {{ dialog.kind === "submit"
              ? "确认即定格当前内容建版、状态变待审阅，并通知所有者。不用先建版再提交。"
              : "把当前内容定格成一版留底，状态制作中，不通知任何人。" }}
          </p>
          <label class="tvm-label">这一版叫什么
            <input v-model="formTitle" class="tvm-input" maxlength="80" />
          </label>
          <div class="tvm-dialogacts">
            <button class="tvm-btn" @click="closeDialog">取消</button>
            <button class="tvm-btn tvm-primary" :disabled="!!busy" @click="submitDialog">
              {{ dialog.kind === "submit" ? "定格并提交审阅" : "定格这一版" }}
            </button>
          </div>
        </template>
        <template v-else-if="dialog.kind === 'approve' && dialog.node">
          <h3>批准 v{{ dialog.node.versionNo ?? dialog.node.ref }} 前看一屏</h3>
          <p class="tvm-hint">确认后该版本锁定只读，批准人和时间留痕。</p>
          <div class="tvm-checkline ok">✓ 差异摘要：{{ approveCount }} 处修改，清单在下面</div>
          <div class="tvm-checkline" :class="unresolved ? 'warn' : 'ok'">
            {{ unresolved ? "! 未解决评论 " + unresolved + " 条，提示不硬拦" : "✓ 未解决评论 0 条" }}
          </div>
          <div class="tvm-checkline ok">✓ 批准后锁定只读，留痕批准人</div>
          <TeamDiffList
            v-if="approveDiff"
            :older="approveDiff.older"
            :newer="approveDiff.newer"
            @locate="(id) => { closeDialog(); emit('locate', id); }"
          />
          <p v-else class="tvm-muted">首版，无对比。</p>
          <div class="tvm-dialogacts">
            <button class="tvm-btn" @click="closeDialog">再看看</button>
            <button class="tvm-btn tvm-primary" :disabled="!!busy" @click="submitDialog">确认批准并锁定</button>
          </div>
        </template>
        <template v-else-if="dialog.kind === 'return'">
          <h3>退回这一版</h3>
          <p class="tvm-hint">退回意见必填，会变成建版人的待办。</p>
          <label class="tvm-label">退回意见
            <textarea v-model="formOpinion" class="tvm-input" placeholder="哪里要改" rows="3" maxlength="1000" />
          </label>
          <div class="tvm-dialogacts">
            <button class="tvm-btn" @click="closeDialog">取消</button>
            <button
              class="tvm-btn tvm-primary"
              :disabled="!!busy || !formOpinion.trim()"
              @click="submitDialog"
            >确认退回</button>
          </div>
        </template>
        <template v-else-if="dialog.kind === 'diff' && dialog.node">
          <h3>v{{ dialog.node.versionNo ?? dialog.node.ref }} · {{ dialog.node.title || "未命名版本" }} 的差异</h3>
          <p class="tvm-hint">与上一版比，点一行定位到镜头。</p>
          <TeamDiffList
            v-if="diffPairOf(dialog.node)"
            :older="diffPairOf(dialog.node)!.older"
            :newer="diffPairOf(dialog.node)!.newer"
            @locate="(id) => { closeDialog(); emit('locate', id); }"
          />
          <p v-else class="tvm-muted">首版，无对比。</p>
          <div class="tvm-dialogacts">
            <button class="tvm-btn" @click="closeDialog">关闭</button>
          </div>
        </template>
        <template v-else-if="dialog.kind === 'share' && dialog.node">
          <h3>分享 v{{ dialog.node.versionNo ?? dialog.node.ref }}（免登录客户链接）</h3>
          <p class="tvm-hint">免登录客户审阅链接，锁定这一版，后续修改不影响客户看到的内容。</p>
          <div v-if="shareUrl" class="tvm-linkbox">{{ shareUrl }}</div>
          <template v-else>
            <label class="tvm-label">有效天数
              <input v-model.number="shareDays" type="number" min="1" max="90" class="tvm-input" />
            </label>
            <label class="tvm-label">口令（留空不设）
              <input v-model="sharePassword" class="tvm-input" autocomplete="off" />
            </label>
          </template>
          <div class="tvm-dialogacts">
            <button class="tvm-btn" @click="closeDialog">关闭</button>
            <button v-if="shareUrl" class="tvm-btn tvm-primary" @click="copyShareUrl">复制链接</button>
            <button v-else class="tvm-btn tvm-primary" :disabled="!!busy || demo" :title="demo ? '演示模式无后端，分享已禁用' : ''" @click="submitDialog">生成链接</button>
          </div>
        </template>
        <template v-else-if="dialog.kind === 'restore' && dialog.node">
          <h3>恢复到 {{ nodeLabel(dialog.node) }}？</h3>
          <p class="tvm-hint">恢复前当前状态会自动另存检查点，版本号不涨重复号。</p>
          <div class="tvm-dialogacts">
            <button class="tvm-btn" @click="closeDialog">取消</button>
            <button class="tvm-btn tvm-primary" :disabled="!!busy" @click="submitDialog">确认恢复</button>
          </div>
        </template>
        <p v-if="error" class="tvm-error" role="alert">{{ error }}</p>
      </template>
    </dialog>
    <div v-if="toast" class="tvm-toast" role="status">{{ toast }}</div>
  </div>
</template>

<style scoped>
.tvm{position:relative;display:flex;align-items:center;gap:9px;flex-wrap:wrap;color:#242423}
.tvm button{font-size:13px;font-weight:600;color:#242423;background:#fff;border:1px solid rgba(36,36,35,.12);border-radius:9px;padding:7px 13px;min-height:36px;cursor:pointer;transition:background 180ms cubic-bezier(.22,1,.36,1)}
.tvm button:hover:not(:disabled){background:#edf2ff;border-color:rgba(49,91,219,.4)}
.tvm button:disabled{opacity:.45;cursor:not-allowed}
.tvm button:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.tvm .tvm-capsule{border-radius:9999px;background:#edf2ff;color:#315bdb;border-color:rgba(49,91,219,.35);font-size:14px;padding:8px 16px;display:inline-flex;align-items:center;gap:8px}
.tvm .tvm-primary{background:#315bdb;color:#fff;border-color:#315bdb}
.tvm .tvm-primary:hover:not(:disabled){background:#2749b4;color:#fff}
.tvm-wait{font-size:13px;color:#5f625c}
.tvm-dropdown{position:absolute;right:0;top:calc(100% + 8px);width:400px;max-width:calc(100vw - 28px);background:rgba(255,255,255,.92);backdrop-filter:blur(24px);border:1px solid rgba(36,36,35,.12);border-radius:16px;box-shadow:0 16px 48px rgba(0,0,0,.18);padding:10px;z-index:40}
.tvm-ddhead{font-size:13px;color:#5f625c;padding:4px 8px 8px;margin:0}
.tvm-muted{font-size:13px;color:#5f625c;padding:8px}
.tvm-row{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:10px 8px;border-radius:11px}
.tvm-row:hover{background:#edf2ff}
.tvm-row b{font-size:14px;font-weight:700;color:#242423}
.tvm-row.big{padding:13px 10px;border-bottom:1px solid rgba(36,36,35,.12);border-radius:0}
.tvm-row.big b{font-size:15px}
.tvm-pill{font-size:12px;font-weight:700;border-radius:9999px;padding:2px 9px;white-space:nowrap;background:#edf2ff;color:#315bdb;display:inline-flex;align-items:center;gap:3px}
.tvm-pill.review{background:#fdf3e0;color:#925715}
.tvm-pill.ok{background:#e7f4ec;color:#1d7a4c}
.tvm-pill.back{background:#fdecea;color:#b3382e}
.tvm-pill.lock{background:#eceee9;color:#5f625c}
.tvm-rowacts{margin-left:auto;display:flex;gap:5px}
.tvm .tvm-mini{font-size:12px;padding:5px 10px;min-height:32px}
.tvm-meta{flex-basis:100%;font-size:12px;color:#5f625c;display:flex;align-items:center;gap:6px}
.tvm-avatar{width:20px;height:20px;border-radius:50%;background:#315bdb;color:#fff;font-size:11px;font-weight:700;display:inline-grid;place-items:center;flex:none}
.tvm-trace{flex-basis:100%;font-size:12px;font-weight:600}
.tvm-trace.ok{color:#1d7a4c}.tvm-trace.bad{color:#b3382e}
.tvm-ddfoot{display:flex;gap:8px;border-top:1px solid rgba(36,36,35,.12);margin-top:6px;padding-top:8px}
.tvm-ddfoot .tvm-btn{flex:1}
.tvm-all{position:fixed;inset:0;z-index:50;background:#f4f5f3;overflow:auto;padding:18px}
.tvm-allwrap{max-width:880px;margin:0 auto;background:rgba(255,255,255,.72);border:1px solid rgba(36,36,35,.12);border-radius:18px;padding:18px}
.tvm-allwrap h3{font-size:17px;margin:14px 0 6px;color:#242423}
.tvm-autosave{margin-top:16px;border-top:1px dashed rgba(36,36,35,.12);padding-top:12px}
.tvm .tvm-autosave-head{width:100%;text-align:left;background:transparent;border:0;color:#5f625c;font-size:13px;padding:8px 6px}
.tvm-checkpoint{display:flex;align-items:center;gap:8px;font-size:13px;color:#3d3f3c;padding:9px 6px;border-bottom:1px dashed rgba(36,36,35,.12)}
.tvm-checkpoint .tvm-mini{margin-left:auto}
.tvm-dialog{width:min(560px,94vw);padding:22px;border-radius:16px;background:#fff;border:1px solid rgba(36,36,35,.12);box-shadow:0 18px 60px rgba(0,0,0,.22);max-height:90vh;overflow:auto;color:#242423}
.tvm-dialog::backdrop{background:rgba(22,22,23,.35);backdrop-filter:blur(3px)}
.tvm-dialog h3{font-size:17px;margin:0 0 6px;color:#242423}
.tvm-hint{font-size:13px;color:#5f625c;margin:0 0 14px}
.tvm-label{display:block;font-size:13px;font-weight:600;color:#242423;margin:12px 0 5px}
.tvm-input{display:block;width:100%;box-sizing:border-box;margin-top:5px;border:1px solid rgba(36,36,35,.12);border-radius:9px;padding:9px 11px;font-size:14px;color:#242423;background:#fff}
.tvm-input:focus-visible{outline:2px solid #315bdb;outline-offset:1px}
.tvm-dialogacts{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}
.tvm-checkline{font-size:14px;padding:8px 0;border-bottom:1px dashed rgba(36,36,35,.12);color:#242423}
.tvm-checkline.ok{color:#1d7a4c}.tvm-checkline.warn{color:#925715}
.tvm-linkbox{background:#edf2ff;color:#315bdb;border-radius:9px;padding:10px 12px;font-size:13px;font-weight:600;word-break:break-all}
.tvm-error{font-size:13px;color:#b3382e}
.tvm-toast{position:fixed;bottom:26px;left:50%;transform:translateX(-50%);background:#242423;color:#fff;border-radius:9999px;padding:11px 20px;font-size:14px;font-weight:600;max-width:92vw;z-index:60;box-shadow:0 10px 32px rgba(0,0,0,.25)}
@media (max-width:640px){.tvm-dropdown{position:fixed;left:14px;right:14px;top:118px;width:auto;max-width:none}}
@media (prefers-reduced-motion:reduce){.tvm button{transition:none}}
</style>
