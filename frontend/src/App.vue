<script setup lang="ts">
import { collaborative, availableStatuses } from "./api/creationMode";
import StudioHub from "./components/workspace/StudioHub.vue";
import {Star,CheckCircle2} from "lucide-vue-next";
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
import { project, documentOf, statuses, blank, type Doc } from "./service";
import ScriptView from "./components/workspace/Script.vue";
import TeamInbox from "./TeamInbox.vue";
const unreadCount = ref(0);
import Board from "./Board.vue";
import { demo } from "./api/client";
import { status, failed, schedule, pending } from "./api/workspace";
import { isStarred, toggleStar } from "./api/stars";
import AccountPanel from "./AccountPanel.vue";
import { user } from "./api/auth";
import SpaceTools from "./SpaceTools.vue";
import TeamMembers from "./TeamMembers.vue";
import {
  active,
  team,
  manager,
  roster,
  dialog,
  outdated,
  canLeave,
} from "./api/spaces";
import { ChevronLeft } from "lucide-vue-next"
import { useProjectCards, coverFallback } from "./components/workspace/projectCards"
import "./home.css"
import PersonalStart from "./components/workspace/PersonalStart.vue";
import TeamStart from "./components/workspace/TeamStart.vue";
const integratedDemo = demo && import.meta.env.VITE_STUDIO_6B === "1";
const teamPreview = integratedDemo && import.meta.env.VITE_TEAM_PREVIEW === "1";
const participants = ref<string[]>([]);
const description = ref(""),
  leader = ref("");
import ProjectAccess from "./ProjectAccess.vue";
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
const modelCenter=ref(false);
const accountOpen = ref(false);
const store = useStudio(),
  d = store.d,
  route = useRoute(),
  router = useRouter();
const displayView = computed(() => !collaborative.value && d.view === 1 ? 0 : d.view);
const nav = computed(() => [
    "首页",
    "素材",
    "通知",
    team.value || teamPreview ? "团队成员" : "收到的邀请",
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
const hubView=computed(()=>{const v=String(route.query.view||"home");return ["list","stars","documents"].includes(v)||(v==="tasks"&&team.value)?v:"home"})
const hub=computed(()=>!demo&&!page.value&&!current.value&&!query.value&&hubView.value!=="documents")
const homeLayout = computed(() => !demo && !doc.value && !page.value)
const overviewLayout = computed(() => !demo && !doc.value && !page.value)
const activeProjects = computed(() => d.projects.filter(p => !ancestors(p.id).some(a => a.archived)))
const recent = useProjectCards(() => homeLayout.value ? activeProjects.value : [])
const searchField = ref<HTMLInputElement>()
function toggleSearch() {
  search.value = !search.value
  query.value = ""
  if (search.value) nextTick(() => searchField.value?.focus())
}
function shortcut(e: KeyboardEvent) {
  if (!homeLayout.value || current.value || dialog.value) return
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault()
    if (!search.value) toggleSearch()
    else searchField.value?.focus()
  }
}
onMounted(() => window.addEventListener("keydown", shortcut))
onUnmounted(() => window.removeEventListener("keydown", shortcut))
const projectMeta=ref({platform:"",seconds:30 as number|"",deadline:"",coverPreset:undefined as number|undefined})
const method=ref("从想法开始"), scriptBody=ref("")
function showHub(view:string){drawer.value=false;query.value="";router.push({path:"/0",query:{view}})}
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
const activityByFolder = computed(() => {
  const map = new Map<string, {count:number, time:number}>();
  for (const doc of d.docs) {
    const path = ancestors(doc.parent);
    if (path.some(folder => folder.archived)) continue;
    for (const folder of path) {
      const item = map.get(folder.id) || {count:0, time:folder.time};
      item.count++;
      item.time = Math.max(item.time, doc.time);
      map.set(folder.id,item);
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
    .sort((a, b) => Number(isStarred(b)) - Number(isStarred(a)) ||
      (folderOrder.value === "名称" ? a.name.localeCompare(b.name,"zh") :
        (activityByFolder.value.get(b.id)?.time ?? b.time) - (activityByFolder.value.get(a.id)?.time ?? a.time))),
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
const editableBoards = computed(
  () =>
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
function start(t: string) {
  menu.value = false;
  projectMeta.value={platform:"抖音",seconds:30,deadline:"",coverPreset:undefined}
  method.value="从想法开始";scriptBody.value=""
  participants.value = [];
  leader.value = user.value?.id || "";
  description.value = "";
  modal.value = t;
  name.value = "";
  parent.value = t === "项目" ? "" : current.value?.id || children().find((p) => rights(p).edit)?.id || "";
}
function editProject() {
  if (!current.value) return;
  const a=current.value
  projectMeta.value={platform:a.platform||"",seconds:a.seconds??"",deadline:a.deadline||"",coverPreset:a.coverPreset}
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
    Object.assign(current.value, { ...projectMeta.value,
      platform:projectMeta.value.platform||undefined,seconds:projectMeta.value.seconds||undefined,
      deadline:projectMeta.value.deadline||undefined,
      name: name.value.trim(),
      parent: parent.value,
      time: Date.now(),
    });
    store.log("更新项目 · " + name.value);
    modal.value = "";
    return;
  }
  if (!name.value.trim()) return;
  if (parent.value && !rights(projectOf(parent.value)).edit) return;
  if (modal.value === "项目") {
    const p = project(name.value, parent.value);
    if(!demo && method.value==="导入脚本"&&!scriptBody.value.trim())return
    // 10.2：时长留空按 30 秒，不再强制填写
    if(!demo) Object.assign(p,{...projectMeta.value,seconds:projectMeta.value.seconds||30})
    p.brief = description.value || (method.value==="导入脚本" ? scriptBody.value.trim().replace(/\s+/g," ").slice(0,500) : "");
    p.leaderId = leader.value;
    p.creatorId = user.value?.id || "";
    p.participantIds = [
      ...new Set([p.creatorId, p.leaderId, ...participants.value]),
    ];
    d.projects.unshift(p);
    if(!demo && method.value!=="从想法开始"){
      const script=method.value==="导入脚本"
      const a=documentOf(p.name+(script?" · 脚本":" · 分镜"),p.id,script?"脚本":"分镜",script?[]:[blank()])
      if(script)a.body=scriptBody.value.trim()
      if(team.value)a.assignment={owner:p.leaderId,reviewer:"",due:p.deadline||""}
      d.docs.unshift(a)
    }
    closed.value = [];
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
  }
  store.log("新建" + modal.value + " · " + name.value);
  modal.value = "";
}
import {
  conflict, conflictInfo, recovery, checkRecovery, applyRecovery,
  discardRecovery, workspaceRevision, workspaceId,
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
  downloadCopy("保存冲突本地副本", workspaceId(), workspaceRevision(),
    info ? info.localDocs : d.docs.map((x) => payloadOf(x)));
}
function downloadRecovery(item: (typeof recovery.value)[number]) {
  downloadCopy("本地草稿副本 · " + item.record.docName, workspaceId(),
    item.record.baseRevision, [item.record.payload]);
}
function reloadConflict() {
  if (confirm("重新加载服务器内容？本地修改已保留在本机草稿中，基线变化时只能下载手工提取，不会直接回写。"))
    location.reload();
}
onMounted(() => { if (!demo) void checkRecovery(d, { canEdit: (pid) => rights(projectOf(pid)).edit }); });
function archive(id: string) {
  const p = d.projects.find((a) => a.id === id)!;
  // 10.2：归档/恢复先确认，避免误点把在用项目归档为只读
  if (
    !confirm(
      p.archived
        ? "确定恢复「" + p.name + "」吗？恢复后重新出现在项目列表。"
        : "确定归档「" + p.name + "」吗？归档后项目变为只读，可在「已归档项目」中恢复。",
    )
  )
    return;
  p.archived = !p.archived;
  store.log((p.archived ? "归档" : "恢复") + " · " + p.name);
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
        width: max-content;pointer-events:none;
      "
    >
      保存冲突 · 本地改动尚未提交，服务器内容未被覆盖。
      <button style="color: inherit;pointer-events:auto" @click="showDiff = true">查看差异</button
      ><button style="color: inherit;pointer-events:auto" @click="downloadConflict">
        下载本地副本</button
      ><button style="color: inherit;pointer-events:auto" @click="reloadConflict">
        加载最新版本
      </button>
    </div></Teleport
  >
  <Teleport to="body">
    <div v-if="showDiff && conflict" class="conflict-dialog" role="dialog" aria-label="保存冲突差异">
      <div class="conflict-card">
        <h3>保存冲突 · 差异</h3>
        <p>服务器已更新到 r{{ conflictInfo?.serverRevision }}，你的修改保留在本机。以下按文档与镜头列出不同，确认后再决定下载副本或重新加载。</p>
        <div v-if="!conflictDiff.length">未发现文字差异（可能只有顺序或状态变化）。</div>
        <section v-for="group in conflictDiff" :key="group.name">
          <h4>{{ group.name }}</h4>
          <ul><li v-for="line in group.lines" :key="line">{{ line }}</li></ul>
        </section>
        <div class="row">
          <button @click="downloadConflict">下载本地副本</button>
          <button @click="reloadConflict">加载最新版本</button>
          <button class="black" @click="showDiff = false">继续编辑（不覆盖）</button>
        </div>
      </div>
    </div>
    <div v-if="recovery.length && !conflict" class="recovery-bar" role="status">
      <div v-for="item in recovery" :key="item.record.key" class="recovery-item">
        <span>发现未保存的本地草稿「{{ item.record.docName }}」（{{ new Date(item.record.editedAt).toLocaleString() }}）。{{ item.reason }}。</span>
        <button v-if="item.canApply" @click="applyRecovery(item, d, { canEdit: (pid) => rights(projectOf(pid)).edit })">恢复草稿</button>
        <button @click="downloadRecovery(item)">下载副本</button>
        <button @click="discardRecovery(item)">放弃草稿</button>
      </div>
    </div>
  </Teleport>
  <div class="shell" :class="{ homeLayout }" @click="menu = false">
    <div
      v-if="demo || status"
      class="sync-state"
      :class="{ failed }"
      role="status"
    >
      {{ demo ? "本地演示模式" : status }}
      <button v-if="failed && !conflict" @click="schedule(d, true, false)">
        重试
      </button>
    </div>
    <div v-if="outdated && !message" class="toast refresh-team" role="status">
      <span>{{
        pending ? "团队有更新，请先保留本地修改" : "团队项目或分工已更新"
      }}</span>
      <button :disabled="pending" @click="refreshTeamPage">刷新查看</button>
    </div>
    <ModelCenter v-if="modelCenter" @close="modelCenter=false"/>
    <SpaceTools v-if="active" />
    <AccountPanel
      v-if="accountOpen"
      :pending="pending"
      @close="accountOpen = false"
    />
    <div v-if="message" class="toast" role="status">{{ message }}</div>
    <div class="rail">
      <button class="logo" title="首页" @click="router.push('/0')">
        <Clapperboard /></button
      ><button
        title="工作空间导航"
        @click="doc ? (drawer = !drawer) : (collapsed = !collapsed)"
      >
        <PanelLeft /></button
      ><button v-if="doc" title="通知" @click="router.push('/2')">
        <Inbox /><b v-if="team && unreadCount">{{ unreadCount }}</b>
      </button>
      <div class="grow" />
      <footer aria-label="帮助与本地账户">
        <button v-if="!demo && !(hub && hubView === 'home')" title="AI 设置中心" @click="modelCenter=true">AI</button><button title="帮助" @click="guide = true"><HelpCircle /></button
        ><button class="avatar" @click="accountOpen = !!user">
          <img
            v-if="myAvatar"
            class="avatar"
            style="object-fit: cover"
            :src="myAvatar"
          /><template v-else>{{ user?.displayName[0] || "我" }}</template>
        </button>
      </footer>
    </div>
    <div v-if="drawer" class="veil mobile" @click="drawer = false" />
    <aside
      v-if="(!doc && !collapsed) || drawer"
      class="nav"
      :class="{ drawer }"
    >
      <button v-if="homeLayout" class="brand9" @click="showHub('home')">
        <span><Clapperboard /></span>绘镜
      </button>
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
          <strong :title="active.name">{{ homeLayout && !team ? "个人工作空间" : active.name }}</strong
          ><ChevronDown />
        </button>
        <strong class="grow" v-else>{{ teamPreview ? '海岸线工作室' : '我的工作空间' }}</strong>
        <button
          title="收起"
          @click="
            collapsed = !homeLayout || !drawer;
            drawer = false;
          "
        >
          <ChevronsLeft />
        </button>
      </div>
      <button
        v-for="(n, i) in nav"
        v-show="i === 0 || (!homeLayout && (i === 1 || (i === 3 && collaborative) || (i === 2 && active)))" class="navItem"
        :class="{ active: !current && page === i && (i!==0||hubView==='home') }"
        @click="
          i === 3 && !team && active
            ? (dialog = '收到的邀请')
            : router.push('/' + i);
          drawer = false;
        "
      >
        <component :is="icons[i]" />{{ n
        }}<b v-if="i === 2 && team && unreadCount">{{ unreadCount }}</b>
      </button>
      <template v-if="!demo">
        <button class="navItem" aria-label="全部项目" :class="{active:hub&&hubView==='list'}" @click="showHub('list')"><Folder/>全部项目<small v-if="homeLayout">{{ activeProjects.length }}</small></button>
        <button class="navItem" :class="{active:hub&&hubView==='stars'}" @click="showHub('stars')"><Star/>星标项目</button>
        <button v-if="team" class="navItem" :class="{active:hub&&hubView==='tasks'}" @click="showHub('tasks')"><CheckCircle2/>任务分工</button>
        <button class="navItem" :class="{active:hubView==='documents'}" @click="showHub('documents')"><FileText/>全部文档</button>
      </template>
      <hr />
      <template v-if="homeLayout">
        <div class="muted recentLabel" v-if="recent.length">最近项目</div>
        <button class="recentLink" v-for="c in recent.slice(0,4)" :key="c.p.id"
          @click="router.push('/project/'+c.p.id); drawer=false">
          <img v-if="c.image" :src="c.image" alt="" @error="coverFallback($event,c.p)" />
          <Folder v-else />
          <span>{{ c.p.name }}</span>
        </button>
        <div class="grow" />
        <div class="row quickLinks">
          <button title="素材" @click="router.push('/1')"><Images /></button>
          <button title="通知" @click="router.push('/2')"><Activity /><b v-if="unreadCount">{{ unreadCount }}</b></button>
          <button v-if="collaborative" :title="nav[3]" @click="team ? router.push('/3') : dialog='收到的邀请'"><Users /></button>
          <button title="已归档项目" @click="router.push('/4')"><Archive /></button>
          <button title="AI 设置" @click="modelCenter=true">AI</button>
          <Transfer />
          <button title="帮助" @click="guide=true"><HelpCircle /></button>
        </div>
        <button class="profile9" @click="accountOpen=!!user">
          <img v-if="myAvatar" class="avatar" :src="myAvatar" alt="" />
          <span v-else class="avatar">{{ user?.displayName[0] || '我' }}</span>
          {{ user?.displayName }}
        </button>
      </template>
      <template v-else>
      <div class="row muted">
        项目 <span class="grow" /><button title="已归档项目" @click="router.push('/4')"><Archive /></button><button v-if="current || page"
          title="新建项目"
          @click="start('项目')"
        >
          <Plus />
        </button>
      </div>
      <div
        v-for="p in tree()"
        :class="['row', 'branch', { active: current?.id === p.id }]"
        :style="{ paddingLeft: p.level * 16 + 'px' }"
      >
        <button
          @click="
            closed = closed.includes(p.id)
              ? closed.filter((id) => id !== p.id)
              : closed.concat(p.id)
          "
          :aria-label="
            p.name + (closed.includes(p.id) ? ' 展开项目' : ' 收起项目')
          "
          v-if="children(p.id).length"
        >
          <ChevronDown
            v-if="children(p.id).length"
            :style="{
              transform: closed.includes(p.id) ? 'rotate(-90deg)' : '',
            }"
          />
        </button>
        <button
          class="grow"
          @click="
            router.push('/project/' + p.id);
            drawer = false;
          "
        >
          <FolderOpen v-if="current?.id === p.id" /><Folder v-else /><span>{{
            p.name
          }}</span>
        </button>
      </div>
      </template>
    </aside>
    <div v-if="store.error" class="error">{{ store.error }}</div>
    <TeamInbox
      v-if="doc && team"
      :key="active?.id"
      :show="false"
      :docs="d.docs"
      @count="unreadCount = $event"
    />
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
      <section class="top">
        <div class="row">
          <button class="mobile" @click="drawer = true"><PanelLeft /></button>
          <div v-if="homeLayout && !current" class="grow crumb">
            <router-link to="/0">{{ team ? active?.name : "个人工作空间" }}</router-link>
            <ChevronRight />
            <strong>{{ query ? "搜索结果" : ({list:"全部项目",stars:"星标项目",tasks:"任务分工",documents:"全部文档"}[hubView] || "首页") }}</strong>
          </div>
          <div v-else class="grow crumb">
            <router-link to="/0">{{
              current ? active?.name || "我的工作空间" : hub||hubView==="documents"&&!page ? (active?.name||"我的工作空间")+" / "+({list:"全部项目",stars:"星标项目",tasks:"任务分工",documents:"全部文档"}[hubView]||"首页") : nav[page]
            }}</router-link
            ><router-link
              v-for="p in ancestors(current?.id)"
              :to="'/project/' + p.id"
              >　/　{{ p.name }}</router-link
            >
          </div>
          <input
            ref="searchField"
            v-if="search"
            @keydown.esc="toggleSearch"
            class="search"
            placeholder="搜索项目和文档"
            v-model="query"
          />
          <button
            v-if="!page"
            title="搜索"
            class="soft"
            @click="toggleSearch"
          >
            <Search /><template v-if="homeLayout && !search"><span>搜索项目</span><kbd>⌘ K</kbd></template>
          </button>
          <button v-if="current && rights(current).edit && !current.archived && !demo" class="soft"
            :aria-expanded="projectAssistant" @click="projectAssistant = !projectAssistant">
            {{ projectAssistant ? '收起助手' : '绘镜助手' }}
          </button>
          <StoryStarter
            :key="current?.id"
            v-if="demo && current && rights(current).edit && !current.archived"
            :project-id="current.id"
          />
          <Transfer v-if="!page && !homeLayout" :parent="current?.id" />
          <div
            v-if="!page && (!current || rights(current).edit)"
            class="relative"
          >
            <button class="black" @click.stop="current ? menu = !menu : start('项目')">
              <Plus /> {{ current ? "新建" : "新建项目" }}
            </button>
            <div v-if="menu" class="popup">
              <button
                v-for="(t, i) in ['分镜', '脚本']"
                @click="start(t)"
              >
                <component :is="[PanelsTopLeft, FileText, Folder][i]" />
                <div>
                  {{ t
                  }}<small>{{
                    [
                      "镜头、画面和时长",
                      "文字或双栏视听稿",

                    ][i]
                  }}</small>
                </div>
              </button>
            </div>
          </div>
        </div>
        <template v-if="!page && !hub">
          <TeamStart v-if="!current && teamPreview" />
          <PersonalStart v-else-if="!current && integratedDemo && !team" />
          <div v-if="!current && d.welcome && demo && !integratedDemo" class="welcome">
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
          <button v-if="current && !demo" class="backProjects9" @click="showHub('list')"><ChevronLeft/>全部项目</button>
          <h2 class="row" :class="{projectHeading9:current && !demo}">
            <component :is="current ? Folder : Clapperboard" />{{
              current?.name || active?.name || (teamPreview ? "团队项目" : "我的工作空间")
            }}<template v-if="current">
              <button
                v-if="editable(current)"
                title="编辑项目"
                @click="editProject"
              >
                <SquarePen />
              </button>
              <button
                :title="isStarred(current) ? '取消星标' : '添加星标'"
                @click="toggleStar(current)"
              >
                {{ isStarred(current) ? "★" : "☆" }}
              </button> </template
            ><button
              v-if="current && editable(current)"
              title="归档项目"
              @click="archive(current.id)"
            >
              <Archive />
            </button>
          </h2>
          <input
            v-if="current"
            :readonly="!editable(current)"
            v-model="current.brief"
            class="brief"
            placeholder="添加项目描述…"
          />
          <StudioHub v-if="current&&!demo" :key="current.id" :current="current" :projects="[current]" view="detail" @assistant="projectAssistant=true" @open="open"/>
          <template v-if="current && projectAssistant && !demo && rights(current).edit && !current.archived">
            <PersonalStart :key="current.id" :project-id="current.id" />
            <details style="margin-bottom:12px"><summary style="cursor:pointer">从已有脚本创作或自定义参数</summary>
              <StoryStarter :project-id="current.id"/>
            </details>
          </template>
          <ProjectAccess
            v-if="team && current"
            :project="current"
            :key="current.id"
          />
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
                v-for="(v, i) in views" v-show="collaborative || i !== 1"
                :title="v"
                :class="{ active: displayView === i }"
                @click="d.view = i"
              >
                <component :is="[LayoutGrid, Columns3, List][i]" /><span>{{
                  v
                }}</span>
              </button>
            </div>
            <label class="relative soft sort" title="排序"
              ><ArrowUpDown /><select aria-label="排序" v-model="d.sort">
                <option
                  v-for="(o, i) in ['最近更新', '最早更新', '标题']"
                  :value="i"
                >
                  {{ o }}
                </option>
              </select></label
            >
          </div>
        </template>
      </section>
      <section class="contents">
        <StudioHub v-if="hub" :view="hubView" :projects="activeProjects" @create="start" @open="open"/>
        <template v-else-if="team && page === 2"></template
        ><template v-else-if="!page || page === 4">
          <section class="resumeBoards" v-if="!page && !current && !query && recentBoard">
            <strong>继续编辑</strong>
            <div><button v-for="doc in editableBoards.slice(0,3)" :key="doc.id" @click="open(doc)">
              <img v-if="cover(doc)" :src="src(cover(doc))" alt=""/><Folder v-else/>
              <span><b>{{doc.name}}</b><small>{{doc.shots.length}} 镜 · {{ago(doc.time)}}更新</small></span>
            </button></div>
          </section>
          <div v-if="!current || projects.length" class="row muted">
            <ChevronDown /><Folder />{{
              page ? "已归档" : current ? "子项目" : "项目"
            }}　{{ activeProjects.length }}
            <span class="grow"/><select v-if="projects.length>1" aria-label="项目排序" v-model="folderOrder"><option>最近更新</option><option>名称</option></select>
          </div>
          <div v-if="!current || projects.length" class="folders">
            <article v-for="p in projects" :key="p.id" style="display:flex;flex-direction:column;gap:6px">
            <button
              style="flex:1"
              @click="router.push('/project/' + p.id)"
            >
              <img :alt="p.name" v-if="thumb(p.id)" :src="src(thumb(p.id))" /><b
                v-else
                ><Folder
              /></b>
              <div>
                {{ isStarred(p) ? "★ " : "" }}{{ p.name
                }}<small>{{ page ? "已归档 · 点击查看（只读）" : (activityByFolder.get(p.id)?.count || 0) + " 项 · " + ago(activityByFolder.get(p.id)?.time ?? p.time) + "更新" }}</small>
              </div></button
            >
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
          <p v-if="!demo && !page && current && !docs.length && !query && rights(current).edit && !projectAssistant" class="muted">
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
            <section
              v-for="s in displayView === 1 ? statuses : ['']"
              :class="s ? 'lane' : 'pass'"
            >
              <strong v-if="s" class="row"
                ><i :class="'dot c' + statuses.indexOf(s)" />{{ s }}　{{
                  visible.filter((a) => a.status === s).length
                }}</strong
              >
              <article
                v-for="a in visible.filter((a) => !s || a.status === s)"
                :key="a.id"
                @click="open(a)"
              >
                <div class="cover">
                  <img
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
                ><select
                  @click.stop
                  :aria-label="a.name + ' 状态'"
                  v-model="a.status"
                  :disabled="
                    !rights(projectOf(a.parent)).edit &&
                    !rights(projectOf(a.parent)).approve
                  "
                  @change="store.touch(a, '更新状态')"
                  :class="'c' + statuses.indexOf(a.status)"
                >
                  <option
                    v-for="v in availableStatuses(a.status)"
                    :disabled="!maySetStatus(projectOf(a.parent), v)"
                  >
                    {{ v }}
                  </option>
                </select>
              </article>
            </section>
          </div></template
        >
        <TeamStart v-else-if="page === 3 && teamPreview" members />
        <TeamMembers v-else-if="page === 3 && active" />
        <Library v-else-if="page === 1" />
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
    </main>
    <div
      v-if="modal || guide"
      class="veil" :class="{ createPage9: !demo && modal.endsWith('项目') }"
      @click.self="
        modal = '';
        guide = false;
      "
    >
      <form
        style="max-height: 94dvh; overflow: auto"
        class="dialog" :class="{project9:!demo&&modal.endsWith('项目')}"
        v-if="modal"
        @submit.prevent="create"
      >
        <button v-if="!demo && modal.endsWith('项目')" type="button" class="back9" @click="modal=''"><ChevronLeft/>返回</button>
        <h2>{{ modal === "编辑项目" ? modal : "新建" + modal }}</h2>
        <p v-if="!demo && modal.endsWith('项目')" class="formContext9">保存到{{ active?.name }} · {{ team ? '与项目成员协作' : '个人创作' }}</p>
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
            >项目负责人<select required v-model="leader">
              <option
                v-for="m in roster.filter((m) => manager || m.id === user?.id)"
                :value="m.id"
              >
                {{ m.displayName }}
              </option>
            </select></label
          >
          <label v-if="manager && roster.length > 1"
            >可编辑成员 · 可多选<select multiple v-model="participants">
              <option v-for="m in roster" :value="m.id">
                {{ m.displayName }}
              </option>
            </select></label
          >
          <div class="methods9"><button type="button" v-for="m in ['从想法开始','导入脚本','空白分镜']" :class="{chosen:method===m}" @click="method=m">{{m}}</button></div>
          <label v-if="method==='导入脚本'">脚本正文<textarea required v-model="scriptBody" placeholder="粘贴已有脚本，创建后可在脚本编辑器中继续拆分镜头"/></label>
          <label v-else>项目描述<textarea v-model.trim="description" placeholder="写下你的想法，稍后可交给绘镜助手"/></label>
        </template>
        <!-- 10.2：平台/时长/截止/封面收进「更多设置」，新建项目默认只需填名称；时长留空按 30 秒 -->
        <template v-if="!demo&&modal.endsWith('项目')">
          <details class="more9" open>
            <summary>更多设置（可选）</summary>
          <div class="fields9"><label>发布平台<select v-model="projectMeta.platform"><option value="">未指定</option><option v-for="x in ['抖音','小红书','哔哩哔哩','视频号']">{{x}}</option></select></label>
          <label>目标时长（秒）<input type="number" min="1" max="600" placeholder="默认 30" v-model.number="projectMeta.seconds"></label>
          <label>截止日期<input type="date" v-model="projectMeta.deadline"></label></div>
          <small>备用封面 · 优先展示实际分镜画面</small>
          <div class="covers9"><button type="button" v-for="n in [0,6,13,5,11,17]" :class="{chosen:projectMeta.coverPreset===n}" @click="projectMeta.coverPreset=projectMeta.coverPreset===n?undefined:n"><img :src="'/'+n+'.jpg'" :alt="'封面'+n"></button></div>
          </details>
        </template>
        <label v-if="!modal.endsWith('项目')"
          >所在位置<select v-model="parent">
            <option v-if="modal.endsWith('项目')" value="">工作空间</option>
            <option
              v-for="p in d.projects.filter(
                (p) =>
                  (rights(p).edit ||
                    (modal === '编辑项目' && current?.parent === p.id)) &&
                  !ancestors(p.id).some(
                    (q) =>
                      q.archived ||
                      (modal === '编辑项目' && q.id === current?.id),
                  ),
              )"
              :value="p.id"
            >
              {{
                ancestors(p.id)
                  .map((a) => a.name)
                  .join(" / ")
              }}
            </option>
          </select></label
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
            :disabled="(modal==='项目'&&method==='导入脚本'&&!scriptBody.trim())||!name.trim() || (!parent && !modal.endsWith('项目'))"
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
</template>
