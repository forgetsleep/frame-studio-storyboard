<script setup lang="ts">
import StoryStarter from "./components/ai/StoryStarter.vue";
import Transfer from "./components/Transfer.vue";
import { src, message } from "./storage/media";
import Library from "./components/assets/Library.vue";
import ProjectAssets from "./components/assets/ProjectAssets.vue";
import { computed, ref, watch } from "vue";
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
const accountOpen = ref(false);
const store = useStudio(),
  d = store.d,
  route = useRoute(),
  router = useRouter();
import TaskHub from './agent/TaskHub.vue'
import ChatStudio from './agent/ChatStudio.vue';
import {createChat,useChats} from './agent/sessions';
const {chats,problem:chatStorageError,loading:chatsLoading,removeChat:deleteChat}=useChats();
const inChat=computed(()=>route.params.page==='chat');
const chat=computed(()=>inChat.value?chats.value.find(c=>c.id===route.params.id):undefined);
const moreChats=ref(false);
function newChat(){
 const c=createChat();chats.value.unshift(c);drawer.value=false;router.push('/chat/'+c.id);
}
async function removeChat(key:string){
 if(!confirm('移除此对话及未保存的草稿？已存入项目的文档不受影响。'))return;
 if(chat.value?.id===key)router.replace('/0');
 await deleteChat(key);
}
const nav = [
    "首页",
    "素材",
    "动态",
    team.value ? "团队成员" : "收到的邀请",
    "归档",
  ],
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
const projects = computed(() =>
  (page.value === 4
    ? d.projects.filter((p) => p.archived)
    : query.value && !current.value
      ? d.projects.filter((p) => !ancestors(p.id).some((a) => a.archived))
      : children(current.value?.id)
  )
    .filter((p) => p.name.includes(query.value))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite)),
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
const recentBoard = computed(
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
      .sort((a, b) => b.time - a.time)[0],
);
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
  participants.value = [];
  leader.value = user.value?.id || "";
  description.value = "";
  modal.value = t;
  name.value = "";
  parent.value =
    current.value?.id ||
    (t === "项目" ? "" : children().find((p) => rights(p).edit)?.id || "");
}
function editProject() {
  if (!current.value) return;
  modal.value = "编辑项目";
  name.value = current.value.name;
  parent.value = current.value.parent;
}
function removeProject() {
  const target = current.value;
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
    p.brief = description.value;
    p.leaderId = leader.value;
    p.creatorId = user.value?.id || "";
    p.participantIds = [
      ...new Set([p.creatorId, p.leaderId, ...participants.value]),
    ];
    d.projects.unshift(p);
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
import { conflict, workspaceRevision } from "./api/workspace";
function downloadConflict() {
  const file = new Blob(
    [JSON.stringify({ revision: workspaceRevision(), data: d }, null, 2)],
    { type: "application/json" },
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "未保存工作区-" + Date.now() + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function reloadConflict() {
  if (confirm("放弃本页尚未保存的修改并加载服务器版本？请先下载本地草稿。"))
    location.reload();
}
function archive(id: string) {
  const p = d.projects.find((a) => a.id === id)!;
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
        bottom: 18px;
        left: 50%;
        transform: translateX(-50%);
        background: #23242b;
        color: white;
        padding: 16px;
        border-radius: 12px;
        max-width: 94vw;
        width: max-content;
      "
    >
      保存冲突 · 本地改动尚未提交，请下载草稿后再刷新。
      <button style="color: inherit" @click="downloadConflict">
        下载本地草稿</button
      ><button style="color: inherit" @click="reloadConflict">
        加载最新版本
      </button>
    </div></Teleport
  >
  <TaskHub />
  <div class="shell" @click="menu = false">
    <div
      v-if="demo || status"
      class="sync-state"
      :class="{ failed }"
      role="status"
    >
      {{ demo ? "本地演示模式" : status }}
      <button v-if="failed && !conflict" @click="schedule(d, true)">
        重试
      </button>
    </div>
    <div v-if="outdated && !message" class="toast refresh-team" role="status">
      <span>{{
        pending ? "团队有更新，请先保留本地修改" : "团队项目或分工已更新"
      }}</span>
      <button :disabled="pending" @click="refreshTeamPage">刷新查看</button>
    </div>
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
      ><button title="动态" @click="router.push('/2')">
        <Inbox /><b v-if="team && unreadCount">{{ unreadCount }}</b>
      </button>
      <div class="grow" />
      <footer aria-label="帮助与本地账户">
        <button title="帮助" @click="guide = true"><HelpCircle /></button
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
          <strong>{{ active.name }}</strong
          ><ChevronDown />
        </button>
        <strong class="grow" v-else>我的工作空间</strong>
        <button
          title="收起"
          @click="
            collapsed = true;
            drawer = false;
          "
        >
          <ChevronsLeft />
        </button>
      </div>
      <button class="navItem chat-start" @click="newChat"><SquarePen/>新建对话</button>
      <button
        v-for="(n, i) in nav"
        class="navItem"
        :class="{ active: !inChat && !current && page === i }"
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
      <template v-if="chats.length">
        <hr />
        <div class="row muted">最近对话<span class="grow"/><button v-if="chats.length>4" @click="moreChats=!moreChats">{{moreChats?'收起':'全部'}}</button></div>
        <div v-for="c in chats.slice(0,moreChats?undefined:4)" :key="c.id" class="row chat-recent" :class="{active:chat===c}">
          <button class="grow" @click="router.push('/chat/'+c.id);drawer=false"><MessageCircle/><span>{{c.title||'新对话'}}</span></button>
          <button title="移除对话" @click="removeChat(c.id)"><X/></button>
        </div>
      </template>
      <hr />
      <div class="row muted">
        项目 <span class="grow" /><button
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
          :disabled="!children(p.id).length"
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
    </aside>
    <div v-if="store.error" class="error">{{ store.error }}</div>
    <TeamInbox
      v-if="doc && team"
      :key="active?.id"
      :show="false"
      :docs="d.docs"
      @count="unreadCount = $event"
    />
    <ChatStudio
      v-if="chat"
      :key="chat.id"
      :chat="chat"
      :storage-error="chatStorageError"
      @nav="drawer = true"
    />
    <main v-else-if="inChat && chatsLoading" class="contents">
      <p>正在加载对话记录…</p>
    </main>
    <main v-else-if="inChat" class="contents">
      <p>此对话已移除，或不在当前空间。</p>
      <button class="black" @click="newChat">新建对话</button>
    </main>
    <ReadOnlyDocument
      v-else-if="
        doc &&
        (!rights(current).edit ||
          (doc.status === '已完成' && !rights(current).approve))
      "
      :key="doc.id"
      :doc="doc"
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
          <div class="grow crumb">
            <router-link to="/0">{{
              current ? active?.name || "我的工作空间" : nav[page]
            }}</router-link
            ><router-link
              v-for="p in ancestors(current?.id)"
              :to="'/project/' + p.id"
              >　/　{{ p.name }}</router-link
            >
          </div>
          <input
            v-if="search"
            class="search"
            placeholder="搜索项目和文档"
            v-model="query"
          />
          <button
            v-if="!page"
            title="搜索"
            class="soft"
            @click="
              search = !search;
              query = '';
            "
          >
            <Search />
          </button>
          <StoryStarter
            :key="current?.id"
            v-if="current && rights(current).edit && !current.archived"
            :project-id="current.id"
          />
          <ProjectAssets v-if="current" :key="current.id" :project="current" />
          <Transfer v-if="!page" :parent="current?.id" />
          <div
            v-if="page !== 3 && (!current || rights(current).edit)"
            class="relative"
          >
            <button class="black" @click.stop="menu = !menu">
              <Plus /> 新建
            </button>
            <div v-if="menu" class="popup">
              <button
                v-for="(t, i) in ['分镜', '脚本', '项目']"
                @click="start(t)"
              >
                <component :is="[PanelsTopLeft, FileText, Folder][i]" />
                <div>
                  {{ t
                  }}<small>{{
                    [
                      "镜头、画面和时长",
                      "文字或双栏视听稿",
                      "整理文档和子项目",
                    ][i]
                  }}</small>
                </div>
              </button>
            </div>
          </div>
        </div>
        <template v-if="!page">
          <div v-if="!current && d.welcome" class="welcome">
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
          <h2 class="row">
            <component :is="current ? Folder : Clapperboard" />{{
              current?.name || active?.name || "我的工作空间"
            }}<template v-if="current">
              <button
                v-if="editable(current)"
                title="编辑项目"
                @click="editProject"
              >
                <SquarePen />
              </button>
              <button
                :title="current.favorite ? '取消收藏' : '收藏'"
                @click="current.favorite = !current.favorite"
              >
                {{ current.favorite ? "★" : "☆" }}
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
                v-for="(v, i) in views"
                :title="v"
                :class="{ active: d.view === i }"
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
        <TeamInbox
          v-if="team"
          :key="active?.id"
          :show="page === 2"
          :docs="d.docs"
          @count="unreadCount = $event"
        />
        <template v-if="team && page === 2"></template
        ><template v-else-if="!page || page === 4">
          <div class="row muted">
            <ChevronDown /><Folder />{{
              page ? "已归档" : current ? "子项目" : "项目"
            }}　{{ projects.length }}
          </div>
          <div class="folders">
            <button
              v-for="p in projects"
              :disabled="page === 4 && !editable(p)"
              @click="page ? archive(p.id) : router.push('/project/' + p.id)"
            >
              <img :alt="p.name" v-if="thumb(p.id)" :src="src(thumb(p.id))" /><b
                v-else
                ><Folder
              /></b>
              <div>
                {{ p.favorite ? "★ " : "" }}{{ p.name
                }}<small>{{ page ? "点击恢复" : ago(p.time) + "更新" }}</small>
              </div></button
            ><button
              v-if="!page && !current"
              class="addFolder"
              @click="start('项目')"
            >
              <b><Plus /></b>新建项目
            </button>
            <button
              v-if="!page && !current && manager && !d.projects.length"
              class="addFolder"
              @click="dialog = '邀请成员'"
            >
              <b><Users /></b>邀请成员
            </button>
          </div>
          <div v-if="!page" :class="['docs', 'view' + d.view]">
            <button
              v-if="!d.view && (!current || rights(current).edit)"
              class="newDoc"
              @click.stop="menu = true"
            >
              <b><Plus /></b>新建
            </button>
            <div v-if="d.view === 2" class="listHead">
              <span>名称</span><span>类型</span><span>状态</span
              ><span>更新时间</span><span>评论</span>
            </div>
            <section
              v-for="s in d.view === 1 ? statuses : ['']"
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
                  }}<span v-if="d.view !== 2">{{
                    d.projects.find((p) => p.id === a.parent)?.name
                  }}</span></small
                ><small class="time"><Clock3 />{{ ago(a.time) }}更新</small
                ><small class="comments"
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
                    v-for="v in statuses"
                    :disabled="!maySetStatus(projectOf(a.parent), v)"
                  >
                    {{ v }}
                  </option>
                </select>
              </article>
            </section>
          </div></template
        >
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
      class="veil"
      @click.self="
        modal = '';
        guide = false;
      "
    >
      <form
        style="max-height: 94dvh; overflow: auto"
        class="dialog"
        v-if="modal"
        @submit.prevent="create"
      >
        <h2>{{ modal === "编辑项目" ? modal : "新建" + modal }}</h2>
        <input
          autofocus
          required
          maxlength="255"
          :placeholder="modal === '项目' ? '项目名称' : '输入名称'"
          v-model="name"
        />
        <template v-if="modal === '项目' && active">
          <label>所属工作空间<input readonly :value="active.name" /></label>
          <label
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
          <label
            >项目描述<input v-model.trim="description" placeholder="选填"
          /></label>
        </template>
        <label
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
            @click="removeProject"
          >
            删除项目
          </button>
          <button type="button" @click="modal = ''">取消</button
          ><button
            class="black"
            :disabled="!name.trim() || (!parent && !modal.endsWith('项目'))"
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

<style scoped>
.nav .chat-start{background:#eeeffb;color:#374880;font-weight:600;margin-bottom:7px;flex:none}.nav .chat-start:hover{background:#e3e7fd}.chat-recent .grow{justify-content:flex-start}.chat-recent span{overflow:hidden;text-overflow:ellipsis}.chat-recent>button:last-child{color:#848484}.chat-recent:not(:hover):not(:focus-within)>button:last-child{opacity:.5}
</style>
