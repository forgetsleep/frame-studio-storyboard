<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { X, Ellipsis, ChevronDown, ChevronRight, Lock } from "lucide-vue-next";
import { api, demo } from "./api/client";
import { active, roster, type Role } from "./api/spaces";
import { user } from "./api/auth";
import { suppressNextSave, applyVersionResult } from "./api/workspace";
import { archive, versions } from "./history";
import type { Doc, Feedback } from "./service";
import { assignRestoredDoc } from "./services/scriptSync";
import { useStudio } from "./store";
import {
  approveReason,
  canApprove,
  canManage,
  diffChips,
  diffSentence,
  inReview,
  isApproved,
  manageReason,
  nodeKey,
  nodeLabel,
  nodeTime,
  statusLabel,
  type DiffType,
  type Timeline,
  type VersionNode,
} from "./teamVersion";
import TeamDiffList from "./TeamDiffList.vue";

const { doc, disabled, unresolvedComments, unfinishedTasks } = defineProps<{
  doc: Doc;
  disabled?: boolean;
  unresolvedComments?: number;
  unfinishedTasks?: number;
}>();
const emit = defineEmits<{
  close: [];
  view: [doc: Doc | null];
  locate: [shotId: string];
  restored: [];
}>();
const store = useStudio();
const base = "/frame/documents/" + encodeURIComponent(doc.id);

const loading = ref(true);
const busy = ref("");
const error = ref("");
const toast = ref("");
let toastTimer = 0;
function say(text: string) {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 3200);
}
function fail(e: unknown, prefix = "") {
  error.value = prefix + ((e as Error)?.message || "操作失败，请重试");
  say(error.value);
}

const nodes = ref<VersionNode[]>([]);
const role = ref<Role | undefined>(active.value?.role);
const demoMode = demo;
const checkpointsOpen = ref(false);
const selectedKey = ref("current");
const expandedDiff = ref("");
// 里程碑卡胶囊选中的差异类型（按节点记），传给清单组件受控筛选。
const diffTypeByNode = ref<Record<string, DiffType | "">>({});
function chipClick(node: VersionNode, type: DiffType | "none") {
  const key = nodeKey(node);
  if (expandedDiff.value !== key) {
    expandedDiff.value = key;
    diffTypeByNode.value = { ...diffTypeByNode.value, [key]: type === "none" ? "" : type };
  } else if (type !== "none") {
    // 已展开时再点同类型胶囊取消筛选（清单不收起），点其他类型切换筛选。
    diffTypeByNode.value = {
      ...diffTypeByNode.value,
      [key]: diffTypeByNode.value[key] === type ? "" : type,
    };
  } else expandedDiff.value = "";
}
// 轻量版固定对比：与上一版 / 与已批准版，older→newer 真实计算。
const compare = ref<{ older: VersionNode; newer: VersionNode; label: string } | undefined>();
const menuKey = ref("");
const openGroups = ref<Set<string>>(new Set());

const sorted = computed(() =>
  [...nodes.value].sort((a, b) => nodeTime(b) - nodeTime(a)),
);
const milestones = computed(() =>
  sorted.value.filter((n) => n.kind === "milestone"),
);
const checkpoints = computed(() =>
  sorted.value.filter((n) => n.kind === "checkpoint"),
);
type CheckpointGroup = { day: string; label: string; kids: VersionNode[] };
const checkpointGroups = computed<CheckpointGroup[]>(() => {
  const out: CheckpointGroup[] = [];
  for (const n of checkpoints.value) {
    const day = new Date(nodeTime(n)).toLocaleDateString("zh-CN");
    const last = out[out.length - 1];
    if (last?.day === day) {
      last.kids.push(n);
      last.label = "自动检查点 · " + day + "（" + last.kids.length + " 个）";
    } else
      out.push({ day, label: "自动检查点 · " + day + "（1 个）", kids: [n] });
  }
  return out;
});
const byKey = (key: string) => sorted.value.find((n) => nodeKey(n) === key);
function prevMilestone(n: VersionNode) {
  const list = milestones.value;
  const i = list.findIndex((m) => nodeKey(m) === nodeKey(n));
  return i >= 0 ? list[i + 1] : undefined;
}
function approvedTarget(n: VersionNode) {
  return milestones.value.find(
    (m) => nodeKey(m) !== nodeKey(n) && isApproved(m),
  );
}
function openCompare(older: VersionNode, newer: VersionNode, label: string) {
  menuKey.value = "";
  compare.value =
    compare.value?.label === label &&
    nodeKey(compare.value.newer) === nodeKey(newer)
      ? undefined
      : { older, newer, label };
}
const currentVersionNo = computed(() => {
  const sel = byKey(selectedKey.value);
  return sel?.kind === "milestone" && sel.versionNo != null
    ? sel.versionNo
    : doc.version;
});

async function load() {
  loading.value = true;
  error.value = "";
  try {
    if (demoMode) {
      role.value = "OWNER";
      const snaps = await versions(doc.id);
      nodes.value = snaps.map((s) => ({
        kind: "milestone" as const,
        ref: s.data.version,
        versionNo: s.data.version,
        title: s.name || s.note || "版本 " + s.data.version,
        description: s.note && s.note !== s.name ? s.note : "",
        status: s.data.status,
        at: s.at,
        authorId: s.authorId,
        authorName: s.authorName || "本机用户",
        approvedByName: s.approvedByName,
        approvedAt: s.approvedAt,
        returnedByName: s.returnedByName,
        returnedAt: s.returnedAt,
        returnOpinion: s.returnOpinion,
        locked: false,
        data: s.data,
      }));
    } else {
      const timeline = await api<Timeline>(base + "/timeline");
      nodes.value = timeline.nodes || [];
      role.value = timeline.role || active.value?.role;
    }
  } catch (e) {
    nodes.value = [];
    fail(e, "读取版本历史失败：");
  } finally {
    loading.value = false;
  }
}
onMounted(load);

function viewNode(n: VersionNode) {
  menuKey.value = "";
  if (!n.data) {
    error.value = "该节点未返回文档数据，无法只读预览。";
    say(error.value);
    return;
  }
  selectedKey.value = nodeKey(n);
  emit("view", JSON.parse(JSON.stringify(n.data)) as Doc);
}
function viewCurrent() {
  selectedKey.value = "current";
  emit("view", null);
}
function toggleGroup(day: string) {
  const next = new Set(openGroups.value);
  if (next.has(day)) next.delete(day);
  else next.add(day);
  openGroups.value = next;
}
const timeText = (n: VersionNode) =>
  new Date(nodeTime(n)).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const initial = (name?: string) => (name || "?").trim().slice(0, 1) || "?";
const pillClass = (n: VersionNode) =>
  ({
    已批准: "ok",
    待审阅: "review",
    已退回: "back",
    已完成: "ok",
  })[statusLabel(n.status)] || "doing";
const stampText = (at?: number) =>
  at
    ? new Date(at).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
// 检查点摘要写明修改人：summary 本身只有差异句，前缀作者；无 summary 时
// 与更旧的相邻节点真实计算，算不出就明示，不编造。
function checkpointSummary(n: VersionNode): string {
  const who = n.authorName || "未记录";
  let text = (n.summary || "").trim();
  if (!text) {
    const i = sorted.value.findIndex((x) => nodeKey(x) === nodeKey(n));
    const older = i >= 0 ? sorted.value[i + 1] : undefined;
    text =
      older?.data && n.data ? diffSentence(older.data, n.data) : "自动保存";
  }
  return text.startsWith(who) ? text : who + "：" + text;
}

// ---- 弹窗 ----
type DialogKind =
  | "save"
  | "rename"
  | "promote"
  | "approve"
  | "return"
  | "share"
  | "restore"
  | "deleteInfo"
  | "copy";
const dialog = ref<{ kind: DialogKind; node?: VersionNode }>();
const formTitle = ref("");
const formDesc = ref("");
const formOpinion = ref("");
const shareDays = ref(7);
const sharePassword = ref("");
const shareUrl = ref("");
const tasksNote = ref("");
const tasksCount = ref<number | null>(null);

function openDialog(kind: DialogKind, node?: VersionNode) {
  menuKey.value = "";
  error.value = "";
  formTitle.value = node?.title || "";
  formDesc.value = node?.description || "";
  formOpinion.value = "";
  shareUrl.value = "";
  sharePassword.value = "";
  shareDays.value = 7;
  dialog.value = { kind, node };
  if (kind === "approve" && node) loadTasks();
}
function loadTasks() {
  // 小团队化后批准检查单按文档级分工状态计，不再读镜头级任务接口。
  tasksCount.value = unfinishedTasks ?? (doc.status === "已完成" ? 0 : 1);
  tasksNote.value = doc.status === "已完成"
    ? "文档分工状态已完成。"
    : "按文档分工状态计：当前文档尚未完成，批准只锁定这一版内容。";
}
const approvePrev = computed(() => {
  const node = dialog.value?.node;
  if (!node) return undefined;
  return milestones.value.find(
    (m) => nodeTime(m) < nodeTime(node) && isApproved(m),
  );
});
function replaceNode(returned: VersionNode, fallback?: VersionNode) {
  const key = nodeKey(returned);
  const i = nodes.value.findIndex(
    (n) =>
      nodeKey(n) === key ||
      (fallback && nodeKey(n) === nodeKey(fallback)) ||
      (returned.kind === "milestone" &&
        n.kind === "milestone" &&
        returned.versionNo != null &&
        n.versionNo === returned.versionNo),
  );
  const merged = { ...(i >= 0 ? nodes.value[i] : fallback), ...returned };
  if (!merged.data && i >= 0) merged.data = nodes.value[i].data;
  if (i >= 0) nodes.value.splice(i, 1, merged);
  else nodes.value.unshift(merged);
}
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
const milestoneNo = (n: VersionNode) => n.versionNo ?? n.ref;

async function submitDialog() {
  const current = dialog.value;
  if (!current || busy.value) return;
  const node = current.node;
  await run(current.kind, async () => {
    if (current.kind === "save") {
      if (!formTitle.value.trim()) throw Error("请填写版本标题");
      if (demoMode) {
        const revision: Doc = {
          ...JSON.parse(JSON.stringify(doc)),
          version: doc.version + 1,
          status: "草稿",
        };
        try {
          await archive(
            doc,
            formDesc.value.trim(),
            () => store.persistRevision(revision),
            Date.now(),
            formTitle.value.trim(),
          );
        } catch (e) {
          if (e instanceof DOMException && e.name === "ConstraintError")
            throw Error("当前版本已保存过快照（演示模式），有新改动后再保存。");
          throw e;
        }
        assignRestoredDoc(doc, revision);
        store.touch(doc, "保存到版本历史");
        await load();
        say("已保存到版本历史（演示模式，本机快照）");
      } else {
        await store.saveNow();
        const result = await api<{ revision: number; data: Doc; node: VersionNode }>(
          base + "/milestones",
          "POST",
          { title: formTitle.value.trim(), description: formDesc.value.trim() },
        );
        if (result.data) {
          suppressNextSave();
          assignRestoredDoc(doc, result.data);
          applyVersionResult(result.revision, result.data);
        }
        if (result.node) replaceNode(result.node);
        else await load();
        say("已保存到版本历史");
      }
    } else if (!node) return;
    else if (current.kind === "rename") {
      if (!formTitle.value.trim()) throw Error("请填写版本标题");
      // PATCH 契约未定返回体：回节点则就地替换，只回确认则回读时间线再更新 UI。
      const returned = await api<Partial<VersionNode>>(
        base + "/milestones/" + milestoneNo(node),
        "PATCH",
        { title: formTitle.value.trim(), description: formDesc.value.trim() },
      );
      if (returned && returned.kind) replaceNode(returned as VersionNode, node);
      else await load();
      say("版本信息已更新");
    } else if (current.kind === "promote") {
      if (!formTitle.value.trim()) throw Error("请填写版本标题");
      const returned = await api<VersionNode>(
        base + "/checkpoints/" + encodeURIComponent(String(node.ref)) + "/promote",
        "POST",
        { title: formTitle.value.trim(), description: formDesc.value.trim() },
      );
      replaceNode(returned, node);
      say("检查点已升级为里程碑");
    } else if (current.kind === "approve") {
      const returned = await api<VersionNode>(
        base + "/milestones/" + milestoneNo(node) + "/approve",
        "POST",
        {},
      );
      replaceNode(returned, node);
      say("已批准 " + nodeLabel(node));
    } else if (current.kind === "return") {
      if (!formOpinion.value.trim()) throw Error("退回必须填写意见");
      const returned = await api<VersionNode>(
        base + "/milestones/" + milestoneNo(node) + "/return",
        "POST",
        { opinion: formOpinion.value.trim() },
      );
      replaceNode(returned, node);
      say("已退回 " + nodeLabel(node));
    } else if (current.kind === "restore") {
      if (demoMode) {
        if (!node.data) throw Error("该节点没有可恢复的数据");
        const revision: Doc = {
          ...JSON.parse(JSON.stringify(node.data)),
          parent: doc.parent,
          version: doc.version + 1,
          status: "草稿",
        };
        const hasCurrent = nodes.value.some(
          (n) => n.kind === "milestone" && n.versionNo === doc.version,
        );
        if (!hasCurrent)
          await archive(
            doc,
            "恢复前自动保存",
            () => store.persistRevision(revision),
            Date.now(),
            "恢复前自动保存",
          );
        else store.persistRevision(revision);
        assignRestoredDoc(doc, revision);
        store.touch(doc, "恢复版本");
        await load();
      } else {
        await store.saveNow();
        const result = await api<{ revision: number; data: Doc }>(
          base + "/restore-node",
          "POST",
          { kind: node.kind, ref: node.ref },
        );
        suppressNextSave();
        assignRestoredDoc(doc, result.data);
        applyVersionResult(result.revision, result.data);
        await load();
      }
      selectedKey.value = "current";
      emit("view", null);
      emit("restored");
      say("已恢复到 " + nodeLabel(node) + "，继续编辑的是新草稿");
    } else if (current.kind === "deleteInfo") {
      await api(base + "/milestones/" + milestoneNo(node) + "/info", "DELETE");
      nodes.value = nodes.value.filter((n) => nodeKey(n) !== nodeKey(node));
      say("已删除版本信息");
    } else if (current.kind === "copy") {
      const result = await api<{ revision: number; data: Doc }>(
        base + "/copy-node",
        "POST",
        { kind: node.kind, ref: node.ref },
      );
      if (result.data && !store.d.docs.some((d) => d.id === result.data.id)) {
        suppressNextSave();
        store.d.docs.unshift(result.data);
        applyVersionResult(result.revision, result.data);
      }
      say("已复制为新文档：" + (result.data?.name || nodeLabel(node)));
    } else if (current.kind === "share") {
      if (node.versionNo == null) throw Error("该节点没有版本号，无法固定版本分享");
      const created = await api<{ id: string }>(base + "/links", "POST", {
        label: formTitle.value.trim() || nodeLabel(node),
        pinned: node.versionNo,
        password: sharePassword.value,
        days: shareDays.value,
        commenting: true,
        approval: false,
        downloads: false,
      });
      const links = await api<{ id: string; ticket?: string }[]>(base + "/links");
      const link = links.find((l) => l.id === created.id);
      if (!link?.ticket)
        throw Error("链接已创建但未取到 ticket，请到分享设置里查看。");
      shareUrl.value =
        location.origin + location.pathname + "#/guest/" + link.ticket;
      say("分享链接已创建，请复制");
      return; // 保持弹窗打开展示链接
    }
    dialog.value = undefined;
  });
}
function submitReview(node: VersionNode) {
  void run("submit", async () => {
    const returned = await api<VersionNode>(
      base + "/milestones/" + milestoneNo(node) + "/submit",
      "POST",
      {},
    );
    replaceNode(returned, node);
    say("已提交审阅（未自动建版）");
  });
}
async function copyShareUrl() {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    say("链接已复制");
  } catch {
    error.value = "复制失败，请选中链接手动复制。";
  }
}

// ---- 评论跨版 ----
type CommentRow = {
  key: string;
  where: string;
  shotId?: string;
  author: string;
  text: string;
  version: number;
  done: boolean;
  resolvedInVersion?: number;
  container: (string | Feedback)[];
  index: number;
};
const commentRows = computed<CommentRow[]>(() => {
  const rows: CommentRow[] = [];
  const collect = (
    container: (string | Feedback)[],
    where: string,
    shotId?: string,
  ) => {
    (container || []).forEach((item, index) => {
      const fb: Feedback =
        typeof item === "string" ? { text: item, done: false, offset: null } : item;
      const version = fb.version ?? 1;
      if (version > currentVersionNo.value) return;
      rows.push({
        key: where + "#" + index + "#" + (fb.id || fb.text),
        where,
        shotId,
        author:
          (fb.authorId === user.value?.id
            ? user.value?.displayName
            : roster.value.find((m) => m.id === fb.authorId)?.displayName) ||
          (fb.authorId ? "成员" : "未记录"),
        text: fb.text,
        version,
        done: !!fb.done,
        resolvedInVersion: fb.resolvedInVersion,
        container,
        index,
      });
    });
  };
  collect(doc.comments, "文档评论");
  doc.shots.forEach((s, i) =>
    collect(s.comments, "镜头 " + (i + 1) + " · " + (s.title || "未命名"), s.id),
  );
  return rows;
});
const unresolvedCount = computed(
  () => unresolvedComments ?? commentRows.value.filter((c) => !c.done).length,
);

function toggleComment(row: CommentRow) {
  if (disabled) return;
  const item = row.container[row.index];
  const fb: Feedback =
    typeof item === "string"
      ? { text: item, done: false, offset: null, version: row.version }
      : item;
  fb.done = !fb.done;
  fb.resolvedInVersion = fb.done ? doc.version : undefined;
  row.container[row.index] = fb;
  store.touch(doc, fb.done ? "解决评论" : "重新打开评论");
}

const demoDisabled = "演示模式无后端，此操作已禁用";
function menuItems(n: VersionNode) {
  const manage = canManage(role.value);
  const items: {
    label: string;
    disabled?: boolean;
    reason?: string;
    danger?: boolean;
    action: () => void;
  }[] = [];
  if (n.kind === "milestone")
    items.push({
      label: "命名 / 改描述",
      disabled: demoMode || !manage,
      reason: demoMode ? demoDisabled : manage ? "" : manageReason,
      action: () => openDialog("rename", n),
    });
  else
    items.push({
      label: "命名升级为里程碑",
      disabled: demoMode || !manage,
      reason: demoMode ? demoDisabled : manage ? "" : manageReason,
      action: () => openDialog("promote", n),
    });
  items.push({
    label: "恢复此版本",
    disabled: !manage || !!disabled,
    reason: manage ? (disabled ? "当前只读，不能恢复" : "") : manageReason,
    action: () => openDialog("restore", n),
  });
  items.push({
    label: "复制为新文档",
    disabled: demoMode,
    reason: demoMode ? demoDisabled : "",
    action: () => openDialog("copy", n),
  });
  items.push({
    label: "分享此版本",
    disabled: demoMode || n.kind !== "milestone",
    reason: demoMode
      ? demoDisabled
      : n.kind !== "milestone"
        ? "检查点无版本号，先命名升级再分享"
        : "",
    action: () => openDialog("share", n),
  });
  if (n.kind === "milestone") {
    const prev = prevMilestone(n);
    items.push({
      label: "与上一版比",
      disabled: !prev || !prev.data || !n.data,
      reason: !prev
        ? "首版，没有上一版"
        : !prev.data || !n.data
          ? "上一版数据缺失，无法计算"
          : "",
      action: () =>
        prev && openCompare(prev, n, "与上一版比：" + nodeLabel(prev) + " → " + nodeLabel(n)),
    });
    const approved = approvedTarget(n);
    items.push({
      label: approved ? "与已批准版比（v" + (approved.versionNo ?? approved.ref) + "）" : "与已批准版比",
      disabled: !approved || !approved.data || !n.data,
      reason: !approved
        ? isApproved(n)
          ? "本版即已批准版"
          : "尚无已批准版"
        : !approved.data || !n.data
          ? "已批准版数据缺失，无法计算"
          : "",
      action: () =>
        approved &&
        openCompare(
          approved,
          n,
          "与已批准版比：" + nodeLabel(approved) + " → " + nodeLabel(n),
        ),
    });
  }
  if (n.kind === "milestone")
    items.push({
      label: "删除版本信息",
      danger: true,
      disabled: demoMode || !manage || n.locked,
      reason: demoMode
        ? demoDisabled
        : n.locked
          ? "已锁定版本不能删除版本信息"
          : manage
            ? ""
            : manageReason,
      action: () => openDialog("deleteInfo", n),
    });
  return items;
}
</script>
<template>
    <aside
      class="tv-drawer"
      aria-label="团队版本历史"
      @click="
        if (!($event.target as HTMLElement).closest('.tv-menuwrap')) menuKey = '';
      "
    >
      <header class="tv-head">
        <div>
          <h2>版本历史</h2>
          <p>里程碑由编辑手动保存，提交审阅不自动建版；自动检查点在底部，平时不占地方。</p>
        </div>
        <button class="tv-plain" aria-label="关闭版本历史" @click="emit('close')">
          <X :size="18" />关闭
        </button>
      </header>
      <div class="tv-actions">
        <button
          class="tv-primary"
          :disabled="!!busy || disabled"
          :title="disabled ? '当前只读，不能保存版本' : ''"
          @click="openDialog('save')"
        >
          保存到版本历史
        </button>
        <button :disabled="loading" @click="load">刷新</button>
      </div>
      <p v-if="demoMode" class="tv-demo" role="note">
        演示模式：以下里程碑由本机快照合成，自动检查点、批准、分享、复制等后端操作已禁用并注明原因；保存与恢复走本机版本路径。
      </p>
      <div v-if="error" class="tv-error" role="alert">{{ error }}</div>

      <div v-if="compare" class="tv-compare" aria-label="版本对比">
        <h3>{{ compare.label }}</h3>
        <TeamDiffList
          v-if="compare.older.data && compare.newer.data"
          :older="compare.older.data"
          :newer="compare.newer.data"
          @locate="emit('locate', $event)"
        />
        <p v-else class="tv-muted">有版本未返回文档数据，无法计算差异。</p>
        <button class="tv-plain" @click="compare = undefined">关闭对比</button>
      </div>

      <p v-if="loading" class="tv-muted">读取版本历史…</p>
      <div class="tv-timeline">
        <article
          class="tv-node current"
          :class="{ sel: selectedKey === 'current' }"
          @click="viewCurrent"
        >
          <div class="tv-title">
            当前版本 · v{{ doc.version }}
            <span class="tv-pill doing">{{ doc.status }}</span>
          </div>
          <p class="tv-desc">正在编辑的工作稿，点击回到当前版本。</p>
        </article>

        <template v-for="entry in milestones.map((node) => ({ node }))" :key="nodeKey(entry.node)">
          <article
            class="tv-node milestone"
            :class="{ sel: selectedKey === nodeKey(entry.node) }"
            @click="viewNode(entry.node)"
          >
            <div class="tv-title">
              v{{ entry.node.versionNo ?? entry.node.ref }}
              {{ entry.node.title || "未命名版本" }}
              <span class="tv-pill" :class="pillClass(entry.node)">
                {{ statusLabel(entry.node.status) }}
              </span>
              <span v-if="entry.node.locked" class="tv-pill lock">
                <Lock :size="13" />已锁定
              </span>
              <span class="tv-menuwrap">
                <button
                  class="tv-plain"
                  aria-label="版本菜单"
                  aria-haspopup="menu"
                  :aria-expanded="menuKey === nodeKey(entry.node)"
                  @click.stop="
                    menuKey = menuKey === nodeKey(entry.node) ? '' : nodeKey(entry.node)
                  "
                >
                  <Ellipsis :size="18" />
                </button>
                <span v-if="menuKey === nodeKey(entry.node)" class="tv-menu" role="menu">
                  <button
                    v-for="item in menuItems(entry.node)"
                    :key="item.label"
                    role="menuitem"
                    :disabled="item.disabled"
                    :title="item.reason || ''"
                    :class="{ danger: item.danger }"
                    @click.stop="item.action()"
                  >
                    {{ item.label }}
                    <small v-if="item.disabled && item.reason">{{ item.reason }}</small>
                  </button>
                </span>
              </span>
            </div>
            <p v-if="entry.node.description" class="tv-desc">
              {{ entry.node.description }}
            </p>
            <p class="tv-meta">
              <span class="tv-av">{{ initial(entry.node.authorName) }}</span>
              {{ entry.node.authorName || "未记录" }} · {{ timeText(entry.node) }}
            </p>
            <p
              v-if="statusLabel(entry.node.status) === '已批准'"
              class="tv-trace ok"
            >
              <template v-if="entry.node.approvedByName">
                {{ entry.node.approvedByName }} 已批准
                <template v-if="entry.node.approvedAt">
                  · {{ stampText(entry.node.approvedAt) }}</template
                >
              </template>
              <template v-else>已批准 · 批准人未记录（旧版本）</template>
            </p>
            <p
              v-if="statusLabel(entry.node.status) === '已退回'"
              class="tv-trace back"
            >
              <template v-if="entry.node.returnedByName">
                {{ entry.node.returnedByName }} 已退回
                <template v-if="entry.node.returnedAt">
                  · {{ stampText(entry.node.returnedAt) }}</template
                >
              </template>
              <template v-else>已退回 · 退回人未记录（旧版本）</template>
              <template v-if="entry.node.returnOpinion">
                「{{ entry.node.returnOpinion }}」</template
              >
            </p>
            <div class="tv-chips">
              <span
                v-if="!prevMilestone(entry.node)"
                class="tv-chip none"
                title="第一个里程碑，没有上一版可对比"
              >
                首版，无对比
              </span>
              <span
                v-else-if="!entry.node.data || !prevMilestone(entry.node)?.data"
                class="tv-chip none"
              >
                上一版数据缺失，无对比
              </span>
              <template
                v-if="entry.node.data && prevMilestone(entry.node)?.data"
              >
              <button
                v-for="chip in diffChips(
                  prevMilestone(entry.node)!.data!,
                  entry.node.data,
                )"
                :key="chip.text"
                class="tv-chip"
                :class="[chip.cls, { on: expandedDiff === nodeKey(entry.node) && diffTypeByNode[nodeKey(entry.node)] === chip.type }]"
                :aria-expanded="expandedDiff === nodeKey(entry.node)"
                :aria-pressed="diffTypeByNode[nodeKey(entry.node)] === chip.type"
                :title="chip.type === 'none' ? '' : '展开清单只看这类修改，再点取消筛选'"
                @click.stop="chipClick(entry.node, chip.type)"
              >
                {{ chip.text }}
              </button>
              </template>
            </div>
            <div
              v-if="
                expandedDiff === nodeKey(entry.node) &&
                entry.node.data &&
                prevMilestone(entry.node)?.data
              "
              class="tv-diffbox"
              @click.stop
            >
              <TeamDiffList
                title="与上一里程碑的差异（点行定位镜头）"
                :older="prevMilestone(entry.node)!.data!"
                :newer="entry.node.data"
                :type="diffTypeByNode[nodeKey(entry.node)] ?? ''"
                @update:type="diffTypeByNode = { ...diffTypeByNode, [nodeKey(entry.node)]: $event }"
                @locate="emit('locate', $event)"
              />
            </div>
            <div class="tv-nodeactions" @click.stop>
              <button @click="viewNode(entry.node)">查看此版</button>
              <button
                v-if="!inReview(entry.node) && !isApproved(entry.node)"
                :disabled="demoMode || !!busy || disabled"
                :title="demoMode ? demoDisabled : ''"
                @click="submitReview(entry.node)"
              >
                提交审阅
              </button>
              <template v-if="inReview(entry.node)">
                <button
                  class="tv-primary"
                  :disabled="!canApprove(role) || !!busy"
                  :title="demoMode ? '演示模式可看检查单，确认批准已禁用' : canApprove(role) ? '' : approveReason"
                  @click="openDialog('approve', entry.node)"
                >
                  批准
                </button>
                <button
                  :disabled="demoMode || !canApprove(role) || !!busy"
                  :title="demoMode ? demoDisabled : canApprove(role) ? '' : approveReason"
                  @click="openDialog('return', entry.node)"
                >
                  退回
                </button>
                <small v-if="!demoMode && !canApprove(role)" class="tv-muted">
                  {{ approveReason }}，退回同样由所有者决定。
                </small>
              </template>
            </div>
          </article>
        </template>
        <p v-if="!loading && !milestones.length" class="tv-muted">
          还没有里程碑，保存到版本历史建第一版。
        </p>
      </div>

      <section class="tv-checkpoints" aria-label="自动检查点">
        <button
          class="tv-cprow"
          :aria-expanded="checkpointsOpen"
          @click="checkpointsOpen = !checkpointsOpen"
        >
          <ChevronDown v-if="checkpointsOpen" :size="16" />
          <ChevronRight v-else :size="16" />
          自动保存已开启 · 恢复到某个时间点
          <span class="tv-muted">（{{ checkpoints.length }} 个检查点）</span>
        </button>
        <template v-if="checkpointsOpen">
          <p v-if="!checkpoints.length" class="tv-muted">
            暂无检查点，有改动时每 15 分钟自动保存一个。
          </p>
          <div v-for="group in checkpointGroups" :key="group.day" class="tv-group">
            <button
              class="tv-grouphead"
              :aria-expanded="openGroups.has(group.day)"
              @click="toggleGroup(group.day)"
            >
              <ChevronDown v-if="openGroups.has(group.day)" :size="16" />
              <ChevronRight v-else :size="16" />
              {{ group.label }}
            </button>
            <template v-if="openGroups.has(group.day)">
              <article
                v-for="n in group.kids"
                :key="nodeKey(n)"
                class="tv-node checkpoint"
                :class="{ sel: selectedKey === nodeKey(n) }"
                @click="viewNode(n)"
              >
                <div class="tv-title">
                  检查点
                  <span class="tv-menuwrap">
                    <button
                      class="tv-plain"
                      aria-label="检查点菜单"
                      aria-haspopup="menu"
                      :aria-expanded="menuKey === nodeKey(n)"
                      @click.stop="menuKey = menuKey === nodeKey(n) ? '' : nodeKey(n)"
                    >
                      <Ellipsis :size="18" />
                    </button>
                    <span v-if="menuKey === nodeKey(n)" class="tv-menu" role="menu">
                      <button
                        v-for="item in menuItems(n)"
                        :key="item.label"
                        role="menuitem"
                        :disabled="item.disabled"
                        :title="item.reason || ''"
                        :class="{ danger: item.danger }"
                        @click.stop="item.action()"
                      >
                        {{ item.label }}
                        <small v-if="item.disabled && item.reason">{{ item.reason }}</small>
                      </button>
                    </span>
                  </span>
                </div>
                <p class="tv-desc">{{ checkpointSummary(n) }}</p>
                <p class="tv-meta">
                  <span class="tv-av">{{ initial(n.authorName) }}</span>
                  {{ n.authorName || "未记录" }} · {{ timeText(n) }}
                </p>
              </article>
            </template>
          </div>
        </template>
      </section>

      <section class="tv-comments" aria-label="评论跨版">
        <h3>评论跨版 · v{{ currentVersionNo }} 及以前（{{ commentRows.length }}）</h3>
        <p v-if="!commentRows.length" class="tv-muted">这一版及以前没有评论。</p>
        <article
          v-for="row in commentRows"
          :key="row.key"
          class="tv-comment"
          :class="{ done: row.done }"
        >
          <p>
            <b>{{ row.author }}</b> · {{ row.where }}
            <span v-if="row.version < doc.version" class="tv-from">
              来自 v{{ row.version }}
            </span>
          </p>
          <p>{{ row.text }}</p>
          <p class="tv-meta">
            <template v-if="row.done">
              已解决<template v-if="row.resolvedInVersion">
                · 在 v{{ row.resolvedInVersion }} 解决</template
              >
            </template>
            <template v-else>未解决</template>
            <button
              class="tv-plain"
              :disabled="disabled"
              @click="toggleComment(row)"
            >
              {{ row.done ? "重新打开" : "解决" }}
            </button>
            <button
              v-if="row.shotId"
              class="tv-plain"
              @click="emit('locate', row.shotId)"
            >
              定位镜头
            </button>
          </p>
        </article>
      </section>
    </aside>
  <Teleport to="body">
    <div v-if="dialog" class="tv-overlay" @click.self="dialog = undefined">
      <section class="tv-dialog" role="dialog" aria-modal="true">
        <template v-if="dialog.kind === 'save' || dialog.kind === 'rename' || dialog.kind === 'promote'">
          <h3>
            {{
              dialog.kind === "save"
                ? "保存到版本历史"
                : dialog.kind === "rename"
                  ? "命名 / 改描述"
                  : "命名升级为里程碑"
            }}
          </h3>
          <p class="tv-muted">
            {{
              dialog.kind === "save"
                ? "把当前工作稿定格为里程碑，之后继续编辑新草稿。"
                : "只改版本信息，不改内容。"
            }}
          </p>
          <label>标题<input v-model="formTitle" maxlength="80" placeholder="例如：客户审阅版" /></label>
          <label>描述<textarea v-model="formDesc" maxlength="1000" rows="3" placeholder="这一版改了什么、为什么" /></label>
        </template>
        <template v-else-if="dialog.kind === 'approve' && dialog.node">
          <h3>批准前检查单 · {{ nodeLabel(dialog.node) }}</h3>
          <div class="tv-checklist">
            <div class="tv-checkitem">
              <b>与上一批准版的差异</b>
              <template v-if="approvePrev?.data && dialog.node.data">
                <TeamDiffList
                  :older="approvePrev.data"
                  :newer="dialog.node.data"
                  @locate="dialog = undefined; emit('locate', $event)"
                />
                <small>上一批准版：{{ nodeLabel(approvePrev) }}（点差异行定位镜头并关闭检查单）</small>
              </template>
              <small v-else>没有上一批准版，或节点未返回数据，无法计算差异摘要。</small>
            </div>
            <div class="tv-checkitem" :class="{ warn: unresolvedCount > 0 }">
              <b>未解决评论</b>
              <span class="tv-num">{{ unresolvedCount }}</span>
              <small>{{ unresolvedCount ? "批准前建议先处理或确认可带入下一版。" : "没有未解决评论。" }}</small>
            </div>
            <div class="tv-checkitem" :class="{ warn: (tasksCount ?? 0) > 0 }">
              <b>未完成任务</b>
              <span class="tv-num">{{ tasksCount ?? "未知" }}</span>
              <small v-if="tasksNote">{{ tasksNote }}</small>
              <small v-else>{{ tasksCount ? "仍有任务未完成，批准只锁定这一版内容。" : "任务已全部完成。" }}</small>
            </div>
          </div>
          <p class="tv-muted">批准后这一版锁定，{{ approveReason }}。<template v-if="demoMode">{{ demoDisabled }}，检查单仅供查看。</template></p>
        </template>
        <template v-else-if="dialog.kind === 'return' && dialog.node">
          <h3>退回 {{ nodeLabel(dialog.node) }}</h3>
          <label>退回意见（必填）<textarea v-model="formOpinion" maxlength="1000" rows="4" placeholder="说清要改什么，编辑照着改" /></label>
        </template>
        <template v-else-if="dialog.kind === 'share' && dialog.node">
          <h3>分享此版本 · {{ nodeLabel(dialog.node) }}</h3>
          <p class="tv-muted">免登录客户链接固定在这一版，允许评论，不允许审批与下载。</p>
          <label>链接名称<input v-model="formTitle" maxlength="80" /></label>
          <label>
            过期天数
            <select v-model.number="shareDays">
              <option :value="1">1 天</option>
              <option :value="7">7 天</option>
              <option :value="30">30 天</option>
              <option :value="90">90 天</option>
            </select>
          </label>
          <label>口令（可选）<input v-model="sharePassword" type="password" autocomplete="new-password" placeholder="留空则持有链接即可查看" /></label>
          <div v-if="shareUrl" class="tv-linkbox">
            <input readonly :value="shareUrl" aria-label="分享链接" @focus="($event.target as HTMLInputElement).select()" />
            <button class="tv-primary" @click="copyShareUrl">复制链接</button>
          </div>
        </template>
        <template v-else-if="dialog.kind === 'restore' && dialog.node">
          <h3>恢复 {{ nodeLabel(dialog.node) }}？</h3>
          <p class="tv-muted">
            当前工作稿会先自动保存，恢复内容成为新的草稿继续编辑；评论不随版本回滚。{{ manageReason }}。
          </p>
        </template>
        <template v-else-if="dialog.kind === 'deleteInfo' && dialog.node">
          <h3>删除版本信息 · {{ nodeLabel(dialog.node) }}？</h3>
          <p class="tv-muted">只删除这一版的标题、描述等版本信息，不删除文档内容。此操作不可撤销。</p>
        </template>
        <template v-else-if="dialog.kind === 'copy' && dialog.node">
          <h3>复制为新文档 · {{ nodeLabel(dialog.node) }}</h3>
          <p class="tv-muted">在同一项目里生成一份独立文档，之后两边互不影响。</p>
        </template>
        <div v-if="error" class="tv-error" role="alert">{{ error }}</div>
        <div class="tv-dialogactions">
          <button :disabled="!!busy" @click="dialog = undefined">取消</button>
          <button
            class="tv-primary"
            :disabled="!!busy || (dialog.kind === 'return' && !formOpinion.trim()) || (dialog.kind === 'approve' && demoMode)"
            @click="submitDialog"
          >
            {{
              busy
                ? "处理中…"
                : {
                    save: "保存",
                    rename: "保存",
                    promote: "升级为里程碑",
                    approve: "确认批准",
                    return: "确认退回",
                    share: shareUrl ? "再创建一个" : "创建链接",
                    restore: "确认恢复",
                    deleteInfo: "确认删除",
                    copy: "确认复制",
                  }[dialog.kind]
            }}
          </button>
        </div>
      </section>
    </div>
    <div v-if="toast" class="tv-toast" role="status">{{ toast }}</div>
  </Teleport>
</template>
<style scoped>
/* 方案2：面板 in-flow 占右侧固定宽，网格区域让位，不再浮层遮挡镜头。 */
.tv-drawer {
  flex: 0 1 380px;
  width: min(380px, 100vw);
  max-width: 100vw;
  min-width: 0;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  box-sizing: border-box;
  padding: 16px;
  color: #242423;
  font-size: 13px;
  line-height: 1.6;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(24px) saturate(1.4);
  -webkit-backdrop-filter: blur(24px) saturate(1.4);
  border-left: 1px solid rgba(36, 36, 35, 0.12);
  animation: tv-in 260ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tv-drawer > * { min-width: 0; max-width: 100%; }
@keyframes tv-in {
  from { width: 0; opacity: 0; }
  to { width: min(380px, 100vw); opacity: 1; }
}
@media (max-width: 640px) {
  /* 窄屏全宽覆盖，关闭按钮在面板头部保持明显。 */
  .tv-drawer {
    position: fixed;
    inset: 0;
    z-index: 200;
    width: 100%;
    animation: tv-in-mobile 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .tv-drawer > * { min-width: 0; }
  @keyframes tv-in-mobile {
    from { transform: translateX(24px); opacity: 0; }
    to { transform: none; opacity: 1; }
  }
}
.tv-drawer *,
.tv-dialog *,
.tv-toast { box-sizing: border-box; }
.tv-head { display: flex; gap: 10px; align-items: flex-start; }
.tv-head > div { min-width: 0; }
.tv-head p { overflow-wrap: anywhere; }
.tv-head h2 { margin: 0; font-size: 15px; font-weight: 700; }
.tv-head p { margin: 4px 0 0; font-size: 13px; color: #5f625c; }
.tv-drawer button,
.tv-dialog button {
  max-width: 100%;
  white-space: normal;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: #242423;
  background: #fff;
  border: 1px solid rgba(36, 36, 35, 0.14);
  border-radius: 9px;
  padding: 7px 13px;
  cursor: pointer;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tv-drawer button:hover:not(:disabled),
.tv-dialog button:hover:not(:disabled) { background: #edf2ff; }
.tv-drawer button:disabled,
.tv-dialog button:disabled { opacity: 0.45; cursor: not-allowed; }
.tv-drawer .tv-primary,
.tv-dialog .tv-primary {
  background: #315bdb;
  border-color: #315bdb;
  color: #fff;
}
.tv-drawer .tv-primary:hover:not(:disabled),
.tv-dialog .tv-primary:hover:not(:disabled) { background: #2749b4; }
.tv-drawer .tv-plain {
  border-color: transparent;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  flex: none;
}
.tv-actions { display: flex; gap: 8px; margin: 14px 0 10px; flex-wrap: wrap; }
.tv-demo {
  margin: 0 0 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fdf3e0;
  border: 1px solid rgba(146, 87, 21, 0.35);
  color: #925715;
  font-size: 13px;
}
.tv-error {
  margin: 0 0 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fdecea;
  border: 1px solid rgba(179, 56, 46, 0.35);
  color: #b3382e;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.tv-dialog select {
  font: inherit;
  font-size: 13px;
  border: 1px solid rgba(36, 36, 35, 0.14);
  border-radius: 999px;
  padding: 5px 10px;
  background: #fff;
  max-width: 100%;
}
.tv-muted { color: #5f625c; font-size: 13px; }
.tv-compare {
  min-width: 0;
  max-width: 100%;
  background: #edf2ff;
  border: 1px solid rgba(49, 91, 219, 0.35);
  border-radius: 12px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.tv-compare h3 { margin: 0 0 8px; font-size: 15px; color: #315bdb; }
.tv-timeline { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; min-width: 0; max-width: 100%; }
.tv-node {
  position: relative;
  padding: 12px 38px 12px 30px;
  border-radius: 12px;
  border: 1px solid transparent;
  cursor: pointer;
  min-width: 0;
  max-width: 100%;
}
.tv-timeline > *, .tv-node > * { min-width: 0; max-width: 100%; }
.tv-node:hover { background: rgba(255, 255, 255, 0.75); }
.tv-node.sel {
  background: #fff;
  border-color: rgba(49, 91, 219, 0.45);
  box-shadow: 0 2px 10px rgba(49, 91, 219, 0.12);
}
.tv-node::before {
  content: "";
  position: absolute;
  left: 13px;
  top: 0;
  bottom: 0;
  width: 2px;
  background: rgba(36, 36, 35, 0.14);
}
.tv-node::after {
  content: "";
  position: absolute;
  left: 8px;
  top: 18px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid #b9bcb6;
}
.tv-node.milestone::after { background: #315bdb; border-color: #315bdb; }
.tv-node.current::after { background: #1d7a4c; border-color: #1d7a4c; }
.tv-title {
  font-size: 15px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}
.tv-desc { margin: 2px 0 0; font-size: 13px; color: #3d3f3c; overflow-wrap: anywhere; }
.tv-meta {
  margin: 6px 0 0;
  font-size: 13px;
  color: #5f625c;
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.tv-av {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 700;
  color: #fff;
  background: #315bdb;
  flex: none;
}
.tv-pill {
  font-size: 13px;
  font-weight: 700;
  border-radius: 999px;
  padding: 2px 9px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.tv-pill.doing { background: #edf2ff; color: #315bdb; }
.tv-pill.review { background: #fdf3e0; color: #925715; }
.tv-pill.ok { background: #e7f4ec; color: #1d7a4c; }
.tv-pill.back { background: #fdecea; color: #b3382e; }
.tv-pill.lock { background: #eceee9; color: #5f625c; }
.tv-grouphead {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  text-align: left;
  background: transparent !important;
  border-color: transparent !important;
  color: #5f625c;
  padding: 8px 12px 8px 24px;
}
.tv-menuwrap { position: relative; margin-left: auto; }
.tv-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 30;
  width: min(230px, calc(94vw - 48px));
  background: #fff;
  border: 1px solid rgba(36, 36, 35, 0.12);
  border-radius: 12px;
  box-shadow: 0 10px 34px rgba(0, 0, 0, 0.16);
  padding: 6px;
  display: grid;
}
.tv-menu button {
  display: block;
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  padding: 9px 11px;
  border-radius: 8px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.tv-menu button small { display: block; font-size: 13px; color: #5f625c; margin-top: 2px; }
.tv-menu button.danger { color: #b3382e; }
.tv-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
.tv-trace { margin: 6px 0 0; font-size: 13px; line-height: 1.5; }
.tv-trace.ok { color: #1a7f4b; }
.tv-trace.back { color: #b3261e; }
.tv-chip.none { opacity: .65; }
.tv-chip.on { background: #315bdb; border-color: #315bdb; color: #fff; box-shadow: inset 0 0 0 1px #fff; }
.tv-chip.move { background: #e8f0ee; color: #1d6a5c; }
.tv-chip {
  font-size: 13px;
  font-weight: 600;
  border-radius: 999px;
  padding: 2px 9px;
  background: #f0f1ec;
  color: #3d3f3c;
  border: 1px solid rgba(36, 36, 35, 0.12);
}
button.tv-chip { padding: 2px 9px; }
.tv-chip.add { background: #e7f4ec; color: #1d7a4c; }
.tv-chip.del { background: #fdecea; color: #b3382e; }
.tv-chip.pic { background: #f3eafd; color: #6b3fa0; }
.tv-chip.dur { background: #fdf3e0; color: #925715; }
.tv-diffbox {
  min-width: 0;
  max-width: 100%;
  margin-top: 10px;
  background: #fff;
  border: 1px solid rgba(49, 91, 219, 0.3);
  border-radius: 12px;
  padding: 10px 12px;
  cursor: default;
}
.tv-diffbox h4 { margin: 0 0 8px; font-size: 13px; color: #315bdb; }
.tv-diffrow {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  width: 100%;
  text-align: left;
  border: none !important;
  background: transparent !important;
  padding: 7px 8px;
  border-radius: 8px;
  font-weight: 500;
  overflow-wrap: anywhere;
  min-width: 0;
  max-width: 100%;
}
.tv-diffrow:hover { background: #edf2ff !important; }
.tv-diffrow > span { min-width: 0; overflow-wrap: anywhere; }
.tv-diffrow small { display: block; font-size: 13px; color: #5f625c; margin-top: 2px; overflow-wrap: anywhere; }
.tv-diffrow s { color: #5f625c; }
.tv-tag {
  flex: none;
  font-size: 13px;
  font-weight: 700;
  border-radius: 6px;
  padding: 2px 7px;
  margin-top: 1px;
  background: #edf2ff;
  color: #315bdb;
}
.tv-tag.add { background: #e7f4ec; color: #1d7a4c; }
.tv-tag.del { background: #fdecea; color: #b3382e; }
.tv-tag.dur { background: #fdf3e0; color: #925715; }
.tv-tag.pic { background: #f3eafd; color: #6b3fa0; }
.tv-tag.move { background: #e8f0ee; color: #1d6a5c; }
.tv-nodeactions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 10px;
}
.tv-checkpoints { margin-top: 16px; border-top: 1px solid #e3e6df; padding-top: 12px; }
.tv-cprow { display: flex; align-items: center; gap: 6px; width: 100%; text-align: left; font-size: 15px; padding: 8px 4px; }
.tv-comments { margin-top: 18px; border-top: 1px solid rgba(36, 36, 35, 0.12); padding-top: 12px; }
.tv-comments h3 { margin: 0 0 10px; font-size: 15px; }
.tv-comment {
  min-width: 0;
  max-width: 100%;
  background: #edf2ff;
  border-radius: 12px;
  padding: 10px 12px;
  margin-bottom: 8px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.tv-comment.done { background: #eef0ec; color: #5f625c; }
.tv-comment p { margin: 0 0 4px; }
.tv-from {
  font-size: 13px;
  font-weight: 700;
  background: #fdf3e0;
  color: #925715;
  border-radius: 6px;
  padding: 1px 6px;
  margin-left: 5px;
}
.tv-overlay {
  position: fixed;
  inset: 0;
  z-index: 210;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(22, 22, 23, 0.35);
  backdrop-filter: blur(3px);
}
.tv-dialog {
  width: min(460px, 94vw);
  max-height: 90dvh;
  overflow-y: auto;
  overflow-x: hidden;
  background: #fff;
  color: #242423;
  border: 1px solid rgba(36, 36, 35, 0.12);
  border-radius: 16px;
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.22);
  padding: 22px;
  font-size: 13px;
  line-height: 1.6;
  animation: tv-in 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tv-dialog h3 { margin: 0 0 6px; font-size: 15px; }
.tv-dialog label { display: block; font-size: 13px; font-weight: 600; margin: 12px 0 5px; }
.tv-dialog input,
.tv-dialog textarea {
  display: block;
  width: 100%;
  margin-top: 5px;
  border: 1px solid rgba(36, 36, 35, 0.14);
  border-radius: 9px;
  padding: 9px 11px;
  background: #fff;
  font: inherit;
  font-size: 13px;
  color: #242423;
}
.tv-dialog textarea { min-height: 74px; resize: vertical; }
.tv-dialog select { display: block; margin-top: 5px; border-radius: 9px; }
.tv-dialogactions {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
  flex-wrap: wrap;
  margin-top: 18px;
}
.tv-checklist { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; margin-top: 10px; }
.tv-checkitem {
  background: #f7f8f5;
  border: 1px solid rgba(36, 36, 35, 0.12);
  border-radius: 12px;
  padding: 11px 13px;
  font-size: 13px;
  display: grid;
  gap: 4px;
}
.tv-checkitem.warn { background: #fdf3e0; border-color: rgba(146, 87, 21, 0.4); }
.tv-checkitem small { color: #5f625c; font-size: 13px; }
.tv-num { font-size: 15px; font-weight: 700; }
.tv-linkbox { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin-top: 14px; }
.tv-linkbox input { color: #315bdb; font-weight: 600; }
.tv-toast {
  position: fixed;
  bottom: 26px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 220;
  background: #161617;
  color: #fff;
  border-radius: 999px;
  padding: 11px 20px;
  font-size: 13px;
  font-weight: 600;
  max-width: 92vw;
  text-align: center;
  overflow-wrap: anywhere;
}
@media (prefers-reduced-motion: reduce) {
  .tv-drawer, .tv-dialog { animation: none !important; }
  .tv-drawer button, .tv-dialog button { transition: none !important; }
}
</style>
