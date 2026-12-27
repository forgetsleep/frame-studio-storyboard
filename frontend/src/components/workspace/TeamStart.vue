<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { Users, Plus, MessageSquare, X } from "lucide-vue-next";
import { useStudio } from "../../store";
import type { Doc } from "../../service";
import { useRouter } from "vue-router";
import { api, demo } from "../../api/client";
import { roster } from "../../api/spaces";
import { user } from "../../api/auth";
import DatePicker from "../ui/DatePicker.vue";

/* Kitsu 式矩阵分工（2026-12-27 Julian 验收原型 team-kitsu-v2）：
   团队管理只分派任务（镜头 × 工种），项目进度在首页看板，编辑审阅进项目页。 */
const props = defineProps<{ members?: boolean; projectId?: string; embedded?: boolean }>();
const router = useRouter();
const store = useStudio();
const actor = computed(() => (demo ? "me" : user.value?.id || ""));

function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

type TaskType = "script" | "board" | "voice" | "preview";
type Status = "unassigned" | "doing" | "review" | "retake" | "done";
type Role = "OWNER" | "ADMIN" | "MEMBER";
type ShotComment = { author: string; text: string; at: string };
type ShotTask = {
  docId: string;
  shotId: string;
  taskType: TaskType;
  assignees: string[];
  status: Status;
  due: string;
  comments: ShotComment[];
};
const TYPES: { key: TaskType; label: string }[] = [
  { key: "script", label: "脚本" },
  { key: "board", label: "分镜画面" },
  { key: "voice", label: "旁白" },
  { key: "preview", label: "动态预览" },
];
const STATUSES: { key: Status; label: string }[] = [
  { key: "unassigned", label: "待分派" },
  { key: "doing", label: "制作中" },
  { key: "review", label: "待批准" },
  { key: "retake", label: "退回" },
  { key: "done", label: "已完成" },
];
const statusLabel = (s: Status) => STATUSES.find((x) => x.key === s)?.label || s;
const typeLabel = (t: TaskType) => TYPES.find((x) => x.key === t)?.label || t;

/* 成员演示段保留：demo 本机人员表，正式模式 roster */
type Team = { people: { name: string; job: string; id: string }[] };
const peopleKey = "huijing6b.production";
const demoPeople = ref<Team>(
  !demo
    ? { people: [] }
    : (() => {
        try {
          const old = JSON.parse(localStorage.getItem(peopleKey) || "null");
          if (old?.people?.length) return { people: old.people };
        } catch { /* 本机数据损坏时用默认演示人员 */ }
        return {
          people: [
            { name: "我", job: "项目经理", id: "me" },
            { name: "小满", job: "编剧", id: "writer" },
            { name: "林川", job: "分镜师", id: "artist" },
          ],
        };
      })(),
);
watch(demoPeople, (value) => {
  if (!demo) return;
  try {
    localStorage.setItem(peopleKey, JSON.stringify(value));
  } catch {
    say("空间不足，成员未保存");
  }
}, { deep: true });
const people = computed(() =>
  demo ? demoPeople.value.people : roster.value.map((m) => ({ id: m.id, name: m.displayName, job: m.job })),
);
const nameOf = (id: string) => people.value.find((m) => m.id === id)?.name || id;
const COLORS = ["#315bdb", "#b06a1e", "#7a5aa0", "#2e7d46", "#b03a5b", "#1e7a8a"];
const colorOf = (id: string) => COLORS[Math.max(0, people.value.findIndex((m) => m.id === id)) % COLORS.length];
const initialOf = (id: string) => (nameOf(id) || "?").slice(0, 1);

const toast = ref("");
let toastTimer = 0;
function say(msg: string) {
  toast.value = msg;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 4200);
}

const docs = computed(() =>
  store.d.docs.filter((d) => {
    if (props.projectId && d.parent !== props.projectId) return false;
    let p = store.d.projects.find((x) => x.id === d.parent);
    if (!p) return false;
    while (p) {
      if (p.archived) return false;
      const parent: string = p.parent;
      p = store.d.projects.find((i) => i.id === parent);
    }
    return true;
  }),
);
const projectOf = (d: Doc) => store.d.projects.find((p) => p.id === d.parent);
function openProject(d: Doc) {
  const p = projectOf(d);
  if (p) router.push("/project/" + p.id);
}

/* 矩阵行：每文档脚本行（shotId=""）+ 每镜头一行 */
type Row = { doc: Doc; shotId: string; label: string; meta: string };
const rows = computed<Row[]>(() =>
  docs.value.flatMap((d) => [
    { doc: d, shotId: "", label: "脚本", meta: d.name + " · " + (projectOf(d)?.name || "") },
    ...d.shots.map((s, i) => ({
      doc: d,
      shotId: s.id,
      label: "镜头 " + (i + 1) + (s.title ? " · " + s.title : ""),
      meta: d.name + (s.sec ? " · " + s.sec + " 秒" : ""),
    })),
  ]),
);

/* 任务数据：后端 /frame/shot-tasks，demo 本地同结构 */
const role = ref<Role>(demo ? "OWNER" : "MEMBER");
const tasks = ref<ShotTask[]>([]);
const loading = ref(true);
const loadFailed = ref(false);
const busy = ref(false);
const taskKey = (docId: string, shotId: string, taskType: TaskType) => docId + "|" + shotId + "|" + taskType;
const taskMap = computed(() => new Map(tasks.value.map((t) => [taskKey(t.docId, t.shotId, t.taskType), t])));
function cellTask(row: Row, taskType: TaskType): ShotTask {
  return (
    taskMap.value.get(taskKey(row.doc.id, row.shotId, taskType)) || {
      docId: row.doc.id,
      shotId: row.shotId,
      taskType,
      assignees: [],
      status: "unassigned",
      due: "",
      comments: [],
    }
  );
}
const normalize = (t: Partial<ShotTask> & Pick<ShotTask, "docId" | "shotId" | "taskType">): ShotTask => ({
  docId: t.docId,
  shotId: t.shotId,
  taskType: t.taskType,
  assignees: t.assignees || [],
  status: t.status || "unassigned",
  due: t.due || "",
  comments: t.comments || [],
});
function upsert(t: ShotTask) {
  const k = taskKey(t.docId, t.shotId, t.taskType);
  const i = tasks.value.findIndex((x) => taskKey(x.docId, x.shotId, x.taskType) === k);
  if (i >= 0) tasks.value.splice(i, 1, t);
  else tasks.value.push(t);
}
const demoTaskKey = "huijing.shotTasks.v1";
function persistDemo() {
  try {
    localStorage.setItem(demoTaskKey, JSON.stringify({ role: role.value, tasks: tasks.value }));
  } catch {
    say("空间不足，分工未保存到本机");
  }
}
async function load() {
  loading.value = true;
  loadFailed.value = false;
  if (demo) {
    role.value = "OWNER";
    try {
      const saved = JSON.parse(localStorage.getItem(demoTaskKey) || "null");
      tasks.value = Array.isArray(saved?.tasks) ? saved.tasks.map(normalize) : [];
    } catch {
      tasks.value = [];
    }
    loading.value = false;
    return;
  }
  try {
    const data = await api<{ role: Role; tasks: ShotTask[] }>("/frame/shot-tasks");
    role.value = data.role || "MEMBER";
    tasks.value = (data.tasks || []).map(normalize);
  } catch (e) {
    loadFailed.value = true;
    say("分工加载失败：" + (e instanceof Error ? e.message : "请重试") + "。矩阵暂不可用，未显示假数据。");
  } finally {
    loading.value = false;
  }
}
onMounted(load);

/* 权限：OWNER 分派+批准，ADMIN 分派+退回不批准，MEMBER 只推进自己任务 */
const canAssign = computed(() => role.value === "OWNER" || role.value === "ADMIN");
const canApprove = computed(() => role.value === "OWNER");
const permText = computed(() =>
  role.value === "OWNER"
    ? "所有者权限：可分派（指派 / 批量 / 截止）、退回与批准完成。"
    : role.value === "ADMIN"
      ? "管理员权限：可分派（指派 / 批量 / 截止）与退回，不能批准——只有所有者能批准。"
      : "成员权限：不能分派，只能推进自己任务（制作中 / 提交待批准）与评论；他人格子只读。",
);
const isMine = (t: ShotTask) => !!actor.value && t.assignees.includes(actor.value);
function canSetStatus(t: ShotTask, s: Status) {
  if (canAssign.value) return s !== "done" || canApprove.value;
  return isMine(t) && (s === "doing" || s === "review");
}
function statusHint(t: ShotTask, s: Status) {
  if (s === "done" && !canApprove.value) return "只有所有者能批准";
  if (!canAssign.value && isMine(t)) return "成员只能推进制作中 / 提交待批准";
  if (!canAssign.value) return "他人任务只读";
  return "";
}

/* 保存：失败明示、不伪装成功（本地不先行改） */
async function save(next: ShotTask, comment?: string): Promise<boolean> {
  if (busy.value) return false;
  busy.value = true;
  try {
    if (demo) {
      const t = normalize(next);
      if (comment) t.comments = [...t.comments, { author: actor.value, text: comment, at: new Date().toISOString() }];
      upsert(t);
      persistDemo();
    } else {
      const saved = await api<ShotTask>("/frame/shot-tasks", "PUT", {
        docId: next.docId,
        shotId: next.shotId,
        taskType: next.taskType,
        assignees: next.assignees,
        status: next.status,
        due: next.due,
        ...(comment ? { comment } : {}),
      });
      upsert(normalize(saved));
    }
    return true;
  } catch (e) {
    say("保存失败：" + (e instanceof Error ? e.message : "请重试") + "。本次修改未生效。");
    return false;
  } finally {
    busy.value = false;
  }
}

/* 视图与筛选 */
const view = ref<"matrix" | "todo">("matrix");
const fMine = ref(false);
const fRetake = ref(false);
const fType = ref<TaskType | "">("");
const shownTypes = computed(() => (fType.value ? TYPES.filter((t) => t.key === fType.value) : TYPES));
function cellVisible(t: ShotTask) {
  if (fMine.value && !isMine(t)) return false;
  if (fRetake.value && t.status !== "retake") return false;
  return true;
}
const shownRows = computed(() =>
  rows.value.filter((r) => shownTypes.value.some((t) => cellVisible(cellTask(r, t.key)))),
);
const fmtDue = (s: string) => {
  const [, m, d] = s.split("-").map(Number);
  return m ? m + "/" + d : s;
};
const isOverdue = (t: ShotTask) => t.status !== "done" && !!t.due && t.due < today();

const workload = computed(() =>
  people.value.map((m) => {
    const mine = tasks.value.filter((t) => t.assignees.includes(m.id));
    const done = mine.filter((t) => t.status === "done").length;
    return { ...m, n: mine.length, done, pct: mine.length ? Math.round((done / mine.length) * 100) : 0 };
  }),
);

/* 我的待办：待批准 → 退回 → 制作中 → 逾期 */
const todo = computed(() => {
  const rank = (t: ShotTask) =>
    t.status === "review" ? 0 : t.status === "retake" ? 1 : t.status === "doing" ? 2 : isOverdue(t) ? 3 : 4;
  return tasks.value
    .filter((t) => isMine(t) && t.status !== "done" && t.status !== "unassigned")
    .map((t) => ({ t, row: rows.value.find((r) => r.doc.id === t.docId && r.shotId === t.shotId) }))
    .filter((x): x is { t: ShotTask; row: Row } => !!x.row)
    .sort((a, b) => rank(a.t) - rank(b.t) || Number(isOverdue(b.t)) - Number(isOverdue(a.t)) || (a.t.due || "9999").localeCompare(b.t.due || "9999"));
});

/* Ctrl/⌘ 多选批量指派（仅可分派者） */
const selected = ref<Set<string>>(new Set());
const batchWho = ref("");
watch(canAssign, (ok) => {
  if (!ok) selected.value = new Set();
});
function onCellClick(e: MouseEvent, row: Row, taskType: TaskType) {
  if ((e.ctrlKey || e.metaKey) && canAssign.value) {
    const k = taskKey(row.doc.id, row.shotId, taskType);
    const next = new Set(selected.value);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    selected.value = next;
    return;
  }
  openDrawer(row, taskType);
}
async function batchAssign() {
  if (!batchWho.value || !selected.value.size || busy.value) return;
  const cells = [...selected.value].map((k) => {
    const [docId, shotId, taskType] = k.split("|");
    return { docId, shotId, taskType: taskType as TaskType };
  });
  busy.value = true;
  try {
    if (demo) {
      for (const c of cells) {
        const row = rows.value.find((r) => r.doc.id === c.docId && r.shotId === c.shotId);
        if (!row) continue;
        const cur = cellTask(row, c.taskType);
        const assignees = cur.assignees.includes(batchWho.value) ? cur.assignees : [...cur.assignees, batchWho.value];
        upsert({ ...cur, assignees, status: cur.status === "unassigned" ? "doing" : cur.status });
      }
      persistDemo();
    } else {
      const data = await api<{ tasks: ShotTask[] }>("/frame/shot-tasks/batch", "PUT", {
        cells,
        assignees: [batchWho.value],
      });
      (data.tasks || []).map(normalize).forEach(upsert);
    }
    say("已批量指派 " + cells.length + " 个任务给 " + nameOf(batchWho.value) + "。");
    selected.value = new Set();
  } catch (e) {
    say("批量指派失败：" + (e instanceof Error ? e.message : "请重试") + "。未生效，选择已保留。");
  } finally {
    busy.value = false;
  }
}

/* 右侧抽屉 */
const drawerKey = ref("");
const retakeOpen = ref(false);
const retakeText = ref("");
const commentText = ref("");
function openDrawer(row: Row, taskType: TaskType) {
  drawerKey.value = taskKey(row.doc.id, row.shotId, taskType);
  retakeOpen.value = false;
  retakeText.value = "";
  commentText.value = "";
}
const cur = computed(() => {
  if (!drawerKey.value) return null;
  const [docId, shotId, taskType] = drawerKey.value.split("|") as [string, string, TaskType];
  const row = rows.value.find((r) => r.doc.id === docId && r.shotId === shotId);
  if (!row) return null;
  return { row, task: cellTask(row, taskType) };
});
async function toggleAssignee(id: string) {
  if (!cur.value || !canAssign.value) return;
  const t = cur.value.task;
  const assignees = t.assignees.includes(id) ? t.assignees.filter((x) => x !== id) : [...t.assignees, id];
  const status: Status =
    assignees.length && t.status === "unassigned" ? "doing" : !assignees.length && t.status === "doing" ? "unassigned" : t.status;
  await save({ ...t, assignees, status });
}
async function setStatus(s: Status) {
  if (!cur.value || !canSetStatus(cur.value.task, s)) return;
  if (s === "retake") {
    retakeOpen.value = true;
    return;
  }
  if (await save({ ...cur.value.task, status: s })) say("已改为" + statusLabel(s) + "。");
}
async function confirmRetake() {
  const text = retakeText.value.trim();
  if (!cur.value || !text) return;
  if (await save({ ...cur.value.task, status: "retake" }, text)) {
    retakeOpen.value = false;
    retakeText.value = "";
    say("已退回，意见已记录为评论。");
  }
}
async function setDue(due: string) {
  if (!cur.value || !canAssign.value) return;
  await save({ ...cur.value.task, due });
}
async function submitComment() {
  const text = commentText.value.trim();
  if (!cur.value || !text) return;
  if (await save({ ...cur.value.task }, text)) commentText.value = "";
}
function onCommentKey(e: KeyboardEvent) {
  if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    submitComment();
  }
}
const fmtAt = (at: string) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? at : d.getMonth() + 1 + "/" + d.getDate() + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
};

/* 成员演示段添加 */
const name = ref(""), job = ref("剪辑师");
function add() {
  if (!name.value.trim() || !job.value.trim()) return;
  demoPeople.value.people.push({ id: crypto.randomUUID(), name: name.value.trim(), job: job.value.trim() });
  name.value = "";
}
const memberCount = (id: string, pred: (t: ShotTask) => boolean) =>
  tasks.value.filter((t) => t.assignees.includes(id) && pred(t)).length;
</script>
<template>
  <section class="tm" :class="{ embedded: props.embedded }" @keydown.esc="drawerKey = ''">
    <div class="row head" v-if="!props.embedded">
      <Users /><strong>{{ props.members ? "成员与岗位" : "任务与分工" }}</strong>
      <small>{{ demo ? "本机模拟" : "团队成员" }} · {{ people.length }} 人</small>
      <div class="grow" />
      <button class="btn" @click="router.push(props.members ? '/0' : '/3')">
        {{ props.members ? "返回分工" : "团队管理" }}
      </button>
    </div>
    <p v-if="toast" class="toast" role="status">{{ toast }}</p>
    <template v-if="props.members">
      <p class="note">岗位用于分工，不改变账号权限。添加的成员仅用于本机演示，不发送邀请。</p>
      <form class="row" @submit.prevent="add">
        <input required v-model="name" maxlength="20" placeholder="成员姓名" aria-label="成员姓名" />
        <input required v-model="job" maxlength="20" placeholder="岗位" aria-label="岗位" />
        <button class="btn pri"><Plus />添加成员</button>
      </form>
      <div class="person" v-for="m in people" :key="m.id">
        <b>{{ m.name }}</b>
        <input v-model="m.job" maxlength="20" :aria-label="m.name + '的岗位'" />
        <span>负责 {{ memberCount(m.id, (t) => t.status !== "done") }} 项</span>
        <span>待批准 {{ memberCount(m.id, (t) => t.status === "review") }} 项</span>
      </div>
    </template>
    <template v-else>
      <p class="sub">项目进度在首页看板看，团队管理只分派任务给成员：矩阵按镜头 × 工种分派，待办看自己的活。编辑与审阅点镜头行进项目页。</p>
      <div class="bar">
        <span class="seg" role="tablist" aria-label="分工视图">
          <button role="tab" :aria-selected="view === 'matrix'" :class="{ on: view === 'matrix' }" @click="view = 'matrix'">矩阵</button>
          <button role="tab" :aria-selected="view === 'todo'" :class="{ on: view === 'todo' }" @click="view = 'todo'">我的待办</button>
        </span>
        <button class="chip" :class="{ on: fMine }" :aria-pressed="fMine" @click="fMine = !fMine">只看我的</button>
        <button class="chip" :class="{ on: fRetake }" :aria-pressed="fRetake" @click="fRetake = !fRetake">只看退回</button>
        <select v-model="fType" aria-label="工种筛选">
          <option value="">全部工种</option>
          <option v-for="t in TYPES" :key="t.key" :value="t.key">{{ t.label }}</option>
        </select>
      </div>
      <p class="perm">{{ permText }}</p>
      <p v-if="loading" class="note">正在加载分工…</p>
      <p v-else-if="loadFailed" class="note">分工加载失败，未显示假数据。<button class="btn" @click="load">重试</button></p>
      <p v-else-if="!docs.length" class="note">先新建项目，再在项目里创建脚本或分镜，就可以在这里分派任务。</p>
      <template v-else>
        <div v-if="view === 'matrix'" class="glass scroll">
          <table aria-label="镜头工种分工矩阵">
            <thead>
              <tr><th>镜头 / 工种</th><th v-for="t in shownTypes" :key="t.key">{{ t.label }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in shownRows" :key="row.doc.id + '|' + row.shotId">
                <td class="rowh">
                  <button @click="openProject(row.doc)" :title="'进入项目页编辑审阅：' + row.label">
                    {{ row.label }}<small>{{ row.meta }} · 点进项目页编辑审阅</small>
                  </button>
                </td>
                <td v-for="t in shownTypes" :key="t.key">
                  <button
                    v-if="cellVisible(cellTask(row, t.key))"
                    class="cell"
                    :class="['s-' + cellTask(row, t.key).status, { sel: selected.has(taskKey(row.doc.id, row.shotId, t.key)) }]"
                    :aria-label="row.label + ' ' + t.label + ' ' + statusLabel(cellTask(row, t.key).status)"
                    @click="onCellClick($event, row, t.key)"
                  >
                    <span v-if="cellTask(row, t.key).assignees.length" class="avas">
                      <span
                        v-for="id in cellTask(row, t.key).assignees.slice(0, 3)"
                        :key="id"
                        class="av"
                        :style="{ background: colorOf(id) }"
                        :title="nameOf(id)"
                      >{{ initialOf(id) }}</span>
                      <span v-if="cellTask(row, t.key).assignees.length > 3" class="more">+{{ cellTask(row, t.key).assignees.length - 3 }}</span>
                    </span>
                    <span v-else>未指派</span>
                    <span>{{ statusLabel(cellTask(row, t.key).status) }}</span>
                    <span v-if="cellTask(row, t.key).comments.length" class="cmtN"><MessageSquare :size="13" />{{ cellTask(row, t.key).comments.length }}</span>
                    <span v-if="cellTask(row, t.key).due" class="due" :class="{ late: isOverdue(cellTask(row, t.key)) }">
                      {{ fmtDue(cellTask(row, t.key).due) }}{{ isOverdue(cellTask(row, t.key)) ? " 逾期" : "" }}
                    </span>
                  </button>
                  <span v-else class="dash">—</span>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!shownRows.length" class="note">当前筛选下没有任务。</p>
          <div class="legend">
            <span v-for="s in STATUSES" :key="s.key"><span class="dot" :class="'s-' + s.key" />{{ s.label }}</span>
          </div>
        </div>
        <div v-else class="glass todo" aria-label="我的待办">
          <div v-for="{ t, row } in todo" :key="taskKey(t.docId, t.shotId, t.taskType)" class="trow">
            <button class="tmain" @click="openDrawer(row, t.taskType)">
              <span class="pill" :class="'s-' + t.status">{{ statusLabel(t.status) }}</span>
              <b>{{ row.label }}</b>
              <span>{{ typeLabel(t.taskType) }}</span>
              <span class="note">{{ row.meta }}</span>
              <span v-if="t.due" class="due" :class="{ late: isOverdue(t) }">{{ fmtDue(t.due) }} 截止{{ isOverdue(t) ? " · 已逾期" : "" }}</span>
            </button>
            <button class="btn" @click="openProject(row.doc)">进项目页</button>
          </div>
          <p v-if="!todo.length" class="note">没有待办。指派给你的任务会按待批准、退回、制作中、逾期的顺序出现在这里。</p>
        </div>
        <div class="work" aria-label="成员工作量">
          <div v-for="w in workload" :key="w.id" class="wcard">
            <span class="av" :style="{ background: colorOf(w.id) }">{{ initialOf(w.id) }}</span>
            <b>{{ w.name }}</b> · {{ w.n }} 个任务 · 完成 {{ w.done }}
            <div class="track"><div class="fill" :style="{ width: w.pct + '%' }" /></div>
          </div>
        </div>
        <div v-if="canAssign && selected.size" class="batch" role="status">
          <span>已选 {{ selected.size }} 个格子</span>
          <select v-model="batchWho" aria-label="批量指派给">
            <option value="">选择成员</option>
            <option v-for="m in people" :key="m.id" :value="m.id">指派给 {{ m.name }}</option>
          </select>
          <button class="batchGo" :disabled="!batchWho || busy" @click="batchAssign">批量指派</button>
          <button class="batchClear" @click="selected = new Set()">取消选择</button>
        </div>
        <p class="note">
          <template v-if="canAssign">提示：按住 Ctrl/⌘ 点格子可多选批量指派；点格子打开抽屉改负责人、状态、截止与评论。</template>
          <template v-else>提示：点自己的格子可推进状态与评论；分派只有所有者和管理员能做。</template>
          受限成员角色后端尚未接通，当前按普通成员权限显示。
        </p>
      </template>
    </template>

    <div v-if="cur" class="veil" @click.self="drawerKey = ''">
      <aside class="panel" role="dialog" aria-modal="true" :aria-label="cur.row.label + ' ' + typeLabel(cur.task.taskType) + '任务'">
        <button class="btn close" aria-label="关闭" @click="drawerKey = ''"><X :size="16" />关闭</button>
        <h3>{{ cur.row.label }} · {{ typeLabel(cur.task.taskType) }}</h3>
        <p class="meta">
          {{ cur.row.meta }} · 状态 {{ statusLabel(cur.task.status) }}
          <template v-if="cur.task.due"> · {{ fmtDue(cur.task.due) }} 截止{{ isOverdue(cur.task) ? "（已逾期）" : "" }}</template>
        </p>
        <button class="btn" @click="openProject(cur.row.doc)">进项目页编辑审阅</button>

        <div class="lbl">负责人（可多选）</div>
        <div v-if="canAssign" class="mem">
          <button
            v-for="m in people"
            :key="m.id"
            :class="{ on: cur.task.assignees.includes(m.id) }"
            :aria-pressed="cur.task.assignees.includes(m.id)"
            :disabled="busy"
            @click="toggleAssignee(m.id)"
          >
            <span class="av" :style="{ background: colorOf(m.id) }">{{ initialOf(m.id) }}</span>{{ m.name }}
          </button>
        </div>
        <p v-else class="note">
          {{ cur.task.assignees.length ? cur.task.assignees.map(nameOf).join("、") : "未指派" }}。分派只有所有者和管理员能做，你不能改负责人。
        </p>

        <div class="lbl">状态</div>
        <div class="sts">
          <button
            v-for="s in STATUSES"
            :key="s.key"
            class="stBtn"
            :class="['s-' + s.key, { on: cur.task.status === s.key }]"
            :disabled="busy || !canSetStatus(cur.task, s.key)"
            :title="canSetStatus(cur.task, s.key) ? '' : statusHint(cur.task, s.key)"
            @click="setStatus(s.key)"
          >{{ s.label }}</button>
        </div>
        <p v-if="role === 'ADMIN'" class="note">管理员可分派与退回，但不能批准完成，只有所有者能批准。</p>
        <p v-else-if="!canAssign && isMine(cur.task)" class="note">这是你的任务：可改制作中 / 提交待批准，看退回意见后改完重交。</p>
        <p v-else-if="!canAssign" class="note">他人任务，只读。</p>

        <div v-if="retakeOpen" class="retakeBox">
          <div class="lbl">退回意见（必填）</div>
          <textarea v-model="retakeText" rows="3" placeholder="写清要改什么" aria-label="退回意见" />
          <div class="row" style="margin-top:10px">
            <button class="btn pri" :disabled="!retakeText.trim() || busy" @click="confirmRetake">确认退回</button>
            <button class="btn" @click="retakeOpen = false">取消</button>
          </div>
        </div>

        <div class="lbl">截止日期</div>
        <DatePicker
          v-if="canAssign"
          :model-value="cur.task.due"
          :disabled="busy"
          aria-label="截止日期"
          placeholder="未设置"
          @update:model-value="setDue"
        />
        <p v-else class="note">{{ cur.task.due ? fmtDue(cur.task.due) + " 截止" : "未设置" }}。截止只有所有者和管理员能改。</p>

        <div class="lbl">评论</div>
        <div v-for="(c, i) in cur.task.comments" :key="i" class="cmt">
          <b>{{ nameOf(c.author) }}</b><span class="note"> · {{ fmtAt(c.at) }}</span>
          <div>{{ c.text }}</div>
        </div>
        <p v-if="!cur.task.comments.length" class="note">暂无评论。</p>
        <input
          v-if="canAssign || isMine(cur.task)"
          v-model="commentText"
          type="text"
          placeholder="写评论，回车发送"
          aria-label="写评论"
          :disabled="busy"
          @keydown="onCommentKey"
        />
      </aside>
    </div>
  </section>
</template>
<style scoped>
.tm{--ds-accent:#315bdb;--ds-accent-soft:#edf2ff;--ds-ink:#242423;--ds-muted:#5f5f58;--ds-line:rgba(36,36,35,.12);color:#242423;border-radius:20px;padding:18px;box-sizing:border-box;font-size:15px;background:radial-gradient(600px 300px at 15% 0%,rgba(49,91,219,.10),transparent),radial-gradient(500px 260px at 90% 10%,rgba(90,160,110,.10),transparent),linear-gradient(160deg,#f4f6fb,#f6f6f1 55%,#f2f4ef)}
.tm.embedded{padding:14px}
.tm *{box-sizing:border-box}
.tm button,.tm input,.tm select,.tm textarea{font:inherit;color:#242423}
.tm button{cursor:pointer}
.tm button:disabled{opacity:.45;cursor:not-allowed}
.tm :focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.head strong{font-size:19px;color:#242423}
.head small{font-size:12px;color:#5f5f58}
.grow{flex:1}
.sub{font-size:13px;color:#5f5f58;line-height:1.6;margin:0 0 14px}
.note{font-size:13px;color:#5f5f58;line-height:1.6}
.toast{background:#242423;color:#fff;border-radius:12px;padding:10px 16px;font-size:15px;margin:0 0 12px}
.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}
.seg{display:inline-flex;background:rgba(255,255,255,.75);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid var(--ds-line);border-radius:999px;padding:3px}
.seg button{border:0;background:none;border-radius:999px;padding:7px 16px;font-size:15px;color:#242423;min-height:38px;transition:all .22s cubic-bezier(.22,1,.36,1)}
.seg button.on{background:#242423;color:#fff;font-weight:600}
.chip{border:1px solid #dcdcd2;background:#fff;border-radius:999px;padding:7px 13px;font-size:13px;min-height:38px;color:#242423}
.chip.on{background:#edf2ff;border-color:#315bdb;color:#315bdb;font-weight:600}
.bar select{font-size:13px;color:#242423;border:1px solid #dcdcd2;border-radius:999px;padding:8px 10px;background:#fff;min-height:38px}
.perm{background:#edf2ff;border:1px solid #c9d8fb;color:#274a9e;border-radius:12px;padding:9px 13px;font-size:13px;margin:0 0 12px;line-height:1.6}
.glass{background:rgba(255,255,255,.79);border:1px solid #e6e6dd;border-radius:18px;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 8px 28px rgba(36,36,35,.05);padding:14px}
.scroll{overflow-x:auto}
.tm table{border-collapse:separate;border-spacing:6px;min-width:760px;width:100%}
.tm th{font-size:13px;color:#5f5f58;text-align:left;padding:2px 6px;font-weight:600}
.rowh{min-width:160px}
.rowh button{border:0;background:transparent;text-align:left;padding:6px 2px;font-size:15px;color:#242423;min-height:40px}
.rowh small{display:block;color:#5f5f58;font-size:13px;margin-top:2px}
.cell{width:100%;min-height:52px;border:1px solid transparent;border-radius:12px;padding:7px 9px;text-align:left;font-size:13px;display:flex;align-items:center;gap:7px;flex-wrap:wrap;transition:all .2s cubic-bezier(.22,1,.36,1)}
.cell:hover{transform:translateY(-1px);box-shadow:0 6px 16px rgba(36,36,35,.08)}
.cell.sel{outline:2px solid #315bdb;outline-offset:1px}
.s-unassigned{background:#f0efe8;color:#5f5f58}
.s-doing{background:#e3ecff;color:#274a9e}
.s-review{background:#fdf0d3;color:#8a5a12}
.s-retake{background:#fbe3e0;color:#a03a32}
.s-done{background:#e0f2e4;color:#27663a}
.avas{display:inline-flex;align-items:center}
.av{width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff;flex:none}
.avas .av{margin-right:-6px;border:2px solid #fff}
.more{font-size:12px;margin-left:10px;color:#5f5f58}
.cmtN{display:inline-flex;align-items:center;gap:3px;font-size:12px}
.due{margin-left:auto;font-size:12px;color:#5f5f58;white-space:nowrap}
.due.late{color:#c0453e;font-weight:700}
.dash{color:#b9b9ae;font-size:13px;padding:0 8px}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:13px;color:#5f5f58;margin-top:10px}
.dot{width:10px;height:10px;border-radius:3px;display:inline-block;margin-right:4px}
.work{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:12px}
.wcard{background:rgba(255,255,255,.79);border:1px solid #e6e6dd;border-radius:14px;padding:10px 12px;font-size:13px;color:#242423}
.wcard .av{vertical-align:-7px;margin-right:6px}
.track{height:8px;background:#eeeeea;border-radius:99px;overflow:hidden;margin-top:7px}
.fill{height:100%;background:#315bdb;border-radius:99px;transition:width .28s cubic-bezier(.22,1,.36,1)}
.todo{display:flex;flex-direction:column;gap:8px}
.trow{display:flex;gap:10px;align-items:center}
.tmain{flex:1;display:flex;gap:10px;align-items:center;background:#fff;border:1px solid #e6e6dd;border-radius:12px;padding:10px 12px;font-size:14px;text-align:left;color:#242423;min-height:48px;flex-wrap:wrap}
.tmain:hover{border-color:#315bdb}
.pill{border-radius:999px;padding:2px 9px;font-size:12px;font-weight:600;white-space:nowrap}
.batch{position:sticky;bottom:10px;margin-top:12px;background:#242423;color:#fff;border-radius:14px;padding:10px 14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:14px;z-index:20}
.batch select{background:#fff;color:#242423;border:1px solid #dcdcd2;border-radius:999px;padding:8px 10px;font-size:13px;min-height:38px}
.batchGo{background:#fff;color:#242423;border:0;border-radius:999px;padding:9px 16px;font-size:14px;font-weight:600;min-height:40px}
.batchClear{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5);border-radius:999px;padding:9px 16px;font-size:14px;min-height:40px}
.btn{border:1px solid var(--ds-line);background:#fff;border-radius:999px;padding:8px 16px;font-size:15px;color:#242423;font-weight:600;min-height:40px;display:inline-flex;gap:6px;align-items:center}
.btn.pri{background:#315bdb;color:#fff;border-color:#315bdb}
.person{display:grid;grid-template-columns:1fr 1.3fr 1fr 1fr;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--ds-line);color:#242423}
.person input,.tm form input{color:#242423;border:1px solid var(--ds-line);border-radius:10px;padding:8px 10px;background:#fff;min-height:40px;min-width:0}
.tm form{margin:12px 0}
.veil{position:fixed;inset:0;background:rgba(36,36,35,.33);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);z-index:80}
.panel{position:absolute;right:0;top:0;bottom:0;width:min(380px,94vw);background:#fff;border-radius:20px 0 0 20px;padding:18px;overflow:auto;color:#242423;box-shadow:-18px 0 50px rgba(36,36,35,.18)}
.panel h3{margin:0 0 4px;font-size:17px;color:#242423}
.panel .meta{font-size:13px;color:#5f5f58;margin:0 0 12px;line-height:1.6}
.panel .close{float:right}
.lbl{font-size:13px;font-weight:600;color:#5f5f58;margin:16px 0 7px}
.mem{display:flex;gap:7px;flex-wrap:wrap}
.mem button{border:1px solid #dcdcd2;background:#fff;border-radius:999px;padding:6px 12px 6px 7px;font-size:13px;min-height:38px;display:flex;gap:6px;align-items:center;color:#242423}
.mem button.on{background:#edf2ff;border-color:#315bdb;color:#315bdb;font-weight:600}
.sts{display:flex;gap:7px;flex-wrap:wrap}
.stBtn{border:1px solid transparent;border-radius:999px;padding:7px 12px;font-size:13px;min-height:38px}
.stBtn.on{outline:2px solid #242423;outline-offset:1px;font-weight:600}
.retakeBox textarea{width:100%;font-size:14px;color:#242423;border:1px solid #dcdcd2;border-radius:12px;padding:9px 11px;background:#fff;resize:vertical}
.cmt{background:#f7f7f2;border-radius:12px;padding:9px 11px;font-size:13px;margin-bottom:7px;color:#242423;line-height:1.6;overflow-wrap:anywhere}
.panel input[type=text]{width:100%;font-size:14px;color:#242423;border:1px solid #dcdcd2;border-radius:12px;padding:9px 11px;background:#fff;min-height:42px;margin-top:8px}
@media(max-width:640px){.tm{padding:12px}.person{grid-template-columns:1fr 1fr}.seg button{padding:7px 12px}}
@media(prefers-reduced-motion:reduce){.tm *{transition:none!important;animation:none!important}}
</style>
