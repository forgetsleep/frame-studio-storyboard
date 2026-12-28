<script setup lang="ts">
import { collaborative, availableStatuses } from "./api/creationMode";
import StudioHub from "./components/workspace/StudioHub.vue";
import { Star, CheckCircle2 } from "lucide-vue-next";
import StoryStarter from "./components/ai/StoryStarter.vue";
import Transfer from "./components/Transfer.vue";
import { src, message } from "./storage/media";
import Library from "./components/assets/Library.vue";
import { computed, ref, watch, onMounted, onUnmounted, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  House,
  Images,
  Activity,
  Users,
  Archive,
  ChevronsLeft,
  PanelLeft,
  Search,
  Plus,
  LayoutGrid,
  List,
  Folder,
  ChevronDown,
  Clock3,
  X,
  FileText,
  Columns3,
  ArrowUpDown,
  Clapperboard,
  MessageCircle,
  Settings2,
  PanelsTopLeft,
  Film,
  ChevronRight,
  Inbox,
  HelpCircle,
  FolderOpen,
  SquarePen,
  BookOpen,
} from "lucide-vue-next";
import { useStudio } from "./store";
import { project, documentOf, statuses, statusTone, blank, type Doc } from "./service";
import ScriptView from "./components/workspace/Script.vue";
import TeamInbox from "./TeamInbox.vue";
const unreadCount = ref(0);
import Board from "./Board.vue";
import { demo } from "./api/client";
import { pending } from "./api/workspace";
import SaveStatusPill from "./components/ui/SaveStatusPill.vue";
import { isStarred, toggleStar } from "./api/stars";
import AccountPanel from "./AccountPanel.vue";
import { user } from "./api/auth";
import SpaceTools from "./SpaceTools.vue";
import TeamManage from "./TeamManage.vue";
import DatePicker from "./components/ui/DatePicker.vue";
import DesignSelect from "./components/ui/DesignSelect.vue";
import {
  active,
  team,
  manager,
  roster,
  dialog,
  outdated,
  canLeave,
} from "./api/spaces";
import { ChevronLeft } from "lucide-vue-next";

import "./home.css";
import PersonalStart from "./components/workspace/PersonalStart.vue";
import TeamStart from "./components/workspace/TeamStart.vue";
const integratedDemo = demo && import.meta.env.VITE_STUDIO_6B === "1";
const teamPreview = integratedDemo && import.meta.env.VITE_TEAM_PREVIEW === "1";
const participants = ref<string[]>([]);
const description = ref(""),
  leader = ref("");
import ReadOnlyDocument from "./ReadOnlyDocument.vue";
import { rights, maySetStatus, type Project } from "./api/projectRoles";
const editable = (p: Project) => rights(p).manage;
function refreshTeamPage() {
  if (canLeave()) location.reload();
}
const projectOf = (id: string) => d.projects.find((p) => p.id === id);
const myAvatar = computed(
  () => roster.value.find((m) => m.id === user.value?.id)?.avatar,
);
import ModelCenter from "./components/ai/ModelCenter.vue";
import TaskHub from "./agent/TaskHub.vue";
const modelCenter = ref(false);
const accountOpen = ref(false);
const store = useStudio(),
  d = store.d,
  route = useRoute(),
  router = useRouter();
const displayView = computed(() =>
  !collaborative.value && d.view === 1 ? 0 : d.view,
);
// 项目页看板 Pointer 拖拽改状态（2026-12-27 修复回归：首页重构后 App 看板卡无拖拽）
// 跟手幽灵 + 目标列高亮 + 松手保存 + 权限弹回 + 键盘左右键；未拖动点击仍打开。
const boardDragId = ref(""), boardDragOver = ref(""), boardNotice = ref("");
const boardGhost = ref<{ name: string; x: number; y: number; w: number } | null>(null);
let boardStart: { a: Doc; x: number; y: number; dx: number; dy: number; w: number; moved: boolean } | null = null;
let boardSuppress = false;
function boardDrop(status: string, a: Doc) {
  if (a.status === status) return;
  if (!maySetStatus(projectOf(a.parent), status)) { boardNotice.value = "没有权限把「" + a.name + "」改为" + status + "，已弹回原状态。"; return; }
  a.status = status; store.touch(a, "更新状态"); boardNotice.value = "";
}
function onBoardPointerDown(e: PointerEvent, a: Doc) {
  if (e.button !== 0 || displayView.value !== 1) return;
  if ((e.target as HTMLElement).closest("select,button")) return;
  e.preventDefault(); window.getSelection()?.removeAllRanges();
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  boardStart = { a, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, moved: false };
  window.addEventListener("pointermove", onBoardMove);
  window.addEventListener("pointerup", onBoardUp, { once: true });
}
function onBoardMove(e: PointerEvent) {
  if (!boardStart) return;
  if (!boardStart.moved && Math.hypot(e.clientX - boardStart.x, e.clientY - boardStart.y) < 6) return;
  boardStart.moved = true; boardDragId.value = boardStart.a.id; window.getSelection()?.removeAllRanges();
  boardGhost.value = { name: boardStart.a.name, x: e.clientX - boardStart.dx, y: e.clientY - boardStart.dy, w: boardStart.w };
  const lane = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-board-lane]") as HTMLElement | null;
  boardDragOver.value = lane?.dataset.boardLane || "";
}
function onBoardUp() {
  window.removeEventListener("pointermove", onBoardMove); window.getSelection()?.removeAllRanges();
  if (boardStart?.moved) {
    boardSuppress = true; setTimeout(() => (boardSuppress = false), 50);
    if (boardDragOver.value) boardDrop(boardDragOver.value, boardStart.a);
  }
  boardStart = null; boardGhost.value = null; boardDragOver.value = ""; boardDragId.value = "";
}
function onBoardClick(a: Doc) { if (!boardSuppress) open(a); }
function onBoardKey(e: KeyboardEvent, a: Doc) {
  if (displayView.value !== 1) return;
  const i = statuses.indexOf(a.status);
  if (e.key === "ArrowRight" && i < statuses.length - 1) { e.preventDefault(); boardDrop(statuses[i + 1], a); }
  else if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); boardDrop(statuses[i - 1], a); }
}
const nav = computed(() => [
    "首页",
    "素材库",
    "通知",
    team.value || teamPreview ? "团队管理" : "收到的邀请",
    "归档",
  ]),
  icons = [House, Images, Activity, Users, Archive],
  types = ["全部", "分镜", "脚本"],
  views = ["网格", "看板", "列表"];
const doc = computed(() =>
  d.docs.find(
    (a) =>
      a.id === route.params.id &&
      route.params.page === (a.type === "脚本" ? "script" : "board"),
  ),
);
const current = computed(() =>
  d.projects.find(
    (p) =>
      p.id ===
      (doc.value?.parent ||
        (route.params.page === "project" ? route.params.id : "")),
  ),
);
const page = computed(() =>
  current.value ? 0 : Number(route.params.page) || 0,
);
// 2026-12-27 首页重构：全部项目/全部文档/星标/任务分工旧入口合并进首页两层，
 // 旧 ?view=list|stars|documents|tasks 链接兼容落到首页（任务在团队管理我的待办）。
const hubView = computed(() => "home");
const hub = computed(
  () =>
    !demo &&
    !page.value &&
    !current.value &&
    !query.value &&
    true,
);
const homeLayout = computed(() => !doc.value);
const overviewLayout = computed(() => !demo && !doc.value && !page.value);
const archivedView = computed(
  () => !!current.value && ancestors(current.value.id).some((p) => p.archived),
);
const activeProjects = computed(() =>
  d.projects.filter((p) => !ancestors(p.id).some((a) => a.archived)),
);
const searchField = ref<HTMLInputElement>();
function toggleSearch() {
  search.value = !search.value;
  query.value = "";
  if (search.value) nextTick(() => searchField.value?.focus());
}
function shortcut(e: KeyboardEvent) {
  if (!homeLayout.value || current.value || dialog.value) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!search.value) toggleSearch();
    else searchField.value?.focus();
  }
}
onMounted(() => window.addEventListener("keydown", shortcut));
onUnmounted(() => window.removeEventListener("keydown", shortcut));
const projectMeta = ref({
  platform: "",
  seconds: 30 as number | "",
  deadline: "",
  coverPreset: undefined as number | undefined,
});
const method = ref("从想法开始"),
  scriptBody = ref("");
function showHub(view: string) {
  drawer.value = false;
  query.value = "";
  router.push({ path: "/0", query: { view } });
}
const projectAssistant = ref(false);
const collapsed = ref(false),
  drawer = ref(false),
  closed = ref<string[]>([]),
  tab = ref(0),
  query = ref(""),
  search = ref(false),
  menu = ref(false),
  modal = ref(""),
  name = ref(""),
  parent = ref(""),
  review = ref(false),
  note = ref(""),
  guide = ref(false);
watch(
  () => route.fullPath,
  () => {
    projectAssistant.value = false;
    drawer.value = menu.value = search.value = review.value = false;
    query.value = note.value = "";
    tab.value = 0;
  },
);
const children = (id = "") =>
  d.projects.filter((p) => p.parent === id && !p.archived);
function tree(
  id = "",
  level = 0,
): (ReturnType<typeof project> & { level: number })[] {
  return children(id).flatMap((p) => [
    { ...p, level },
    ...(closed.value.includes(p.id) ? [] : tree(p.id, level + 1)),
  ]);
}
function ancestors(id = "") {
  const result = [];
  while (id) {
    const p = d.projects.find((p) => p.id === id);
    if (!p) break;
    result.unshift(p);
    id = p.parent;
  }
  return result;
}
const folderOrder = ref("最近更新");
const starredProjects = computed(() =>
  activeProjects.value.filter((p) => isStarred(p)),
);
const starsOpen = ref(true),
  projectsOpen = ref(true),
  shareMenu = ref(false),
  moreMenu = ref(false);
const collaborators = computed(() => {
  if (!current.value) return [];
  const ids = [
    ...new Set(
      [
        current.value.creatorId,
        current.value.leaderId,
        ...(current.value.participantIds || []),
      ].filter(Boolean),
    ),
  ];
  return roster.value.filter((m) => ids.includes(m.id));
});
const activityByFolder = computed(() => {
  const map = new Map<string, { count: number; time: number }>();
  for (const doc of d.docs) {
    const path = ancestors(doc.parent);
    if (path.some((folder) => folder.archived)) continue;
    for (const folder of path) {
      const item = map.get(folder.id) || { count: 0, time: folder.time };
      item.count++;
      item.time = Math.max(item.time, doc.time);
      map.set(folder.id, item);
    }
  }
  return map;
});
const projects = computed(() =>
  (page.value === 4
    ? d.projects.filter((p) => p.archived)
    : query.value && !current.value
      ? d.projects.filter((p) => !ancestors(p.id).some((a) => a.archived))
      : children(current.value?.id)
  )
    .filter((p) => p.name.includes(query.value))
    .sort(
      (a, b) =>
        Number(isStarred(b)) - Number(isStarred(a)) ||
        (folderOrder.value === "名称"
          ? a.name.localeCompare(b.name, "zh")
          : (activityByFolder.value.get(b.id)?.time ?? b.time) -
            (activityByFolder.value.get(a.id)?.time ?? a.time)),
    ),
);
const docs = computed(() =>
  d.docs
    .filter(
      (a) =>
        (current.value
          ? a.parent === current.value.id
          : !ancestors(a.parent).some((p) => p.archived)) &&
        a.name.includes(query.value),
    )
    .sort((a, b) =>
      d.sort === 2
        ? a.name.localeCompare(b.name, "zh")
        : d.sort === 1
          ? a.time - b.time
          : b.time - a.time,
    ),
);
const editableBoards = computed(() =>
  d.docs
    .filter(
      (doc) =>
        doc.type === "分镜" &&
        doc.shots.length &&
        projectOf(doc.parent) &&
        rights(projectOf(doc.parent)).edit &&
        !ancestors(doc.parent).some((p) => p.archived),
    )
    .sort((a, b) => b.time - a.time),
);
const recentBoard = computed(() => editableBoards.value[0]);
const starterProject = computed(
  () =>
    projectOf(recentBoard.value?.parent) ||
    children().find((p) => rights(p).edit),
);
const visible = computed(() =>
  docs.value.filter((a) => !tab.value || a.type === types[tab.value]),
);
const cover = (a?: Doc) => {
  const s = a?.shots.find((s) => s.images.length);
  return s?.images[s.rev];
};
const thumb = (id: string) =>
  cover(d.docs.find((a) => a.parent === id && a.type === "分镜"));
import { totals } from "./review/useDiscussion";
const count = (a: Doc) =>
  totals[a.id] ??
  a.comments.length + a.shots.reduce((n, s) => n + s.comments.length, 0);
const ago = (t: number) => {
  let m = Math.floor((Date.now() - t) / 60000);
  return m < 1
    ? "刚刚"
    : m < 60
      ? m + " 分钟前"
      : m < 1440
        ? Math.floor(m / 60) + " 小时前"
        : new Date(t).toLocaleDateString();
};
const open = (a: Doc) =>
  router.push("/" + (a.type === "分镜" ? "board" : "script") + "/" + a.id);
function start(t: string, parentId = "") {
  menu.value = false;
  projectMeta.value = {
    platform: "抖音",
    seconds: 30,
    deadline: "",
    coverPreset: undefined,
  };
  method.value = "从想法开始";
  scriptBody.value = "";
  participants.value = [];
  leader.value = user.value?.id || "";
  description.value = "";
  modal.value = t;
  name.value = "";
  parent.value =
    parentId ||
    (t === "项目"
      ? ""
      : current.value?.id || children().find((p) => rights(p).edit)?.id || "");
}
function editProject() {
  if (!current.value) return;
  const a = current.value;
  projectMeta.value = {
    platform: a.platform || "",
    seconds: a.seconds ?? "",
    deadline: a.deadline || "",
    coverPreset: a.coverPreset,
  };
  modal.value = "编辑项目";
  name.value = current.value.name;
  parent.value = current.value.parent;
}
function removeProjectById(id: string) {
  const target = d.projects.find((p) => p.id === id);
  if (!target || !editable(target)) return;
  removeProject(target);
}
function removeProject(explicitTarget?: Project) {
  const target = explicitTarget || current.value;
  if (
    !target ||
    !confirm("确定永久删除「" + target.name + "」及全部子项目、文档和镜头？")
  )
    return;
  const ids = new Set(
    d.projects
      .filter((p) => ancestors(p.id).some((a) => a.id === target.id))
      .map((p) => p.id),
  );
  d.docs = d.docs.filter((a) => !ids.has(a.parent));
  d.projects = d.projects.filter((p) => !ids.has(p.id));
  store.log("删除项目 · " + target.name);
  modal.value = "";
  router.push("/0");
}
function create() {
  if (modal.value === "编辑项目" && current.value && name.value.trim()) {
    if (ancestors(parent.value).some((a) => a.id === current.value!.id)) return;
    Object.assign(current.value, {
      ...projectMeta.value,
      platform: projectMeta.value.platform || undefined,
      seconds: projectMeta.value.seconds || undefined,
      deadline: projectMeta.value.deadline || undefined,
      name: name.value.trim(),
      parent: parent.value,
      time: Date.now(),
    });
    store.log("更新项目 · " + name.value, "/project/" + current.value.id);
    modal.value = "";
    return;
  }
  if (!name.value.trim()) return;
  if (parent.value && !rights(projectOf(parent.value)).edit) return;
  if (modal.value === "项目") {
    const p = project(name.value, parent.value);
    if (!demo && method.value === "导入脚本" && !scriptBody.value.trim())
      return;
    // 10.2：时长留空按 30 秒，不再强制填写
    if (!demo)
      Object.assign(p, {
        ...projectMeta.value,
        seconds: projectMeta.value.seconds || 30,
      });
    p.brief =
      description.value ||
      (method.value === "导入脚本"
        ? scriptBody.value.trim().replace(/\s+/g, " ").slice(0, 500)
        : "");
    p.leaderId = leader.value;
    p.creatorId = user.value?.id || "";
    p.participantIds = [
      ...new Set([p.creatorId, p.leaderId, ...participants.value]),
    ];
    d.projects.unshift(p);
    if (!demo && method.value !== "从想法开始") {
      const script = method.value === "导入脚本";
      const a = documentOf(
        p.name + (script ? " · 脚本" : " · 分镜"),
        p.id,
        script ? "脚本" : "分镜",
        script ? [] : [blank()],
      );
      if (script) a.body = scriptBody.value.trim();
      if (team.value)
        a.assignment = {
          owner: p.leaderId,
          reviewer: "",
          due: p.deadline || "",
        };
      d.docs.unshift(a);
    }
    closed.value = [];
    store.log("新建项目 · " + p.name, "/project/" + p.id);
    router.push("/project/" + p.id);
  } else {
    const a = documentOf(
      name.value,
      parent.value,
      modal.value,
      modal.value === "分镜" ? [blank()] : [],
    );
    d.docs.unshift(a);
    open(a);
    store.log(
      "新建" + modal.value + " · " + name.value,
      (a.type === "脚本" ? "/script/" : "/board/") + a.id,
    );
  }
  modal.value = "";
}
import {
  conflict,
  conflictInfo,
  recovery,
  checkRecovery,
  applyRecovery,
  discardRecovery,
  workspaceRevision,
  workspaceId,
} from "./api/workspace";
import { diffPayload, downloadCopy, payloadOf } from "./api/drafts";
const showDiff = ref(false);
const conflictDiff = computed(() => {
  const info = conflictInfo.value;
  if (!info) return [];
  const server = new Map(info.serverDocs.map((x) => [x.id, x]));
  return info.localDocs.flatMap((local) => {
    if (!local) return [];
    const lines = diffPayload(server.get(local.id), local);
    return lines.length ? [{ name: local.name, lines }] : [];
  });
});
function downloadConflict() {
  const info = conflictInfo.value;
  downloadCopy(
    "保存冲突本地副本",
    workspaceId(),
    workspaceRevision(),
    info ? info.localDocs : d.docs.map((x) => payloadOf(x)),
  );
}
function downloadRecovery(item: (typeof recovery.value)[number]) {
  downloadCopy(
    "本地草稿副本 · " + item.record.docName,
    workspaceId(),
    item.record.baseRevision,
    [item.record.payload],
  );
}
function reloadConflict() {
  if (
    confirm(
      "重新加载服务器内容？本地修改已保留在本机草稿中，基线变化时只能下载手工提取，不会直接回写。",
    )
  )
    location.reload();
}
onMounted(() => {
  if (!demo)
    void checkRecovery(d, { canEdit: (pid) => rights(projectOf(pid)).edit });
});
function archive(id: string) {
  const p = d.projects.find((a) => a.id === id)!;
  // 10.2：归档/恢复先确认，避免误点把在用项目归档为只读
  if (
    !confirm(
      p.archived
        ? "确定恢复「" + p.name + "」吗？恢复后重新出现在项目列表。"
        : "确定归档「" +
            p.name +
            "」吗？归档后项目变为只读，可在「已归档项目」中恢复。",
    )
  )
    return;
  p.archived = !p.archived;
  store.log(
    (p.archived ? "归档" : "恢复") + " · " + p.name,
    "/project/" + p.id,
  );
  router.push("/0");
}
</script>
<template>
  <Teleport to="body"
    ><div
      v-if="conflict"
      role="alert"
      style="
        position: fixed;
        z-index: 99999;
        top: 76px;
        left: 50%;
        transform: translateX(-50%);
        background: #23242b;
        color: white;
        padding: 16px;
        border-radius: 12px;
        max-width: 94vw;
        width: max-content;
        pointer-events: none;
      "
    >
      保存冲突 · 本地改动尚未提交，服务器内容未被覆盖。
      <button
        style="color: inherit; pointer-events: auto"
        @click="showDiff = true"
      >
        查看差异</button
      ><button
        style="color: inherit; pointer-events: auto"
        @click="downloadConflict"
      >
        下载本地副本</button
      ><button
        style="color: inherit; pointer-events: auto"
        @click="reloadConflict"
      >
        加载最新版本
      </button>
    </div></Teleport
  >
  <Teleport to="body">
    <div
      v-if="showDiff && conflict"
      class="conflict-dialog"
      role="dialog"
      aria-label="保存冲突差异"
    >
      <div class="conflict-card">
        <h3>保存冲突 · 差异</h3>
        <p>
          服务器已更新到 r{{
            conflictInfo?.serverRevision
          }}，你的修改保留在本机。以下按文档与镜头列出不同，确认后再决定下载副本或重新加载。
        </p>
        <div v-if="!conflictDiff.length">
          未发现文字差异（可能只有顺序或状态变化）。
        </div>
        <section v-for="group in conflictDiff" :key="group.name">
          <h4>{{ group.name }}</h4>
          <ul>
            <li v-for="line in group.lines" :key="line">{{ line }}</li>
          </ul>
        </section>
        <div class="row">
          <button @click="downloadConflict">下载本地副本</button>
          <button @click="reloadConflict">加载最新版本</button>
          <button class="black" @click="showDiff = false">
            继续编辑（不覆盖）
          </button>
        </div>
      </div>
    </div>
    <div v-if="recovery.length && !conflict" class="recovery-bar" role="status">
      <div
        v-for="item in recovery"
        :key="item.record.key"
        class="recovery-item"
      >
        <span
          >发现未保存的本地草稿「{{ item.record.docName }}」（{{
            new Date(item.record.editedAt).toLocaleString()
          }}）。{{ item.reason }}。</span
        >
        <button
          v-if="item.canApply"
          @click="
            applyRecovery(item, d, {
              canEdit: (pid) => rights(projectOf(pid)).edit,
            })
          "
        >
          恢复草稿
        </button>
        <button @click="downloadRecovery(item)">下载副本</button>
        <button @click="discardRecovery(item)">放弃草稿</button>
      </div>
    </div>
  </Teleport>
  <div class="shell" :class="{ homeLayout }" @click="menu = false">
    <div v-if="outdated && !message" class="toast refresh-team" role="status">
      <span>{{
        pending ? "团队有更新，请先保留本地修改" : "团队项目或分工已更新"
      }}</span>
      <button :disabled="pending" @click="refreshTeamPage">刷新查看</button>
    </div>
    <ModelCenter v-if="modelCenter" @close="modelCenter = false" />
    <SpaceTools v-if="active" />
    <AccountPanel
      v-if="accountOpen"
      :pending="pending"
      @close="accountOpen = false"
    />
    <div v-if="message" class="toast" role="status">{{ message }}</div>
    <div v-if="doc" class="editorNavigation">
      <button @click="drawer = true"><PanelLeft />工作空间</button>
    </div>
    <div v-if="drawer" class="veil mobile" @click="drawer = false" />
    <aside v-if="!doc || drawer" class="nav" :class="{ drawer }">
      <div class="brand9">
        <span><Clapperboard /></span>绘镜
      </div>
      <div class="row">
        <button
          v-if="active"
          class="space-toggle"
          title="切换工作空间"
          @click="dialog = dialog === '切换' ? '' : '切换'"
        >
          <img v-if="active.avatar" :src="active.avatar" /><span v-else>{{
            active.name[0]
          }}</span>
          <strong :title="active.name">{{
            homeLayout && !team ? "个人工作空间" : active.name
          }}</strong
          ><ChevronDown />
        </button>
        <strong class="grow" v-else>{{
          teamPreview ? "海岸线工作室" : "我的工作空间"
        }}</strong>
        <button v-if="drawer" @click="drawer = false">关闭</button>
      </div>
      <nav aria-label="工作空间" class="shellLinks">
        <button
          v-for="i in [0, 1, 2, 4]"
          :key="i"
          class="navItem"
          :aria-current="page === i && !doc ? 'page' : undefined"
          :class="{ active: page === i && !doc }"
          @click="
            router.push('/' + i);
            drawer = false;
          "
        >
          <component :is="icons[i]" />{{ nav[i] }}
          <b v-if="i === 2 && unreadCount" class="noticeBadge">{{
            unreadCount
          }}</b>
        </button>
        <button
          v-if="team || teamPreview"
          class="navItem"
          :aria-current="page === 3 && !doc ? 'page' : undefined"
          :class="{ active: page === 3 && !doc }"
          @click="
            router.push('/3');
            drawer = false;
          "
        >
          <Users />团队管理
        </button>
      </nav>
      <div class="hp-side" v-if="!doc || drawer">
        <button class="hp-group" :aria-expanded="starsOpen" @click="starsOpen = !starsOpen">
          星标项目<ChevronDown :class="{ hpClosed: !starsOpen }" />
        </button>
        <template v-if="starsOpen">
          <div v-for="p in starredProjects" :key="'s' + p.id" class="hp-row" :class="{ hpOn: current?.id === p.id }">
            <button class="hp-name" @click="router.push('/project/' + p.id); drawer = false"><Folder /><span>{{ p.name }}</span></button>
          </div>
          <p v-if="!starredProjects.length" class="hp-empty">在项目页标题旁点星标加入</p>
        </template>
        <div class="hp-groupRow">
          <button class="hp-group" :aria-expanded="projectsOpen" @click="projectsOpen = !projectsOpen">
            项目<ChevronDown :class="{ hpClosed: !projectsOpen }" />
          </button>
          <button class="hp-mini" title="新建项目" aria-label="新建项目" @click="start('项目')"><Plus :size="16" /></button>
        </div>
        <template v-if="projectsOpen">
          <div v-for="p in tree()" :key="p.id" class="hp-row" :class="{ hpOn: current?.id === p.id }" :style="{ paddingLeft: 8 + p.level * 18 + 'px' }">
            <button v-if="children(p.id).length" class="hp-mini" :aria-label="(closed.includes(p.id) ? '展开 ' : '折叠 ') + p.name"
              @click="closed = closed.includes(p.id) ? closed.filter((x) => x !== p.id) : [...closed, p.id]">
              <ChevronDown :size="15" :class="{ hpClosed: closed.includes(p.id) }" />
            </button>
            <span v-else class="hp-dot" />
            <button class="hp-name" @click="router.push('/project/' + p.id); drawer = false"><Folder /><span>{{ p.name }}</span></button>
            <button class="hp-mini hp-add" title="新建子项目" :aria-label="'在 ' + p.name + ' 下新建子项目'" @click="start('项目', p.id)"><Plus :size="15" /></button>
          </div>
          <p v-if="!tree().length" class="hp-empty">暂无项目</p>
        </template>
      </div>
      <div class="grow" />
      <button
        class="assistantEntry"
        @click="
          modelCenter = true;
          drawer = false;
        "
      >
        <Settings2 />AI 设置
      </button>
      <button class="profile9" @click="accountOpen = !!user">
        <span class="avatar">{{ user?.displayName[0] || "我" }}</span
        >{{ user?.displayName }}
      </button>
    </aside>
    <div v-if="store.error" class="error">{{ store.error }}</div>
    <ReadOnlyDocument
      v-if="
        doc &&
        (!rights(current).edit ||
          (doc.status === '已完成' && !rights(current).approve) ||
          ancestors(doc.parent).some((p) => p.archived))
      "
      :key="doc.id"
      :doc="doc"
      :project="current!"
      :archived="ancestors(doc.parent).some((p) => p.archived)"
    />
    <Board
      v-else-if="doc?.type === '分镜'"
      :key="doc.id"
      :doc="doc"
      :project="current!"
      @nav="drawer = true"
    />
    <ScriptView
      v-else-if="doc"
      :key="doc.id"
      :doc="doc"
      :current="current"
      @nav="drawer = true"
      @open="open"
    />
    <main v-else class="space">
      <!-- 首页保存状态固定常驻（2026-12-28 Julian 纠正）：与编辑页顶栏同一 SaveStatusPill，
           三态常显；顶栏行抽出滚动区固定，内容在 .homeScroll 内滚动，胶囊不随滚动消失。
           打开文档时 main 不渲染，编辑/动态/脚本顶栏胶囊不变，同一屏只留一处。 -->
      <header class="homeTopBar row">
        <button class="mobile" @click="drawer = true">导航</button>
        <div v-if="homeLayout && !current" class="grow crumb">
          <router-link to="/0">{{
            team ? active?.name : "个人工作空间"
          }}</router-link>
          <ChevronRight />
          <strong>{{
            page
              ? nav[page]
              : query
                ? "搜索结果"
                : "首页"
          }}</strong>
        </div>
        <div v-else class="grow crumb">
          <router-link to="/0">{{
            current
              ? active?.name || "我的工作空间"
              : hub
                ? (active?.name || "我的工作空间") +
                  " / " +
"首页"
                : nav[page]
          }}</router-link
          ><router-link
            v-for="p in ancestors(current?.id)"
            :to="'/project/' + p.id"
            >　/　{{ p.name }}</router-link
          >
        </div>
        <SaveStatusPill />
        <input
          ref="searchField"
          v-if="search"
          @keydown.esc="toggleSearch"
          class="search"
          placeholder="搜索项目和文档"
          v-model="query"
        />
        <button v-if="!page" title="搜索" class="soft" @click="toggleSearch">
          <Search /><template v-if="homeLayout && !search"
            ><span>搜索项目</span><kbd>⌘ K</kbd></template
          >
        </button>
        <button
          v-if="current && rights(current).edit && !current.archived && !demo"
          class="soft"
          :aria-expanded="projectAssistant"
          @click="projectAssistant = !projectAssistant"
        >
          {{ projectAssistant ? "收起助手" : "绘镜助手" }}
        </button>
        <StoryStarter
          :key="current?.id"
          v-if="demo && current && rights(current).edit && !current.archived"
          :project-id="current.id"
        />
        <Transfer v-if="!page && !homeLayout" :parent="current?.id" />
        <div
          v-if="
            !page &&
            (!current ||
              (rights(current).edit &&
                !ancestors(current.id).some((p) => p.archived)))
          "
          class="relative"
        >
          <button
            class="black"
            @click.stop="current ? (menu = !menu) : start('项目')"
          >
            <Plus /> {{ current ? "新建" : "新建项目" }}
          </button>
          <div v-if="menu" class="popup hp-newMenu">
            <button v-for="(t, i) in ['分镜', '脚本', '项目']" @click="start(t, t === '项目' ? current?.id : '')">
              <component :is="[PanelsTopLeft, FileText, Folder][i]" />
              <div>
                {{ t === "项目" ? "子项目" : t
                }}<small>{{
                  ["镜头、画面和时长", "文字或双栏视听稿", "子项目，嵌套整理"][i]
                }}</small>
              </div>
            </button>
          </div>
        </div>
      </header>
      <div class="homeScroll">
      <section class="top">
        <template v-if="!page && !hub">
          <TeamStart v-if="!current && teamPreview" />
          <PersonalStart v-else-if="!current && integratedDemo && !team" />
          <div
            v-if="!current && d.welcome && demo && !integratedDemo"
            class="welcome"
          >
            <div class="row">
              <strong>快速开始</strong
              ><button
                class="learn"
                title="工作空间使用说明"
                @click="guide = true"
              >
                <BookOpen />使用说明</button
              ><span class="grow" /><button
                title="关闭引导"
                @click="d.welcome = false"
              >
                <X />
              </button>
            </div>
            <div class="steps">
              <StoryStarter
                v-if="starterProject"
                :key="starterProject.id"
                :project-id="starterProject.id"
                :welcome-name="starterProject.name"
              />
              <button v-else @click="start('项目')">
                <b><Folder /></b>
                <div><small>01　准备</small>创建第一个项目</div>
                <ChevronRight />
              </button>
              <button
                @click="
                  starterProject
                    ? (start('脚本'), (parent = starterProject.id))
                    : start('项目')
                "
              >
                <b><SquarePen /></b>
                <div>
                  <small>02　手动创作</small
                  >{{ starterProject ? "编写脚本" : "先建项目再写脚本" }}
                </div>
                <ChevronRight />
              </button>
              <button
                @click="
                  recentBoard
                    ? router.push('/board/' + recentBoard.id + '?play=1')
                    : (guide = true)
                "
              >
                <b><Film /></b>
                <div>
                  <small>{{
                    recentBoard ? "03　" + recentBoard.name : "03　入门"
                  }}</small
                  >{{ recentBoard ? "预览动态分镜" : "认识工作空间" }}
                </div>
                <ChevronRight />
              </button>
            </div>
          </div>
          <h2 class="row" :class="{ projectHeading9: current && !demo }">
            <component :is="current ? Folder : Clapperboard" />{{
              current?.name ||
              active?.name ||
              (teamPreview ? "团队项目" : "我的工作空间")
            }}<template v-if="current">
              <button
                v-if="editable(current) && !archivedView"
                class="hp-iconBtn"
                title="编辑项目"
                @click="editProject"
              >
                <SquarePen />
              </button>
              <button
                class="hp-iconBtn"
                :title="isStarred(current) ? '取消星标' : '加入星标'"
                :aria-label="isStarred(current) ? '取消星标' : '加入星标'"
                @click="toggleStar(current)"
              >
                <Star :fill="isStarred(current) ? '#e8b34b' : 'none'" :color="isStarred(current) ? '#e8b34b' : 'currentColor'" />
              </button>
              <span v-if="team && collaborators.length" class="hp-avatars" :title="collaborators.map((m) => m.displayName).join('、')">
                <span v-for="m in collaborators.slice(0, 5)" :key="m.id" class="hp-avatar" :title="m.displayName">
                  <img v-if="m.avatar" :src="m.avatar" alt="" /><template v-else>{{ m.displayName[0] }}</template>
                </span>
                <small>{{ collaborators.length }} 人协作</small>
              </span>
              <span class="relative hp-shareWrap" v-if="team">
                <button class="soft hp-shareBtn" :aria-expanded="shareMenu" @click.stop="shareMenu = !shareMenu; moreMenu = false"><Users :size="16" />分享</button>
                <span v-if="shareMenu" class="popup hp-shareMenu" @click.stop>
                  <button @click="shareMenu = false; dialog = '邀请成员'">
                    <Users /><span>邀请编辑<small>邀请队友查看和编辑本项目的分镜与脚本</small></span>
                  </button>
                  <button disabled title="后端暂无项目级公开链接">
                    <FolderOpen /><span>分享项目链接<small>未接通：后端暂无项目级公开链接，不生成假链接；单个文档的客户审阅链接在任务详情里</small></span>
                  </button>
                </span>
              </span>
              <span class="relative" v-if="editable(current) && !archivedView">
                <button class="hp-iconBtn" title="更多" aria-label="项目更多操作" :aria-expanded="moreMenu" @click.stop="moreMenu = !moreMenu; shareMenu = false">···</button>
                <span v-if="moreMenu" class="popup hp-shareMenu" @click.stop>
                  <button @click="moreMenu = false; editProject()"><SquarePen /><span>编辑项目</span></button>
                  <button @click="moreMenu = false; archive(current.id)"><Archive /><span>归档项目</span></button>
                </span>
              </span>
            </template>
          </h2>
          <input
            v-if="current"
            :readonly="archivedView || !editable(current)"
            v-model="current.brief"
            class="brief"
            placeholder="添加项目描述…"
          />
          <StudioHub
            v-if="current && !demo"
            :key="current.id"
            :current="current"
            :readonly="archivedView"
            :projects="[current]"
            view="detail"
            @assistant="projectAssistant = true"
            @open="open"
          />
          <template
            v-if="
              current &&
              projectAssistant &&
              !demo &&
              rights(current).edit &&
              !current.archived
            "
          >
            <PersonalStart :key="current.id" :project-id="current.id" />
            <details style="margin-bottom: 12px">
              <summary style="cursor: pointer">
                从已有脚本创作或自定义参数
              </summary>
              <StoryStarter :project-id="current.id" />
            </details>
          </template>
          <div class="row filters">
            <button
              v-for="(t, i) in types"
              :class="{ on: tab === i }"
              @click="tab = i"
            >
              {{ t
              }}<small>{{
                i ? docs.filter((a) => a.type === t).length : docs.length
              }}</small>
            </button>
            <div class="grow" />
            <div class="row switch">
              <button
                v-for="(v, i) in views"
                v-show="collaborative || i !== 1"
                :title="v"
                :class="{ active: displayView === i }"
                @click="d.view = i"
              >
                <component :is="[LayoutGrid, Columns3, List][i]" /><span>{{
                  v
                }}</span>
              </button>
            </div>
            <span class="relative soft sort" title="排序"
              ><ArrowUpDown /><DesignSelect label="排序" align="right" :model-value="d.sort" @change="d.sort = Number($event)"
                :options="['最近更新', '最早更新', '标题'].map((o, i) => ({ value: i, label: o }))" /></span
            >
          </div>
        </template>
      </section>
      <section class="contents">
        <TeamInbox
          v-if="active"
          :key="active.id"
          :show="page === 2"
          :docs="d.docs"
          @count="unreadCount = $event"
        />
        <StudioHub
          v-if="hub"
          :view="hubView"
          :projects="activeProjects"
          @create="start"
          @open="open"
        />
        <template v-else-if="page === 2"></template
        ><template v-else-if="!page || page === 4"
          ><h1 v-if="page === 4">归档</h1>
          <p v-if="page === 4 && !projects.length">暂无已归档项目</p>
          <div v-if="!current || projects.length" class="row muted">
            <ChevronDown /><Folder />{{
              page ? "已归档" : current ? "子项目" : "项目"
            }}　{{ activeProjects.length }} <span class="grow" /><DesignSelect
              v-if="projects.length > 1"
              label="项目排序" align="right" v-model="folderOrder"
              :options="[{ value: '最近更新', label: '最近更新' }, { value: '名称', label: '名称' }]"
            />
          </div>
          <div v-if="!current || projects.length" class="folders">
            <article
              v-for="p in projects"
              :key="p.id"
              style="display: flex; flex-direction: column; gap: 6px"
            >
              <button style="flex: 1" @click="router.push('/project/' + p.id)">
                <img
                  :alt="p.name"
                  v-if="thumb(p.id)"
                  :src="src(thumb(p.id))"
                /><b v-else><Folder /></b>
                <div>
                  {{ isStarred(p) ? "★ " : "" }}{{ p.name
                  }}<small>{{
                    page
                      ? "已归档 · 点击查看（只读）"
                      : (activityByFolder.get(p.id)?.count || 0) +
                        " 项 · " +
                        ago(activityByFolder.get(p.id)?.time ?? p.time) +
                        "更新"
                  }}</small>
                </div>
              </button>
              <div v-if="page === 4 && editable(p)" class="row">
                <button @click="archive(p.id)">恢复项目</button>
                <button @click="removeProjectById(p.id)">删除项目</button>
              </div>
            </article>
            <button
              v-if="!page && !current && manager && !d.projects.length"
              class="addFolder"
              @click="dialog = '邀请成员'"
            >
              <b><Users /></b>邀请成员
            </button>
          </div>
          <p
            v-if="
              !demo &&
              !page &&
              current &&
              !docs.length &&
              !query &&
              rights(current).edit &&
              !projectAssistant
            "
            class="muted"
          >
            用「绘镜助手」从想法生成脚本和分镜，或点「新建」手动编写。
          </p>
          <div v-if="!page" :class="['docs', 'view' + displayView]">
            <button
              v-if="demo && !displayView && (!current || rights(current).edit)"
              class="newDoc"
              @click.stop="menu = true"
            >
              <b><Plus /></b>新建
            </button>
            <div v-if="displayView === 2" class="listHead">
              <span>名称</span><span>类型</span><span>状态</span
              ><span>更新时间</span><span v-if="collaborative">评论</span>
            </div>
            <p v-if="boardNotice" class="boardNotice" role="status">{{ boardNotice }}</p>
            <section
              v-for="s in displayView === 1 ? statuses : ['']"
              :class="[s ? 'lane' : 'pass', { over: s && boardDragOver === s }]"
              :data-board-lane="s || undefined"
            >
              <strong v-if="s" class="row"
                ><i :class="'dot c' + statuses.indexOf(s)" />{{ s }}　{{
                  visible.filter((a) => a.status === s).length
                }}</strong
              >
              <article
                v-for="a in visible.filter((a) => !s || a.status === s)"
                :key="a.id"
                :class="{ laneCard: displayView === 1, dragging: boardDragId === a.id }"
                :tabindex="displayView === 1 ? 0 : undefined"
                :aria-label="displayView === 1 ? a.name + '，' + a.status + '，左右键改状态' : undefined"
                @pointerdown="onBoardPointerDown($event, a)"
                @click="onBoardClick(a)"
                @keydown="onBoardKey($event, a)"
              >
                <div class="cover">
                  <img draggable="false"
                    :alt="a.name"
                    v-if="cover(a)"
                    :src="src(cover(a))"
                  /><template v-else-if="a.type === '脚本'"
                    ><strong>{{ a.name }}</strong>
                    <p>{{ a.body || a.visual || "空白脚本" }}</p></template
                  ><PanelsTopLeft v-else />
                </div>
                <strong>{{ a.name }}</strong
                ><small
                  ><component
                    :is="a.type === '分镜' ? PanelsTopLeft : FileText"
                  />{{ a.type
                  }}<span v-if="displayView !== 2">{{
                    d.projects.find((p) => p.id === a.parent)?.name
                  }}</span></small
                ><small class="time"><Clock3 />{{ ago(a.time) }}更新</small
                ><small v-if="collaborative" class="comments"
                  ><MessageCircle />{{ count(a) }} 条评论</small
                ><DesignSelect
                  pill align="right"
                  :label="a.name + ' 状态'"
                  :model-value="a.status"
                  :disabled="
                    !rights(projectOf(a.parent)).edit &&
                    !rights(projectOf(a.parent)).approve
                  "
                  :options="availableStatuses(a.status).map((v) => ({ value: v, label: v, dot: statusTone[v]?.dot, toneBg: statusTone[v]?.bg, toneColor: statusTone[v]?.color, disabled: !maySetStatus(projectOf(a.parent), v) }))"
                  @change="a.status = String($event); store.touch(a, '更新状态')"
                />
              </article>
            </section>
          </div></template
        >
        <TeamStart v-else-if="page === 3 && teamPreview" members />
        <TeamManage v-else-if="page === 3 && active && team" />
        <section v-else-if="page === 3">
          <h1>团队管理</h1>
          <p>团队管理仅在团队空间可用，个人空间没有团队功能。请切换到团队空间后再打开。</p>
        </section>
        <section v-else-if="page === 1">
          <h1>素材库</h1>
          <Library />
        </section>
        <template v-else
          ><p
            v-for="line in page === 2
              ? d.logs
              : ['我 · 工作空间所有者', ...d.members]"
          >
            {{ line }}
          </p>
          <small v-if="page === 2 && !d.logs.length">暂无动态</small></template
        >
      </section>
      </div>
      <div v-if="boardGhost" class="boardGhost" :style="{ left: boardGhost.x + 'px', top: boardGhost.y + 'px', width: boardGhost.w + 'px' }">{{ boardGhost.name }}</div>
    </main>
    <div
      v-if="modal || guide"
      class="veil"
      :class="{ createPage9: !demo && modal.endsWith('项目') }"
      @click.self="
        modal = '';
        guide = false;
      "
    >
      <form
        style="max-height: 94dvh; overflow: auto"
        class="dialog"
        :class="{ project9: !demo && modal.endsWith('项目') }"
        v-if="modal"
        @submit.prevent="create"
      >
        <button
          v-if="!demo && modal.endsWith('项目')"
          type="button"
          class="back9"
          @click="modal = ''"
        >
          <ChevronLeft />返回
        </button>
        <h2>{{ modal === "编辑项目" ? modal : "新建" + modal }}</h2>
        <p v-if="!demo && modal.endsWith('项目')" class="formContext9">
          保存到{{ active?.name }} · {{ team ? "与项目成员协作" : "个人创作" }}
        </p>
        <input
          autofocus
          required
          maxlength="255"
          :placeholder="modal === '项目' ? '项目名称' : '输入名称'"
          v-model="name"
        />
        <template v-if="modal === '项目' && active">
          <label>所属工作空间<input readonly :value="active.name" /></label>
          <label v-if="team"
            >项目负责人<DesignSelect label="项目负责人" v-model="leader" placeholder="选择负责人"
              :options="roster.filter((m) => manager || m.id === user?.id).map((m) => ({ value: m.id, label: m.displayName }))" /></label
          >
          <label v-if="manager && roster.length > 1"
            >可编辑成员 · 可多选<DesignSelect multiple label="可编辑成员" v-model="participants" placeholder="未选择成员"
              :options="roster.map((m) => ({ value: m.id, label: m.displayName }))" /></label
          >
          <div class="methods9">
            <button
              type="button"
              v-for="m in ['从想法开始', '导入脚本', '空白分镜']"
              :class="{ chosen: method === m }"
              @click="method = m"
            >
              {{ m }}
            </button>
          </div>
          <label v-if="method === '导入脚本'"
            >脚本正文<textarea
              required
              v-model="scriptBody"
              placeholder="粘贴已有脚本，创建后可在脚本编辑器中继续拆分镜头"
            />
          </label>
          <label v-else
            >项目描述<textarea
              v-model.trim="description"
              placeholder="写下你的想法，稍后可交给绘镜助手"
            />
          </label>
        </template>
        <label v-if="modal.endsWith('项目')">位置
          <DesignSelect v-model="parent" label="项目位置"
            :options="[{ value: '', label: (active?.name || '工作空间') + '（顶层）' }, ...tree().map((p) => ({ value: p.id, label: '　'.repeat(p.level) + p.name, disabled: modal === '编辑项目' && ancestors(p.id).some((a) => a.id === current?.id) }))]" />
          <small>选已有项目即建为它的子项目；子项目后端 parent 字段真实保存。</small>
        </label>
        <!-- 10.2：平台/时长/截止/封面收进「更多设置」，新建项目默认只需填名称；时长留空按 30 秒 -->
        <template v-if="!demo && modal.endsWith('项目')">
          <details class="more9" open>
            <summary>更多设置（可选）</summary>
            <div class="fields9">
              <label
                >发布平台<DesignSelect label="发布平台" v-model="projectMeta.platform" placeholder="未指定"
                  :options="[{ value: '', label: '未指定' }, ...['抖音', '小红书', '哔哩哔哩', '视频号'].map((x) => ({ value: x, label: x }))]" /></label
              >
              <label
                >目标时长（秒）<input
                  type="number"
                  min="1"
                  max="600"
                  placeholder="默认 30"
                  v-model.number="projectMeta.seconds"
              /></label>
              <label
                >截止日期<DatePicker
                  v-model="projectMeta.deadline"
                  aria-label="项目截止日期"
                  placeholder="未设置"
              /></label>
            </div>
            <small>备用封面 · 优先展示实际分镜画面</small>
            <div class="covers9">
              <button
                type="button"
                v-for="n in [0, 6, 13, 5, 11, 17]"
                :class="{ chosen: projectMeta.coverPreset === n }"
                @click="
                  projectMeta.coverPreset =
                    projectMeta.coverPreset === n ? undefined : n
                "
              >
                <img :src="'/' + n + '.jpg'" :alt="'封面' + n" />
              </button>
            </div>
          </details>
        </template>
        <label v-if="!modal.endsWith('项目')"
          >所在位置<DesignSelect label="所在位置" v-model="parent"
            :options="d.projects.filter((p) => (rights(p).edit || (modal === '编辑项目' && current?.parent === p.id)) && !ancestors(p.id).some((q) => q.archived || (modal === '编辑项目' && q.id === current?.id))).map((p) => ({ value: p.id, label: ancestors(p.id).map((a) => a.name).join(' / ') }))" /></label
        >
        <div class="row">
          <button
            v-if="modal === '编辑项目' && current && editable(current)"
            type="button"
            @click="removeProject()"
          >
            删除项目
          </button>
          <button type="button" @click="modal = ''">取消</button
          ><button
            class="black"
            :disabled="
              (modal === '项目' &&
                method === '导入脚本' &&
                !scriptBody.trim()) ||
              !name.trim() ||
              (!parent && !modal.endsWith('项目'))
            "
          >
            {{ modal === "编辑项目" ? "保存" : "创建" + modal }}
          </button>
        </div>
      </form>
      <div v-else class="dialog">
        <h2>认识工作空间</h2>
        <p>用项目整理脚本和分镜。在脚本中每行写一个镜头，再点「转为分镜」。</p>
        <p>
          双击分镜画面可以聚焦编辑，切换到动态分镜即可试播。修改会自动保存。
        </p>
        <button class="black" @click="guide = false">知道了</button>
      </div>
    </div>
  </div>
  <TaskHub />
</template>

<style>
/* 2026-12-27 首页重构：侧栏星标/项目树 + 项目页头像分享（Google 六技能见 StudioHub 头注释） */
.hp-side{overflow-y:auto;max-height:46vh;padding:10px 4px;border-top:1px solid #e4e4df;margin-top:10px}
.hp-group{display:flex;align-items:center;gap:6px;background:transparent;border:none;color:#5f5f58;font-size:12px;font-weight:700;letter-spacing:.06em;padding:8px;min-height:36px}
.hp-group svg{width:14px;height:14px;transition:transform .2s cubic-bezier(.22,1,.36,1)}
.hp-groupRow{display:flex;align-items:center;justify-content:space-between}
.hpClosed{transform:rotate(-90deg)}
.hp-row{display:flex;align-items:center;gap:2px;border-radius:9px;padding-right:4px}
.hp-row:hover{background:#f0f0ea}
.hp-row.hpOn{background:#edf2ff}
.hp-name{flex:1;display:flex;align-items:center;gap:8px;background:transparent;border:none;color:#242423;font-size:14px;padding:8px 6px;min-height:38px;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hp-name svg{width:16px;height:16px;flex:none;color:#8a7a52}
.hp-mini{background:transparent;border:none;color:#5f5f58;padding:6px;border-radius:7px;min-width:30px;min-height:30px;display:grid;place-items:center}
.hp-mini:hover{background:#e4e4df;color:#242423}
.hp-dot{width:30px;flex:none}
.hp-empty{color:#8a8a82;font-size:12px;padding:2px 10px 8px;margin:0}
.hp-avatars{display:inline-flex;align-items:center;gap:6px;margin-left:8px}
.hp-avatar{width:28px;height:28px;border-radius:50%;background:#edf2ff;color:#315bdb;display:grid;place-items:center;font-size:12px;font-weight:700;border:2px solid #fff;margin-left:-8px;overflow:hidden}
.hp-avatar:first-child{margin-left:0}
.hp-avatar img{width:100%;height:100%;object-fit:cover}
.hp-avatars small{color:#5f5f58;font-size:12px}
.hp-shareMenu{min-width:290px;text-align:left}
.hp-shareMenu button{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;color:#242423}
.hp-shareMenu button small{display:block;color:#5f5f58;margin-top:3px;line-height:1.45}
.hp-shareMenu button:disabled{opacity:.65;cursor:not-allowed}
@media(prefers-reduced-motion:reduce){.hp-group svg{transition:none}}
/* 2026-12-27 v3 视觉：对齐验收原型（Google 六技能：gemini-frontend-design 主设计/DESIGN.md ds token/Atmospheric Glass 浅色玻璃/modern-web-guidance mask fade+reduced-motion/a11y 焦点环触控≥36px按钮色写死/Responsive 双尺寸） */
.hp-name{min-width:0}.hp-name span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.homeLayout .projectHeading9{font-size:28px;line-height:1.3;align-items:center;gap:8px}
.homeLayout .projectHeading9 .hp-iconBtn{width:36px;height:36px;min-width:36px;padding:0;display:grid;place-items:center;border-radius:10px;background:transparent;border:none;color:#5f5f58;font-size:15px}
.homeLayout .projectHeading9 .hp-iconBtn:hover{background:#f0f0ea;color:#242423}
.homeLayout .projectHeading9 .hp-iconBtn svg{width:18px;height:18px}
.homeLayout .projectHeading9 .hp-shareBtn{height:40px;padding:0 16px;display:inline-flex;align-items:center;gap:7px;font-size:15px;font-weight:600;color:#242423;background:rgba(255,255,255,.72);border:1px solid #e4e4df;border-radius:12px;backdrop-filter:blur(10px)}
.homeLayout .projectHeading9 .hp-shareBtn:hover{background:#fff}
.homeLayout .projectHeading9 .hp-avatars{margin-left:4px}
.homeLayout .contents,.homeLayout .top{padding-left:32px;padding-right:32px}
.homeLayout .docs{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
.homeLayout .docs article{border-radius:16px;padding:0 16px 16px;transition:transform .22s cubic-bezier(.22,1,.36,1),box-shadow .22s cubic-bezier(.22,1,.36,1)}
.homeLayout .docs article:hover{transform:translateY(-3px);box-shadow:0 12px 28px rgba(36,36,35,.10)}
.homeLayout .docs .cover{width:calc(100% + 32px);margin:0 -16px 10px;aspect-ratio:16/9}
.homeLayout .docs article>strong{font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.homeLayout .docs article>small{display:flex;align-items:center;gap:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#5f5f58;font-size:13px}
.homeLayout .docs article>small svg{width:14px;height:14px;flex:none}
.homeLayout .docs article>small span{overflow:hidden;text-overflow:ellipsis}
.homeLayout .docs article select{font-size:12px;padding:4px 10px;border-radius:999px;color:#242423}
.homeLayout .folders{gap:16px}.homeLayout .folders button{width:260px;border-radius:14px;padding:8px}
.filters{margin-top:20px}
@media(max-width:680px){.homeLayout .contents,.homeLayout .top{padding-left:16px;padding-right:16px}.homeLayout .docs.view0{grid-template-columns:1fr}.homeLayout .docs article>small span{display:inline}}
@media(prefers-reduced-motion:reduce){.docs article{transition:none}.homeLayout .docs article:hover{transform:none}}

/* 2026-12-27 首页修复：菜单字号颜色写死，不继承标题 28px（Julian 实机批评后逐项排查）
   Google 六技能：gemini-frontend-design 对齐原型菜单层级/DESIGN.md ds token/Atmospheric Glass 白玻璃菜单/
   modern-web-guidance reduced-motion/a11y 焦点环触控≥36px字号颜色写死/Responsive 双尺寸 */
.hp-add{opacity:0}.hp-row:hover .hp-add,.hp-add:focus-visible{opacity:1}
.hp-shareMenu,.hp-newMenu{font-size:15px;color:#242423;background:#fff;border:1px solid #e4e4df;border-radius:14px;padding:6px;box-shadow:0 12px 32px rgba(36,36,35,.14)}
.hp-shareMenu button,.hp-newMenu button{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;background:transparent;border:none;border-radius:10px;padding:10px 12px;font-size:15px;line-height:1.4;font-weight:500;color:#242423;min-height:40px;white-space:normal}
.hp-shareMenu button:hover,.hp-newMenu button:hover{background:#f0f0ea}
.hp-shareMenu button svg,.hp-newMenu button svg{width:18px;height:18px;flex:none;margin-top:2px;color:#5f5f58}
.hp-shareMenu button small,.hp-newMenu button small{display:block;font-size:13px;line-height:1.45;font-weight:400;color:#5f5f58;margin-top:3px}
.hp-shareMenu button:disabled{opacity:.65;cursor:not-allowed;color:#242423}
.homeLayout .top .soft,.homeLayout .top .black{font-size:15px}
.homeLayout .top .soft{color:#242423}
.homeLayout .top .black{color:#fff}
.homeLayout .crumb,.homeLayout .crumb a,.homeLayout .crumb strong{font-size:13px;color:#5f5f58}
.homeLayout .crumb strong{color:#242423}
.homeLayout .brief{font-size:15px;color:#5f5f58}
.homeLayout .navItem{font-size:15px;color:#242423}
.hp-group{font-size:12px;color:#5f5f58}.hp-name{font-size:14px;color:#242423}.hp-empty{font-size:12px;color:#8a8a82}
.dialog{font-size:15px;color:#242423;background:#fff}
.dialog h2{font-size:20px;color:#242423}
.dialog label{font-size:14px;color:#242423}
.dialog input,.dialog select,.dialog textarea{font-size:15px;color:#242423;background:#fff}
.dialog small{font-size:13px;color:#5f5f58}
.dialog button{font-size:15px;color:#242423}
.dialog button.black{color:#fff}
.dialog .design-select{display:flex;width:100%}
.dialog .design-select-button{flex:1;justify-content:space-between;min-height:44px;font-size:15px;color:#242423;background:#fff}
.dialog .design-select-menu{width:100%}
.dialog .methods9 button{font-size:14px;color:#242423}
.dialog .back9{font-size:14px;color:#5f5f58}
@media(prefers-reduced-motion:reduce){.hp-shareMenu,.hp-newMenu{transition:none}}


/* 2026-12-27 首页美感 v4（Julian 验收原型后同步）：浅渐变玻璃氛围+侧栏/顶栏对齐
   Google 六技能：gemini-frontend-design 三段层级/DESIGN.md ds token/Atmospheric Glass 三色浅渐变+半透明白玻璃/
   modern-web-guidance backdrop-filter+reduced-motion/a11y 焦点环字号颜色写死菜单15/13/Responsive 双尺寸 */
.homeLayout{background:radial-gradient(760px 380px at 8% -6%,rgba(49,91,219,.14),transparent 65%),radial-gradient(620px 340px at 98% 2%,rgba(96,168,116,.14),transparent 65%),radial-gradient(520px 300px at 55% 110%,rgba(232,179,75,.10),transparent 65%),linear-gradient(160deg,#f3f6fc,#f6f6f1 55%,#f0f4ed)}
.homeLayout .nav{background:rgba(255,255,255,.52);backdrop-filter:blur(16px)}
.homeLayout .top .soft,.homeLayout .top .black{height:40px;border-radius:12px;font-size:15px}
.homeLayout .top .soft{color:#242423;background:rgba(255,255,255,.85);border:1px solid #e6e4d9}
.homeLayout .top .black{color:#fff;background:#242423}
.hp-row{border-radius:10px;min-height:38px}
.hp-row:hover{background:rgba(255,255,255,.85)}
.hp-row.hpOn{background:#edf2ff}
.hp-name{font-size:15px;color:#3c3c38}
.hp-row.hpOn .hp-name{color:#315bdb;font-weight:600}
.hp-group{font-size:13px;color:#5f5f58;letter-spacing:.05em}
.homeLayout .docs article{border-radius:18px;box-shadow:0 4px 18px rgba(36,36,35,.06)}
.homeLayout .docs article:hover{transform:translateY(-4px);box-shadow:0 16px 34px rgba(36,36,35,.13)}
@media(prefers-reduced-motion:reduce){.homeLayout .docs article{transition:none}.homeLayout .docs article:hover{transform:none}}

/* 项目页看板拖拽修复：跟手幽灵/列高亮/字号颜色写死；2026-12-27 选区修复：此前整段 CSS 在 style 块之后从未生效，拖动选文字（Julian 截图）。Google 六技能：gemini-frontend-design 对齐团队管理卡/DESIGN.md ds token/Atmospheric Glass 白玻璃幽灵/modern-web-guidance user-select+reduced-motion/a11y 焦点环/Responsive 双尺寸 */
.docs.view1 .lane.over{border-color:#315bdb;background:#edf2ff;box-shadow:inset 0 0 0 1px #315bdb}
.docs.view1 article.laneCard{cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
.docs.view1 article.laneCard *{user-select:none;-webkit-user-select:none}
.docs.view1 article.laneCard img{-webkit-user-drag:none;pointer-events:none}
.docs.view1 article.laneCard:active{cursor:grabbing}
.docs.view1 article.dragging{opacity:.35}
.docs.view1 article.laneCard:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.boardGhost{position:fixed;z-index:60;pointer-events:none;user-select:none;-webkit-user-select:none;background:#fff;border:1px solid #315bdb;border-radius:12px;padding:12px 14px;font-size:14px;font-weight:600;color:#242423;box-shadow:0 16px 36px rgba(36,36,35,.22);transform:rotate(1.5deg)}
.boardNotice{background:#fbe3e0;color:#8c2b21;border-radius:11px;padding:10px 14px;font-size:14px}
@media(prefers-reduced-motion:reduce){.boardGhost{transform:none}}

/* 2026-12-28 首页保存胶囊固定常驻（Julian 纠正只异常出现/不固定）：顶栏行抽出滚动区，
   与编辑页顶栏同一 SaveStatusPill 三态常显，内容在 .homeScroll 滚动、胶囊不消失。
   Google 六技能：gemini-frontend-design 顶栏层级与编辑页对齐/DESIGN.md 字号颜色写死
   15px 按钮·12px 胶囊（组件内）/Atmospheric Glass 半透明白玻璃顶栏 blur(14px)/
   modern-web-guidance flex 固定头+独立滚动区（不用 fixed 浮层遮挡）/a11y 焦点与
   aria-live 沿用组件、按钮色写死防黑块/Responsive 1366 顶栏 80px·390 顶栏 66px
   胶囊 max-width 钳制省略号不溢出。 */
.homeLayout .space{display:flex;flex-direction:column;overflow:hidden}
.homeLayout .homeTopBar{flex:none;min-height:80px;padding:0 32px;gap:16px;position:relative;z-index:30;background:rgba(250,250,247,.66);-webkit-backdrop-filter:blur(14px) saturate(1.3);backdrop-filter:blur(14px) saturate(1.3);border-bottom:1px solid rgba(228,228,223,.72)}
.homeLayout .homeScroll{flex:1;min-height:0;overflow:auto}
.homeLayout .homeTopBar .crumb{min-width:0}
.homeLayout .homeTopBar .savePill{max-width:min(340px,38vw)}
.homeLayout .homeTopBar .soft,.homeLayout .homeTopBar .black{height:40px;border-radius:12px;font-size:15px;flex:none}
.homeLayout .homeTopBar .soft{color:#242423;background:rgba(255,255,255,.85);border:1px solid #e6e4d9}
.homeLayout .homeTopBar .soft[title="搜索"]{color:#656971;background:transparent;border:none;gap:10px}
.homeLayout .homeTopBar .black{color:#fff;background:#242423}
.homeLayout .homeTopBar kbd{font:inherit;font-size:12px;border:1px solid #deded9;padding:1px 6px;border-radius:6px}
@media(max-width:760px){.homeLayout .homeTopBar{min-height:66px;padding:0 16px;gap:8px}.homeLayout .homeTopBar .savePill{max-width:36vw}.homeLayout .homeTopBar .black{font-size:13px;padding:9px}.homeLayout .homeTopBar .soft[title="搜索"] :is(span,kbd){display:none}.homeLayout .homeTopBar:has(.search) .crumb{display:none}}
</style>
