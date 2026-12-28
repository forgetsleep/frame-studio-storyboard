<script setup lang="ts">
import { collaborative } from "./api/creationMode";
import { compare } from "./comparison";
import VersionCompare from "./VersionCompare.vue";
import { api, demo } from "./api/client";
import { diffSentence, nodeTime, type Timeline } from "./teamVersion";
import { conflict, suppressNextSave, versionCommand } from "./api/workspace";
import { src } from "./storage/media";

import { user } from "./api/auth";
import { roster } from "./api/spaces";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { History, X, ChevronDown, RotateCcw, Check, Plus, Clock } from "lucide-vue-next";
import { fields, type Doc } from "./service";
import { assignRestoredDoc } from "./services/scriptSync";
import { useStudio } from "./store";
import { archive, versions, type Snapshot } from "./history";

const { doc, disabled, teamOpen } = defineProps<{
  doc: Doc;
  disabled: boolean;
  // 团队版面板开关由 Board 持有（面板 in-flow 占位，入口 toggle）。
  teamOpen?: boolean;
}>();
const emit = defineEmits<{
  restored: [];
  view: [doc: Doc | null];
  locate: [shotId: string];
  teamToggle: [];
}>();
const store = useStudio();
const dialog = ref<HTMLDialogElement>();
const history = ref<Snapshot[]>([]);
const selected = ref<Snapshot>();
const comparing = ref(false);
const name = ref(""),
  query = ref("");
function author(v: Snapshot) {
  return (
    v.authorName ||
    (v.authorId && v.authorId === user.value?.id
      ? user.value.displayName
      : roster.value.find((m) => m.id === v.authorId)?.displayName) ||
    "未记录"
  );
}
function label(v: Snapshot) {
  return v.name || v.note || "提交快照 v" + v.data.version;
}
const filtered = computed(() =>
  history.value.filter((v) =>
    ["v" + v.data.version, label(v), author(v), v.note]
      .join(" ")
      .toLowerCase()
      .includes(query.value.trim().toLowerCase()),
  ),
);
const view = computed(() => selected.value?.data ?? doc);
const note = ref(""),
  error = ref(""),
  busy = ref(false);
const changes = computed(() => {
  const prev = selected.value?.data;
  if (!prev) return [];
  const rows: string[] = [];
  if (prev.name !== doc.name) rows.push("标题已修改");
  if (demo && JSON.stringify(prev.comments) !== JSON.stringify(doc.comments))
    rows.push("文档评论有修改");
  if (JSON.stringify(prev.timeline) !== JSON.stringify(doc.timeline))
    rows.push("播放设置有修改");
  if (prev.type === "脚本") {
    if (prev.body !== doc.body) rows.push("正文有修改");
    if (prev.visual !== doc.visual || prev.dual !== doc.dual)
      rows.push("视听栏有修改");
  } else {
    if ((prev.sourceScriptId || "") !== (doc.sourceScriptId || ""))
      rows.push("关联脚本有修改");
    else if (JSON.stringify(prev.syncState) !== JSON.stringify(doc.syncState))
      rows.push("脚本联动基准有修改");
    if (JSON.stringify(prev.tracks || []) !== JSON.stringify(doc.tracks || []))
      rows.push("音轨有修改");
    const oldIds = new Set(prev.shots.map((s) => s.id));
    for (const s of doc.shots)
      if (!oldIds.has(s.id)) rows.push("新增 · " + (s.title || "无标题镜头"));
    prev.shots.forEach((s, i) => {
      const j = doc.shots.findIndex((x) => x.id === s.id),
        now = doc.shots[j];
      const label = "镜头 " + (i + 1);
      if (!now) return rows.push(label + " · 已移除");
      const diff: string[] = prev.order
        .filter((k) => s[k] !== now[k])
        .map((k) => fields[k]);
      if (JSON.stringify(s.narration) !== JSON.stringify(now.narration)) diff.push("旁白录音");
      if (JSON.stringify(s.attachments) !== JSON.stringify(now.attachments))
        diff.push("关联素材");
      if (i !== j) diff.push("移至第 " + (j + 1) + " 镜");
      if (s.images[s.rev] !== now.images[now.rev]) diff.push("画面");
      if (demo && JSON.stringify(s.comments) !== JSON.stringify(now.comments))
        diff.push("评论");
      if (
        s.prompt !== now.prompt ||
        s.reference !== now.reference ||
        s.camera !== now.camera ||
        s.style !== now.style ||
        s.angle !== now.angle ||
        s.negative !== now.negative
      )
        diff.push("生成设置");
      if (diff.length) rows.push(label + " · " + diff.join("、"));
    });
  }
  return rows;
});
// 个人版内容指纹：与后端 canonical 一致，忽略版本号/状态/时间/评论/界面状态。
function canonical(value: Doc) {
  const copy = JSON.parse(JSON.stringify(value));
  for (const key of ["version", "versionName", "basedOn", "status", "time",
    "comments", "assignment", "selected", "order", "hidden"]) delete copy[key];
  for (const shot of copy.shots || []) delete shot.comments;
  return JSON.stringify(copy);
}
const confirmation = ref<number>();
const receipt = ref("");
const rollback = computed(() => {
  const latest = history.value.find((v) => v.data.version === doc.version - 1);
  if (!latest?.restoredFrom || latest.backupVersion !== doc.version - 2) return;
  return history.value.find((v) => v.data.version === latest.backupVersion);
});
const impact = computed(() =>
  selected.value
    ? compare(doc, selected.value.data).filter((r) => r.kind !== "未变")
    : [],
);
function prepare(target?: Snapshot) {
  if (disabled || busy.value || !target) return;
  selected.value = target;
  error.value = "";
  confirmation.value = doc.version;
}
function cancel() {
  confirmation.value = undefined;
  error.value = "";
}
function escape(e: Event) {
  if (busy.value || confirmation.value !== undefined) e.preventDefault();
  if (!busy.value) cancel();
}
async function show() {
  cancel();
  receipt.value = "";
  comparing.value = false;
  selected.value = undefined;
  history.value = [];
  query.value = name.value = note.value = error.value = "";
  busy.value = true;
  dialog.value?.showModal();
  try {
    history.value = await versions(doc.id);
  } catch {
    error.value = !demo
      ? "无法读取服务器历史，请检查登录和网络。"
      : "无法读取本机历史，请检查浏览器存储权限。";
  } finally {
    busy.value = false;
  }
}
async function commit() {
  if (busy.value || disabled) return;
  if (selected.value && confirmation.value !== doc.version) {
    error.value = "当前稿已经变化，请返回历史重新核对。";
    return;
  }
  busy.value = true;
  error.value = "";
  const old = selected.value?.data;
  const next = doc.version + 1;
  try {
    if (!demo) {
      const before = doc.version;
      const draft = await versionCommand(
        doc.id,
        note.value.trim(),
        old?.version,
        name.value.trim(),
        !collaborative.value,
      );
      // 版本接口已落库：下面的 Object.assign 只是把服务端回写的版本/状态同步到本地，
      // 不应再触发一次整空间 PUT（会推高 revision，让其他协作者的下一次保存 409）。
      suppressNextSave();
      assignRestoredDoc(doc, draft);
      if (old) {
        emit("restored");
        cancel();
        receipt.value =
          draft.version === before
            ? "内容与当前相同，未产生新版本。"
            : collaborative.value
              ? "已从 v" +
                old.version +
                " 恢复到草稿 v" +
                draft.version +
                "，恢复前的内容保存在 v" +
                (next - 1) +
                "。"
              : "已基于 v" + old.version + " 继续编辑，当前为草稿 v" + draft.version + "。";
        selected.value = undefined;
        name.value = note.value = query.value = "";
        history.value = [];
        try {
          history.value = await versions(doc.id);
        } catch {
          error.value = "恢复已完成，重新打开版本历史可查看备份。";
        }
      } else dialog.value?.close();
      return;
    }
    if (!collaborative.value) {
      // 个人版去重：与后端 personal 分支一致，相同内容不重复建版。
      if (!history.value.length) history.value = await versions(doc.id).catch(() => []);
      const known = history.value.some(
        (v) => canonical(v.data) === canonical(doc),
      );
      if (old && canonical(old) === canonical(doc)) {
        dialog.value?.close();
        return;
      }
      if (!old && known) {
        if (name.value.trim()) doc.versionName = name.value.trim();
        store.touch(doc, "创建新版本");
        dialog.value?.close();
        return;
      }
      const revision: Doc = old
        ? {
            ...JSON.parse(JSON.stringify(old)),
            parent: doc.parent,
            version: next,
            status: "草稿",
            versionName: "基于 v" + old.version,
            basedOn: old.version,
          }
        : { ...doc, version: next, versionName: name.value.trim(), basedOn: undefined };
      if (old && known) {
        store.persistRevision(revision);
      } else {
        await archive(
          doc,
          old ? "恢复前自动保存" : note.value.trim(),
          () => store.persistRevision(revision),
          Date.now(),
          old ? "恢复前自动保存" : doc.versionName || "版本 " + doc.version,
        );
      }
      assignRestoredDoc(doc, revision);
      if (old) emit("restored");
      store.touch(
        doc,
        old ? "从 v" + old.version + " 恢复为 v" + next : "保存 v" + (next - 1),
      );
      dialog.value?.close();
      return;
    }
    const revision: Doc = old
      ? {
          ...JSON.parse(JSON.stringify(old)),
          parent: doc.parent,
          version: next,
          status: "草稿",
        }
      : { ...doc, version: next };
    await archive(
      doc,
      old ? "恢复前自动保存" : note.value.trim(),
      () => store.persistRevision(revision),
      Date.now(),
      old ? "恢复前自动保存" : name.value.trim() || "版本 " + doc.version,
    );
    assignRestoredDoc(doc, revision);
    if (old) emit("restored");
    store.touch(
      doc,
      old ? "从 v" + old.version + " 恢复为 v" + next : "保存 v" + (next - 1),
    );
    dialog.value?.close();
  } catch (e) {
    error.value = !demo
      ? (e as Error).message
      : e instanceof DOMException && e.name === "ConstraintError"
        ? "该版本已由其他页面保存，请先备份未保存内容并刷新。"
        : "无法写入本机历史，请检查可用空间。当前文档保持原样。";
  } finally {
    busy.value = false;
  }
}

// ---- Boords 式版本入口与智能提醒（Julian 2026-12-27 验收） ----
const menuOpen = ref(false);
const menuBusy = ref(false);
const createOpen = ref(false);
const copyComments = ref(true);
const copyStatuses = ref(true);
async function toggleMenu() {
  // 团队版：入口 toggle 右侧版本面板（再点关闭），替代菜单/大弹窗；个人路径不变。
  if (collaborative.value) {
    emit("teamToggle");
    return;
  }
  menuOpen.value = !menuOpen.value;
  if (!menuOpen.value || history.value.length) return;
  menuBusy.value = true;
  try {
    history.value = await versions(doc.id);
  } catch {
    /* 菜单里只显示当前版本，完整历史在弹窗里报错 */
  } finally {
    menuBusy.value = false;
  }
}
function closeMenu() {
  menuOpen.value = false;
}
function openCreate(suggested = "") {
  closeMenu();
  reminder.value = "";
  name.value = suggested;
  note.value = "";
  error.value = "";
  selected.value = undefined;
  confirmation.value = undefined;
  copyComments.value = true;
  copyStatuses.value = true;
  createOpen.value = true;
}
async function viewSnapshot(v: Snapshot) {
  closeMenu();
  if (collaborative.value) {
    await show();
    selected.value = v;
    return;
  }
  selected.value = v;
  confirmation.value = undefined;
}
async function restoreSelected() {
  if (!selected.value || busy.value || disabled) return;
  confirmation.value = doc.version;
  await commit();
  if (!error.value) {
    selected.value = undefined;
    confirmation.value = undefined;
    history.value = [];
  }
}
async function createVersion() {
  if (busy.value || disabled) return;
  selected.value = undefined;
  confirmation.value = undefined;
  await commit();
  if (error.value) return;
  closeMenu();
  reminder.value = "";
  doc.status = "草稿";
  store.touch(doc, "创建新版本");
  name.value = "";
  history.value = [];
  changeCount.value = 0;
}
async function createFromReminder() {
  name.value = reminderText.value.name;
  note.value = reminderSummary.value.join("；");
  await createVersion();
}
const reminderSummary = computed(() => {
  const latest = history.value[0];
  if (!latest) return [];
  const rows = compare(doc, latest.data).filter((r) => r.kind !== "未变");
  const count = (kind: string) => rows.filter((r) => r.kind === kind).length;
  const chips: string[] = [];
  if (count("新增")) chips.push("新增 " + count("新增") + " 个镜头");
  if (count("删除")) chips.push("删除 " + count("删除") + " 个镜头");
  const modified = count("修改") + count("移动并修改") + count("移动");
  if (modified) chips.push(modified + " 个镜头改了内容或顺序");
  return chips;
});
function diffTag(line: string) {
  if (line.startsWith("新增")) return { text: "新增", cls: "tag-add" };
  if (line.includes("已移除")) return { text: "移除", cls: "tag-del" };
  if (line.includes("画面")) return { text: "画面", cls: "tag-pic" };
  return { text: "修改", cls: "tag-mod" };
}
type ReminderKind = "review" | "many";
const reminder = ref<ReminderKind | "">("");
const changeCount = ref(0);
const muted = ref<Record<string, boolean>>(
  JSON.parse(localStorage.getItem("frame-version-reminders-muted") || "{}"),
);
function remind(kind: ReminderKind) {
  // 团队版提交审阅不自动建版，也不触发建版提醒；里程碑由编辑手动保存。
  if (collaborative.value || disabled || muted.value[kind]) return;
  reminder.value = kind;
  if (!history.value.length)
    versions(doc.id)
      .then((rows) => (history.value = rows))
      .catch(() => {});
}
watch(
  () => doc.status,
  (now, before) => {
    if (now === "审阅中" && before && before !== "审阅中") remind("review");
  },
);
watch(
  () => doc.time,
  () => {
    changeCount.value++;
    if (changeCount.value === 30) remind("many");
  },
);
watch(
  () => doc.version,
  () => {
    changeCount.value = 0;
  },
);
function muteReminder() {
  if (!reminder.value) return;
  muted.value[reminder.value] = true;
  localStorage.setItem(
    "frame-version-reminders-muted",
    JSON.stringify(muted.value),
  );
  reminder.value = "";
}
const reminderText = computed(() =>
  reminder.value === "review"
    ? {
        title: "发出去审阅的这一版定格下来？",
        body: "状态改为审阅中后，对方看到的就是这一版。建个版本，对方反馈回来时能准确对照。",
        name: "审阅版",
      }
    : {
        title: "这一版已经改了很多了",
        body: "自上个版本以来改动已达到阈值。定格成新版本，之后大改不怕把好的弄丢。",
        name: "阶段定稿",
      },
);
// 团队版自动检查点：挂载后每 15 分钟且 doc.time 有变化时 POST，卸载清理。
// demo 无后端不发请求；失败静默等下一轮，不打扰编辑、不造假成功。
let checkpointTimer = 0;
let checkpointBusy = false;
let lastCheckpointTime = doc.time;
async function autoCheckpoint() {
  if (demo || !collaborative.value || disabled || checkpointBusy) return;
  if (doc.time === lastCheckpointTime) return;
  checkpointBusy = true;
  const sentTime = doc.time;
  try {
    const base = "/frame/documents/" + encodeURIComponent(doc.id);
    const timeline = await api<Timeline>(base + "/timeline");
    const latest = [...(timeline.nodes || [])].sort(
      (a, b) => nodeTime(b) - nodeTime(a),
    )[0];
    const summary = latest?.data
      ? diffSentence(latest.data, doc)
      : "内容有更新";
    await api(base + "/checkpoints", "POST", { summary });
    lastCheckpointTime = sentTime;
  } catch {
    /* 下一轮再试 */
  } finally {
    checkpointBusy = false;
  }
}
watch(
  collaborative,
  (team) => {
    clearInterval(checkpointTimer);
    checkpointTimer = 0;
    if (team && !demo) {
      lastCheckpointTime = doc.time;
      checkpointTimer = window.setInterval(autoCheckpoint, 15 * 60 * 1000);
    }
  },
  { immediate: true },
);
function onDocClick(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest(".version-wrap")) closeMenu();
}
document.addEventListener("click", onDocClick);
onBeforeUnmount(() => {
  document.removeEventListener("click", onDocClick);
  clearInterval(checkpointTimer);
});
</script>
<template>
  <span class="version-wrap">
    <button
      class="version"
      title="版本"
      aria-label="版本"
      aria-haspopup="menu"
      :aria-expanded="collaborative ? teamOpen : menuOpen"
      @click.stop="toggleMenu"
    >
      <template v-if="collaborative">版本历史 · v{{ doc.version }}</template>
      <template v-else>v{{ doc.version }}</template>
      <ChevronDown />
    </button>
    <div v-if="menuOpen" class="version-menu" role="menu" aria-label="版本列表">
      <h3>版本</h3>
      <button class="version-item" role="menuitem" @click="closeMenu">
        <span class="version-badge">v{{ doc.version }}</span>
        <span class="version-meta">
          <b>{{ doc.versionName || "当前版本" }}</b>
          <small>{{ doc.shots.length }} 个镜头 · {{ doc.status }}<template v-if="doc.basedOn"> · 基于 v{{ doc.basedOn }}</template></small>
        </span>
        <span class="version-check">正在编辑</span>
      </button>
      <small v-if="menuBusy" class="version-loading">读取历史版本…</small>
      <button
        v-for="v in history.slice(0, 6)"
        :key="v.data.version"
        class="version-item"
        role="menuitem"
        @click="viewSnapshot(v)"
      >
        <span class="version-badge">v{{ v.data.version }}</span>
        <span class="version-meta">
          <b>{{ label(v) }}</b>
          <small>
            {{ new Date(v.at).toLocaleString("zh-CN") }} ·
            {{ v.data.shots.length }} 个镜头 · {{ v.data.status }}
          </small>
        </span>
      </button>
      <div v-if="!disabled" class="version-create-inline">
        <label>把当前版定格，开始新版本（名字给新版）</label>
        <div class="version-create-row">
          <input
            v-model="name"
            maxlength="80"
            placeholder="新版名字，例如：客户审阅版"
            aria-label="版本名称"
            @keydown.enter="createVersion"
          />
          <button :disabled="busy" @click="createVersion">
            新建
          </button>
        </div>
        <p>评论和镜头状态自动带上，不用选。内容没变时不会重复建版。</p>
      </div>
      <button
        v-if="collaborative"
        class="version-all"
        role="menuitem"
        @click="closeMenu(); show()"
      >
        查看全部历史与比较
      </button>
    </div>
  </span>
  <Teleport to="body">
    <div v-if="reminder" class="version-remind" role="status">
      <span class="version-remind-icon" aria-hidden="true"><Clock :size="18" /></span>
      <div class="version-remind-main">
        <b>{{ reminderText.title }}</b>
        <p>{{ reminderText.body }}</p>
        <div v-if="reminderSummary.length" class="version-summary">
          <span v-for="chip in reminderSummary" :key="chip">{{ chip }}</span>
        </div>
        <div class="version-remind-actions">
          <button class="primary" :disabled="busy" @click="createFromReminder">
            建「{{ reminderText.name }}」
          </button>
          <button class="ghost" @click="reminder = ''">直接继续</button>
          <button class="mute" @click="muteReminder">这类不再提醒</button>
        </div>
      </div>
    </div>
    <section v-if="selected && !collaborative" class="version-diff" aria-label="与当前版本的差异">
      <div class="version-diff-head">
        <b>v{{ selected.data.version }}「{{ label(selected) }}」与当前版本 v{{ doc.version }} 相比</b>
        <span class="version-diff-spacer"></span>
        <button v-if="!disabled" class="ghost" :disabled="busy" @click="restoreSelected">
          从这一版继续改
        </button>
        <button class="dark" @click="selected = undefined">回到当前版本</button>
      </div>
      <p v-if="changes.length">共 {{ changes.length }} 处不同，下面是具体变化。</p>
      <p v-else>对比字段没有变化。</p>
      <ul>
        <li v-for="line in changes" :key="line">
          <span class="version-tag" :class="diffTag(line).cls">{{ diffTag(line).text }}</span>
          {{ line }}
        </li>
      </ul>
      <div v-if="error" role="alert">{{ error }}</div>
    </section>
  </Teleport>
  <dialog
    ref="dialog"
    class="history-box"
    aria-label="版本历史"
    @cancel="escape"
    @keydown.stop
  >
    <div class="row heading">
      <History /><strong class="grow">版本历史</strong>
      <button
        v-if="collaborative && history.length && confirmation === undefined"
        class="toggle-compare"
        @click="comparing = !comparing"
        :disabled="busy"
      >
        {{ comparing ? "返回历史" : "版本比较" }}
      </button>
      <button title="关闭历史" :disabled="busy" @click="dialog?.close()">
        <X />
      </button>
    </div>
    <VersionCompare
      v-if="comparing"
      :doc="doc"
      :history="history"
      :initial="selected?.data.version ?? history[0].data.version"
    />
    <section
      class="restore-check"
      v-if="confirmation !== undefined && selected"
    >
      <small>恢复确认 · {{ doc.name }}</small>
      <h2>恢复到 v{{ selected.data.version }} · {{ label(selected) }}？</h2>
      <p>
        先把当前稿保存为 v{{ confirmation }}，保留已有历史。{{
          demo
            ? "本机演示版将一并恢复快照中的评论。"
            : "评论单独保存，不随版本回滚。"
        }}
      </p>
      <ol>
        <li>v{{ confirmation }} · 恢复前自动备份</li>
        <li v-if="!demo">
          v{{ confirmation + 1 }} · 记录从 v{{
            selected.data.version
          }}
          恢复的内容
        </li>
        <li>v{{ confirmation + (demo ? 1 : 2) }} · 继续编辑，状态重置为草稿</li>
      </ol>
      <strong>内容变化 · {{ impact.length }} 项</strong>
      <p v-if="!impact.length">所比较的字段没有变化，确认后仍会创建新版本。</p>
      <div v-for="r in impact" :key="r.title" class="impact">
        {{ r.kind }} · {{ r.title
        }}<small>{{ r.values.map((v) => v.label).join("、") }}</small>
      </div>
    </section>
    <div
      v-if="
        !comparing &&
        confirmation === undefined &&
        !selected &&
        (receipt || rollback)
      "
      class="receipt"
      role="status"
    >
      <span>{{
        receipt ||
        "最近一次恢复前的内容保存在 v" + rollback?.data.version + "。"
      }}</span>
      <button
        v-if="rollback && !disabled"
        :disabled="busy"
        @click="prepare(rollback)"
      >
        撤回上次恢复
      </button>
    </div>
    <div v-show="!comparing && confirmation === undefined" class="history-body">
      <div class="revisions">
        <button
          :class="{ active: !selected }"
          @click="selected = undefined"
          :disabled="busy"
        >
          工作稿 v{{ doc.version }} · 未提交
        </button>
        <input
          v-if="history.length"
          type="search"
          aria-label="搜索历史版本"
          placeholder="搜索名称、说明或创建人"
          v-model="query"
        />
        <small v-if="busy">处理中…</small>
        <small v-else-if="!filtered.length">{{
          history.length ? "没有匹配的版本" : "还没有保存过版本"
        }}</small>
        <button
          v-for="v in filtered"
          :key="v.data.version"
          :disabled="busy"
          :class="{ active: selected === v }"
          @click="selected = v"
        >
          <b>提交快照 v{{ v.data.version }} · {{ label(v) }}</b>
          <small
            >{{ author(v) }} ·
            {{ new Date(v.at).toLocaleString("zh-CN") }}</small
          >
        </button>
      </div>
      <section class="summary" :key="view.version">
        <div class="row">
          <strong class="grow">{{ view.name }}</strong
          ><span class="badge">{{
            selected
              ? "提交快照 · 只读"
              : disabled
                ? "工作稿 · 只读"
                : "工作稿 · 正在编辑"
          }}</span>
        </div>
        <p>
          {{ view.type }} ·
          {{
            view.type === "脚本"
              ? view.body.length + " 字"
              : view.shots.length +
                " 个镜头 · " +
                Number(
                  view.shots.reduce((t, x) => t + Number(x.sec), 0).toFixed(2),
                ) +
                " 秒"
          }}
          · {{ view.status }}
        </p>
        <template v-if="selected">
          <h3>提交快照 v{{ view.version }} · {{ label(selected) }}</h3>
          <small
            >{{ selected.imported ? "导入人" : "创建人" }}
            {{ author(selected) }}　{{
              new Date(selected.at).toLocaleString("zh-CN")
            }}</small
          >
          <p
            v-if="selected.note && selected.note !== label(selected)"
            class="notes"
          >
            {{ selected.note }}
          </p>
          <details>
            <summary>与当前稿的变化 · {{ changes.length }} 项</summary>
            <div v-for="line in changes" class="delta">{{ line }}</div>
            <small v-if="!changes.length">对比字段无变化</small>
          </details>
        </template>
        <template v-else-if="!disabled">
          <label
            >版本名称<input
              v-model="name"
              maxlength="80"
              :disabled="busy"
              :placeholder="'提交快照 v' + doc.version"
          /></label>
          <label
            >修改说明<textarea
              v-model="note"
              maxlength="1000"
              :disabled="busy"
              rows="3"
              placeholder="例如，调整开场节奏，补充产品特写"
            />
          </label>
          <p>
            保存为提交快照 v{{ doc.version }} 后，继续编辑工作稿 v{{ doc.version + 1 }}；审阅意见按发表时的工作稿编号标记。{{
              demo ? "仅保存在当前浏览器。" : "评论独立保存，不随快照回滚。"
            }}
          </p>
        </template>
        <div v-if="view.type === '脚本'" class="script-copy">
          <div v-if="view.dual || view.visual">
            <b>画面</b>
            <p>{{ view.visual || "暂无画面" }}</p>
          </div>
          <div>
            <b>正文</b>
            <p>{{ view.body || "空白脚本" }}</p>
          </div>
        </div>
        <article v-for="(s, i) in view.shots" :key="s.id" class="shot-copy">
          <img
            v-if="s.images[s.rev]"
            :src="src(s.images[s.rev])"
            loading="lazy"
            :alt="'镜头 ' + (i + 1)"
          />
          <div v-else class="empty">暂无画面</div>
          <div>
            <b>{{ i + 1 }}　{{ s.title || "未命名" }} · {{ s.sec }} 秒</b>
            <template v-for="(title, k) in fields"
              ><div v-if="k !== 'title' && k !== 'sec' && s[k]">
                <small>{{ title }}　</small>{{ s[k] }}
              </div></template
            >
            <div v-if="s.angle"><small>机位　</small>{{ s.angle }}</div>
            <details v-if="s.prompt">
              <summary>画面提示词</summary>
              {{ s.prompt }}
            </details>
          </div>
        </article>
      </section>
    </div>
    <div v-if="error" role="alert">{{ error }}</div>
    <div v-if="confirmation !== undefined" class="row actions">
      <button :disabled="busy" @click="cancel">取消</button>
      <button
        class="black"
        :disabled="busy || (!demo && conflict) || disabled"
        @click="commit"
      >
        {{ busy ? "恢复中…" : "确认恢复" }}
      </button>
    </div>
    <div v-else v-show="!comparing" class="row actions">
      <small class="grow">{{
        selected && !disabled
          ? demo
            ? "恢复前自动保存当前稿。"
            : "恢复前会自动保存当前稿，评论保持不变。"
          : history.length + " 份历史快照"
      }}</small>
      <button
        v-if="!disabled"
        class="black"
        :disabled="busy"
        @click="selected ? prepare(selected) : commit()"
      >
        <RotateCcw v-if="selected" /><Check v-else />{{
          selected
            ? "从 v" + selected.data.version + " 恢复为新稿"
            : "保存并创建新版"
        }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.restore-check {
  padding: 20px 24px;
  overflow: auto;
  overflow-wrap: anywhere;
  line-height: 1.7;
  border-block: 1px solid var(--line);
}
.restore-check h2 {
  font-size: 19px;
  margin: 6px 0;
}
.restore-check ol {
  background: #f5f5f1;
  padding: 14px 32px;
  border-radius: 9px;
}
.impact {
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}
.impact small {
  display: block;
  color: #63655f;
}
.receipt {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  background: #ebf6ef;
  color: #265835;
}
.receipt button {
  font-weight: 600;
  text-decoration: underline;
}
.history-box {
  width: min(940px, 95vw);
  max-height: 92dvh;
  padding: 0;
  color: #242423;
  border: 0;
  border-radius: 14px;
  box-shadow: 0 20px 80px #17171630;
  font-size: 13px;
  white-space: normal;
}
.history-box::backdrop {
  background: #1e201f59;
}
.history-box[open] {
  display: flex;
  flex-direction: column;
}
.heading,
.actions {
  padding: 14px 20px;
  flex-wrap: wrap;
}
.toggle-compare {
  background: #edeef0;
  padding: 8px 12px;
  border-radius: 7px;
  font-size: 13px;
}
.heading {
  font-size: 16px;
}
.actions small {
  flex: 1 1 160px;
}
.history-body {
  display: grid;
  grid-template-columns: 245px minmax(0, 1fr);
  border-block: 1px solid var(--line);
  height: 64dvh;
  min-height: 0;
}
.revisions,
.summary {
  overflow: auto;
  overflow-wrap: anywhere;
  min-height: 0;
}
.revisions {
  background: #f8f8f5;
  padding: 12px;
}
.revisions button {
  display: grid;
  width: 100%;
  text-align: left;
  justify-content: start;
  gap: 5px;
  white-space: normal;
  padding: 12px;
  margin-bottom: 4px;
  border-radius: 8px;
}
.revisions button.active {
  background: #e7e8e2;
  font-weight: 600;
}
.revisions small,
.summary small {
  color: #696b66;
}
.summary {
  padding: 20px;
}
.summary label {
  display: block;
  font-weight: 600;
  margin: 15px 0;
}
.history-box input,
.summary textarea {
  display: block;
  width: 100%;
  border: 1px solid #deded9;
  background: white;
  border-radius: 7px;
  padding: 10px;
  margin: 6px 0 14px;
  font-weight: 400;
}
.summary textarea {
  resize: vertical;
}
.badge {
  padding: 4px 8px;
  font-size: 12px;
  background: #f1f2ed;
  border-radius: 7px;
}
.summary p {
  color: #63655f;
  white-space: pre-wrap;
}
.summary summary {
  cursor: pointer;
  color: #456086;
  padding: 6px 0;
}
.shot-copy,
.script-copy {
  border-top: 1px solid var(--line);
  padding: 14px 0;
  display: flex;
  gap: 14px;
  margin-top: 10px;
  white-space: pre-wrap;
  line-height: 1.8;
}
.shot-copy small {
  display: inline;
  color: #676861;
}
.shot-copy > div {
  min-width: 0;
  overflow-wrap: anywhere;
}
.shot-copy img,
.empty {
  flex: none;
  width: 38%;
  aspect-ratio: 16/9;
  object-fit: contain;
  align-self: flex-start;
  border-radius: 7px;
  background: #f4f4f0;
}
.empty {
  display: grid;
  place-items: center;
  color: #85857e;
}
.script-copy > div {
  flex: 1;
  min-width: 0;
}
[role="alert"] {
  color: #a42912;
  padding: 8px 16px;
}
@media (max-width: 650px) {
  .history-body {
    display: flex;
    flex-direction: column;
    height: 68dvh;
  }
  .revisions {
    max-height: 21dvh;
    flex: none;
    padding: 7px;
  }
  .revisions button {
    padding: 7px;
  }
  .summary {
    padding: 12px;
  }
  .shot-copy {
    flex-direction: column;
  }
  .shot-copy img,
  .empty {
    width: 100%;
    max-height: 170px;
  }
  .heading,
  .actions {
    padding: 9px 12px;
  }
}
</style>

<style scoped>
/* Boords 式版本入口、创建对话框与智能提醒（Julian 2026-12-27 验收）。 */
.version-wrap { position: relative; display: inline-flex; }
.version-menu {
  position: absolute; left: 0; top: calc(100% + 8px); z-index: 60;
  width: min(330px, calc(100vw - 48px));
  padding: 8px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 16px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(18px) saturate(1.4);
  -webkit-backdrop-filter: blur(18px) saturate(1.4);
  box-shadow: 0 18px 44px rgba(24, 26, 40, 0.18);
  animation: version-in 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes version-in {
  from { opacity: 0; transform: translateY(-6px) scale(0.98); }
  to { opacity: 1; transform: none; }
}
.version-menu h3 {
  margin: 8px 10px 6px; font-size: 12px; font-weight: 700;
  color: #9a9d96; letter-spacing: 0.04em;
}
.version-item {
  display: flex; align-items: center; gap: 12px; width: 100%;
  padding: 11px 10px; border: 0; border-radius: 12px;
  background: transparent; font: inherit; text-align: left; cursor: pointer;
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.version-item:hover { background: rgba(49, 91, 219, 0.07); }
.version-badge {
  flex: none; min-width: 38px; height: 30px; padding: 0 9px;
  display: grid; place-items: center; border-radius: 999px;
  background: #edf2ff; color: #315bdb; font-size: 13px; font-weight: 700;
}
.version-meta { flex: 1; min-width: 0; }
.version-meta b {
  display: block; font-size: 14px; color: #242423;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.version-meta small { display: block; margin-top: 2px; font-size: 12px; color: #5f625c; }
.version-check { flex: none; color: #315bdb; font-size: 13px; font-weight: 700; }
.version-loading { display: block; padding: 6px 10px; font-size: 12px; color: #9a9d96; }
.version-new, .version-all {
  display: flex; align-items: center; gap: 10px; width: 100%;
  padding: 12px 10px; border: 0; background: transparent;
  font: inherit; font-size: 14px; cursor: pointer; text-align: left;
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.version-new {
  margin-top: 6px; border-top: 1px solid rgba(36, 36, 35, 0.1);
  font-weight: 700; color: #315bdb;
}
.version-all { color: #5f625c; border-radius: 0 0 12px 12px; }
.version-new:hover, .version-all:hover { background: rgba(49, 91, 219, 0.07); }
.version-create-backdrop {
  position: fixed; inset: 0; z-index: 80;
  display: grid; place-items: center; padding: 20px;
  background: rgba(24, 26, 40, 0.32);
}
.version-create {
  width: min(480px, 100%); padding: 22px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 20px;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(18px) saturate(1.4);
  -webkit-backdrop-filter: blur(18px) saturate(1.4);
  box-shadow: 0 24px 60px rgba(24, 26, 40, 0.24);
  animation: version-in 280ms cubic-bezier(0.22, 1, 0.36, 1);
  font-family: inherit; color: #242423;
}
.version-create h3 { margin: 0; font-size: 17px; font-weight: 700; }
.version-create p { margin: 8px 0 0; font-size: 14px; line-height: 1.65; color: #5f625c; }
.version-create input {
  width: 100%; margin-top: 16px; min-height: 46px; padding: 0 14px;
  border: 1px solid rgba(36, 36, 35, 0.14); border-radius: 12px;
  background: #fff; font: inherit; font-size: 15px; color: #242423;
}
.version-create input:focus { outline: 2px solid #496cba; outline-offset: 1px; }
.version-opt {
  display: flex; align-items: center; gap: 12px;
  margin-top: 12px; padding: 14px 16px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 14px; background: #fff;
}
.version-opt > div { flex: 1; }
.version-opt b { display: block; font-size: 15px; }
.version-opt small { display: block; margin-top: 2px; font-size: 13px; color: #5f625c; }
.version-switch {
  flex: none; width: 48px; height: 28px; border: 0; border-radius: 999px;
  background: #d8dad4; position: relative; cursor: pointer;
  transition: background-color 200ms cubic-bezier(0.22, 1, 0.36, 1);
}
.version-switch::after {
  content: ""; position: absolute; left: 3px; top: 3px;
  width: 22px; height: 22px; border-radius: 50%; background: #fff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
  transition: transform 240ms cubic-bezier(0.22, 1.35, 0.36, 1);
}
.version-switch[aria-checked="true"] { background: #315bdb; }
.version-switch[aria-checked="true"]::after { transform: translateX(20px); }
.version-switch:disabled { opacity: 0.55; cursor: default; }
.version-create-actions {
  display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px;
}
.version-create-actions button, .version-remind-actions button {
  min-height: 42px; padding: 0 22px; border-radius: 999px;
  font: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.version-create-actions .primary, .version-remind-actions .primary {
  border: 0; background: #315bdb; color: #fff;
  box-shadow: 0 8px 20px rgba(49, 91, 219, 0.3);
}
.version-create-actions .primary:hover, .version-remind-actions .primary:hover { background: #2449b8; }
.version-create-actions .ghost {
  border: 1px solid rgba(36, 36, 35, 0.14); background: #fff; color: #3d3f3c;
}
.version-remind {
  position: fixed; right: 22px; bottom: 22px; z-index: 70;
  display: flex; gap: 14px; width: min(430px, calc(100vw - 32px));
  padding: 16px 18px;
  border: 1px solid rgba(49, 91, 219, 0.28); border-radius: 18px;
  background: rgba(237, 242, 255, 0.88);
  backdrop-filter: blur(16px) saturate(1.3);
  -webkit-backdrop-filter: blur(16px) saturate(1.3);
  box-shadow: 0 18px 44px rgba(49, 91, 219, 0.18);
  animation: version-in 340ms cubic-bezier(0.22, 1, 0.36, 1);
  color: #242423;
}
.version-remind-icon {
  flex: none; width: 38px; height: 38px; border-radius: 50%;
  background: #fff; color: #315bdb; display: grid; place-items: center;
  box-shadow: 0 4px 12px rgba(49, 91, 219, 0.16);
}
.version-remind-main { flex: 1; min-width: 0; }
.version-remind-main b { display: block; font-size: 15px; }
.version-remind-main p { margin: 4px 0 0; font-size: 13px; line-height: 1.6; color: #5f625c; }
.version-remind-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.version-remind-actions button { min-height: 38px; padding: 0 16px; font-size: 13px; }
.version-remind-actions .ghost {
  border: 1px solid rgba(49, 91, 219, 0.3);
  background: rgba(255, 255, 255, 0.85); color: #315bdb;
}
.version-remind-actions .mute { border: 0; background: transparent; color: #9a9d96; }
.version-remind-actions .mute:hover { color: #5f625c; }
@media (prefers-reduced-motion: reduce) {
  .version-menu, .version-create, .version-remind { animation: none !important; }
  .version-item, .version-new, .version-all, .version-switch,
  .version-switch::after { transition: none !important; }
}
</style>

<style scoped>
/* 个人极简版：下拉内一步创建、旧版差异清单（Julian 2026-12-27 验收）。 */
.version-create-inline {
  margin-top: 6px; padding: 12px 10px 8px;
  border-top: 1px solid rgba(36, 36, 35, 0.1);
}
.version-create-inline label {
  display: block; margin-bottom: 8px;
  font-size: 12px; font-weight: 700; color: #9a9d96;
}
.version-create-row { display: flex; gap: 8px; }
.version-create-row input {
  flex: 1; min-width: 0; min-height: 42px; padding: 0 14px;
  border: 1px solid rgba(36, 36, 35, 0.14); border-radius: 12px;
  background: #fff; font: inherit; font-size: 14px; color: #242423;
}
.version-create-row input:focus { outline: 2px solid #496cba; outline-offset: 1px; }
.version-create-row button {
  flex: none; min-height: 42px; padding: 0 18px; border: 0; border-radius: 12px;
  background: #315bdb; color: #fff; font: inherit; font-size: 14px; font-weight: 700;
  cursor: pointer; box-shadow: 0 6px 16px rgba(49, 91, 219, 0.28);
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.version-create-row button:hover { background: #2449b8; }
.version-create-inline p { margin: 8px 0 0; font-size: 12px; color: #9a9d96; }
.version-summary { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
.version-summary span {
  padding: 5px 11px; border-radius: 999px; background: #fff;
  border: 1px solid rgba(49, 91, 219, 0.2);
  font-size: 12px; font-weight: 600; color: #3d3f3c;
}
.version-diff {
  position: fixed; left: 50%; bottom: 22px; z-index: 65;
  transform: translateX(-50%);
  width: min(640px, calc(100vw - 32px));
  max-height: min(52vh, 520px); overflow: auto;
  padding: 16px 18px;
  border: 1px solid rgba(36, 36, 35, 0.12); border-radius: 18px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(18px) saturate(1.4);
  -webkit-backdrop-filter: blur(18px) saturate(1.4);
  box-shadow: 0 24px 60px rgba(24, 26, 40, 0.22);
  animation: version-in 320ms cubic-bezier(0.22, 1, 0.36, 1);
  color: #242423;
}
.version-diff-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.version-diff-head b { font-size: 15px; }
.version-diff-spacer { flex: 1; }
.version-diff-head button {
  min-height: 36px; padding: 0 16px; border-radius: 999px;
  font: inherit; font-size: 13px; font-weight: 700; cursor: pointer;
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.version-diff-head .dark { border: 0; background: #242423; color: #fff; }
.version-diff-head .dark:hover { background: #3d3f3c; }
.version-diff-head .ghost {
  border: 1px solid rgba(36, 36, 35, 0.2); background: transparent; color: #3d3f3c;
}
.version-diff-head .ghost:hover { background: rgba(36, 36, 35, 0.05); }
.version-diff > p { margin: 8px 0 0; font-size: 13px; color: #5f625c; }
.version-diff ul { margin: 10px 0 0; padding: 0; list-style: none; }
.version-diff li {
  display: flex; gap: 10px; align-items: baseline;
  padding: 9px 0; border-top: 1px solid rgba(36, 36, 35, 0.08);
  font-size: 14px; color: #3d3f3c;
}
.version-diff li:first-child { border-top: 0; }
.version-tag {
  flex: none; padding: 3px 9px; border-radius: 999px;
  font-size: 11px; font-weight: 700;
}
.tag-add { background: #daf1df; color: #236e39; }
.tag-del { background: #fbe3e0; color: #9c3324; }
.tag-mod { background: #fdeecb; color: #865500; }
.tag-pic { background: #dcecff; color: #22568e; }
@media (prefers-reduced-motion: reduce) {
  .version-diff { animation: none !important; }
  .version-create-row button, .version-diff-head button { transition: none !important; }
}
</style>
