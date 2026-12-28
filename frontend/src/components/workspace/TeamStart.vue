<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { Users, MessageSquare, X, Check } from "lucide-vue-next";
import { useStudio } from "../../store";
import type { Doc } from "../../service";
import { useRouter } from "vue-router";
import { api, demo } from "../../api/client";
import { active, roster } from "../../api/spaces";
import { user } from "../../api/auth";
import { applyVersionResult, flush, suppressNextSave } from "../../api/workspace";
import DatePicker from "../ui/DatePicker.vue";
import { src } from "../../storage/media";

/* 小团队分工（2026-12-27 Julian 授权大胆删除，谷歌六技能逐项）：
   gemini-frontend-design：一个文档一行，负责人/审阅人/状态/截止一眼看清，下一步动作只有一个主按钮；
   DESIGN.md：沿用 ds token（--ds-accent #315bdb、墨色 #242423、次级 #5f5f58），字号颜色全部写死量测；
   Atmospheric Glass 浅色：白玻璃行卡 + 浅渐变氛围，不用深色；
   modern-web-guidance：backdrop-filter、focus-visible、reduced-motion、菜单 Esc 关闭；
   a11y-debugging：aria-label/pressed、焦点环、触控目标 ≥38px、状态不只靠颜色（带文字）；
   Learn Responsive Design：桌面一行横排，窄屏堆叠，横向溢出 0。
   数据：文档级 assignment{owner,reviewer,due}+doc.status 真实保存，经 /frame/doc-tasks 后端强制三档权限；
   状态存储沿用现有值（草稿=待开始、审阅中=待审阅、要求修改=已打回），不改首页/版本语义。 */
const props = defineProps<{ members?: boolean; projectId?: string; embedded?: boolean }>();
const router = useRouter();
const store = useStudio();
const actor = computed(() => (demo ? "me" : user.value?.id || ""));
type Role = "OWNER" | "ADMIN" | "MEMBER";
const role = computed<Role>(() =>
  demo ? "OWNER" : ((active.value?.role || roster.value.find((m) => m.id === actor.value)?.role || "MEMBER") as Role),
);
const canAssign = computed(() => role.value === "OWNER" || role.value === "ADMIN");
const canApprove = computed(() => role.value === "OWNER");
const permText = computed(() =>
  role.value === "OWNER"
    ? "所有者：分派负责人与审阅人，审阅提交，通过或打回；已完成可打回重做。"
    : role.value === "ADMIN"
      ? "管理员：分派负责人与审阅人，审阅提交可打回，不能通过——只有所有者能通过。"
      : "成员：推进分派给自己的文档，提交后待审阅，被打回修改再提交。不能分派。",
);
function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
type Team = { people: { name: string; job: string; id: string; role?: string }[] };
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
            { name: "我", job: "项目经理", id: "me", role: "OWNER" },
            { name: "小满", job: "编剧", id: "writer", role: "ADMIN" },
            { name: "林川", job: "分镜师", id: "artist", role: "MEMBER" },
          ],
        };
      })(),
);
watch(demoPeople, (value) => {
  if (!demo) return;
  try { localStorage.setItem(peopleKey, JSON.stringify(value)); }
  catch { say("空间不足，成员未保存"); }
}, { deep: true });
const people = computed(() =>
  demo ? demoPeople.value.people : roster.value.map((m) => ({ id: m.id, name: m.displayName, job: m.job, role: m.role })),
);
const nameOf = (id: string) => people.value.find((m) => m.id === id)?.name || (id ? "已离开成员" : "未分派");
const jobOf = (id: string) => people.value.find((m) => m.id === id)?.job || "";
const roleLabelOf = (id: string) => {
  const r = people.value.find((m) => m.id === id)?.role;
  return r === "OWNER" ? "所有者" : r === "ADMIN" ? "管理员" : r === "MEMBER" ? "成员" : "";
};
const titleOf = (id: string) => [roleLabelOf(id), jobOf(id)].filter(Boolean).join("·") || "未设置职位";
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
const thumbOf = (d: Doc) => d.shots.find((s) => s.images?.[0])?.images[0] || "";
const commentCount = (d: Doc) =>
  (d.comments?.length || 0) + d.shots.reduce((n, s) => n + (s.comments?.length || 0), 0);
const assignOf = (d: Doc) => d.assignment || { owner: "", reviewer: "", due: "" };
const statusLabel = (d: Doc) =>
  d.status === "制作中" ? "制作中"
  : d.status === "审阅中" ? "待审阅"
  : d.status === "要求修改" ? "已打回"
  : d.status === "已完成" ? "已完成"
  : assignOf(d).owner ? "待开始" : "待分派";
const statusCls = (d: Doc) =>
  d.status === "制作中" ? "doing"
  : d.status === "审阅中" ? "review"
  : d.status === "要求修改" ? "retake"
  : d.status === "已完成" ? "done" : "todo";
const isOverdue = (d: Doc) => d.status !== "已完成" && !!assignOf(d).due && assignOf(d).due < today();
type Act = { id: string; label: string; cls: string };
const selfReview = (d: Doc) => !!assignOf(d).owner && assignOf(d).owner === assignOf(d).reviewer;
const actionsOf = (d: Doc): Act[] => {
  const acts: Act[] = [];
  const mine = !!actor.value && assignOf(d).owner === actor.value;
  const reviewer = !!actor.value && assignOf(d).reviewer === actor.value;
  if (selfReview(d)) return acts;
  if (mine && (d.status === "草稿" || !d.status)) acts.push({ id: "edit", label: "开始制作", cls: "pri" });
  if (mine && d.status === "要求修改") acts.push({ id: "edit", label: "开始修改", cls: "pri" });
  if (mine && d.status === "制作中") acts.push({ id: "submit", label: "提交审阅", cls: "pri" });
  if (!mine && d.status === "审阅中" && canApprove.value) acts.push({ id: "approve", label: "通过", cls: "approve" });
  if (!mine && d.status === "审阅中" && (reviewer || canApprove.value)) acts.push({ id: "retake", label: "打回", cls: "danger" });
  if (!mine && d.status === "已完成" && canApprove.value) acts.push({ id: "retake", label: "打回重做", cls: "danger" });
  return acts;
};
const waitHintOf = (d: Doc): string => {
  const mine = !!actor.value && assignOf(d).owner === actor.value;
  const reviewer = !!actor.value && assignOf(d).reviewer === actor.value;
  if (selfReview(d)) return "自审状态：负责人与审阅人同一人，请改审阅人后再推进";
  if (!mine && d.status === "要求修改" && (reviewer || canAssign.value)) return "等待负责人修改";
  if (mine && d.status === "审阅中") return "等待审阅";
  if (!mine && d.status === "制作中" && (reviewer || canAssign.value)) return "等待负责人提交";
  return "";
};
const busyIds = ref<Set<string>>(new Set());
type Patch = { owner?: string; reviewer?: string; due?: string; action?: string; comment?: string };
async function save(d: Doc, patch: Patch): Promise<boolean> {
  if (busyIds.value.has(d.id)) return false;
  busyIds.value = new Set(busyIds.value).add(d.id);
  try {
    const cur = assignOf(d);
    const next = {
      owner: patch.owner ?? cur.owner,
      reviewer: patch.reviewer ?? cur.reviewer,
      due: patch.due ?? cur.due,
    };
    if (demo) {
      d.assignment = next;
      if (patch.action === "edit") d.status = "制作中";
      if (patch.action === "submit") d.status = "审阅中";
      if (patch.action === "approve") d.status = "已完成";
      if (patch.action === "retake") {
        d.status = "要求修改";
        d.comments = [...(d.comments || []), {
          text: patch.comment || "", done: false, offset: null,
          authorId: actor.value, createdAt: Date.now(), version: d.version || 1,
        }];
      }
      store.touch(d);
    } else {
      await flush(store.d);
      const saved = await api<{
        status: string;
        assignment: { owner: string; reviewer: string; due: string };
        revision: number;
      }>("/frame/doc-tasks", "PUT", {
        docId: d.id,
        owner: next.owner,
        reviewer: next.reviewer,
        due: next.due,
        ...(patch.action ? { action: patch.action } : {}),
        ...(patch.comment ? { comment: patch.comment } : {}),
        title: (projectOf(d)?.name ? projectOf(d)!.name + " · " : "") + d.name,
      });
      suppressNextSave();
      d.assignment = saved.assignment;
      d.status = saved.status;
      if (patch.action === "retake" && patch.comment)
        d.comments = [...(d.comments || []), {
          text: patch.comment, done: false, offset: null,
          authorId: actor.value, createdAt: Date.now(), version: d.version || 1,
        }];
      applyVersionResult(saved.revision, d);
    }
    return true;
  } catch (e) {
    say("保存失败：" + (e instanceof Error ? e.message : "请重试") + "。本次修改未生效。");
    return false;
  } finally {
    const next = new Set(busyIds.value);
    next.delete(d.id);
    busyIds.value = next;
  }
}
const menu = ref<{ docId: string; field: "owner" | "reviewer" } | null>(null);
function toggleMenu(d: Doc, field: "owner" | "reviewer") {
  if (!canAssign.value) { say("分派只有所有者和管理员能做。"); return; }
  menu.value = menu.value?.docId === d.id && menu.value.field === field ? null : { docId: d.id, field };
}
async function pickPerson(d: Doc, field: "owner" | "reviewer", id: string) {
  menu.value = null;
  if (assignOf(d)[field] === id) return;
  const other = field === "owner" ? assignOf(d).reviewer : assignOf(d).owner;
  if (id && id === other) { say("负责人与审阅人不能是同一人，请换一位审阅人。"); return; }
  if (await save(d, { [field]: id }))
    say(id
      ? "已分派" + (field === "owner" ? "负责人 " : "审阅人 ") + nameOf(id) + "（" + titleOf(id) + "），已通知。"
      : (field === "owner" ? "负责人已取消。" : "审阅人已取消。"));
}
async function setDue(d: Doc, due: string) {
  if (!canAssign.value) { say("截止日期只有所有者和管理员能改。"); return; }
  if (assignOf(d).due === due) return;
  if (await save(d, { due })) say(due ? "截止已设为 " + due + "。" : "截止已清除。");
}
const retakeDocId = ref("");
const retakeText = ref("");
async function runAction(d: Doc, a: Act) {
  if (a.id === "retake") {
    retakeDocId.value = retakeDocId.value === d.id ? "" : d.id;
    retakeText.value = "";
    return;
  }
  if (await save(d, { action: a.id }))
    say(a.id === "edit" ? "已开始，状态制作中。"
      : a.id === "submit" ? "已提交待审阅，已通知审阅人与上级。"
      : "已通过，状态已完成，已通知负责人。");
}
async function confirmRetake(d: Doc) {
  const text = retakeText.value.trim();
  if (!text) return;
  if (await save(d, { action: "retake", comment: text })) {
    retakeDocId.value = "";
    retakeText.value = "";
    say("已打回，意见已记入文档评论并通知负责人。");
  }
}
const view = ref<"docs" | "todo" | "notice">("docs");
const todoGroups = computed(() => {
  const retake = docs.value.filter((d) => assignOf(d).owner === actor.value && d.status === "要求修改");
  const review = docs.value.filter(
    (d) => d.status === "审阅中" && assignOf(d).owner !== actor.value && (assignOf(d).reviewer === actor.value || canApprove.value) && !retake.includes(d),
  );
  const mine = docs.value.filter(
    (d) => assignOf(d).owner === actor.value && d.status !== "已完成" && !retake.includes(d) && !review.includes(d),
  );
  const byDue = (a: Doc, b: Doc) =>
    Number(isOverdue(b)) - Number(isOverdue(a)) ||
    (assignOf(a).due || "9999").localeCompare(assignOf(b).due || "9999");
  return [
    { key: "retake", label: "被打回", docs: retake.sort(byDue) },
    { key: "review", label: "待我审阅", docs: review.sort(byDue) },
    { key: "mine", label: "我的任务", docs: mine.sort(byDue) },
  ].filter((g) => g.docs.length);
});
const todoCount = computed(() => todoGroups.value.reduce((n, g) => n + g.docs.length, 0));
type Notice = { id: string; title: string; actor: string; action: string; preview: string; seen: boolean; sent: number; docId: string; shotId?: string };
const notices = ref<Notice[]>([]);
const unread = computed(() => notices.value.filter((n) => !n.seen).length);
async function loadNotices() {
  if (demo) return;
  try {
    const data = await api<{ inbox: Notice[] }>("/frame/inbox");
    notices.value = (data.inbox || []).filter((n) =>
      ["被分派", "待审阅", "被打回", "已通过"].includes(n.action),
    );
  } catch { /* 通知加载失败不挡分工 */ }
}
onMounted(loadNotices);
async function openNotice(n: Notice) {
  if (!n.seen) {
    n.seen = true;
    api("/frame/inbox/seen", "POST", [n.id]).catch(() => {});
  }
  const d = docs.value.find((x) => x.id === n.docId);
  if (d) openProject(d);
  else say(n.action + "：" + n.title);
}
const fmtSent = (sent: number) => {
  const d = new Date(sent);
  return Number.isNaN(d.getTime()) ? "" : d.getMonth() + 1 + "/" + d.getDate() + " " +
    String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
};
const name = ref(""), job = ref("剪辑师");
function add() {
  if (!name.value.trim() || !job.value.trim()) return;
  demoPeople.value.people.push({ id: crypto.randomUUID(), name: name.value.trim(), job: job.value.trim() });
  name.value = "";
}
const memberDocCount = (id: string) =>
  docs.value.filter((d) => assignOf(d).owner === id && d.status !== "已完成").length;
</script>
<template>
  <section class="tm" :class="{ embedded: props.embedded }" @keydown.esc="menu = null; retakeDocId = ''">
    <div class="row head" v-if="!props.embedded">
      <Users /><strong>{{ props.members ? "成员与岗位" : "任务与分工" }}</strong>
      <small>{{ demo ? "本机模拟" : "团队成员" }} · {{ people.length }} 人</small>
      <div class="grow" />
      <button class="btn" @click="router.push(props.members ? '/0' : '/3')">
        {{ props.members ? "返回分工" : "团队管理" }}
      </button>
    </div>
    <p v-if="toast" class="tmToast" role="status">{{ toast }}</p>
    <template v-if="props.members">
      <p class="note">岗位用于分工，不改变账号权限。添加的成员仅用于本机演示，不发送邀请。</p>
      <form class="row addRow" @submit.prevent="add">
        <input v-model="name" placeholder="成员姓名" aria-label="成员姓名" />
        <input v-model="job" placeholder="岗位" aria-label="岗位" />
        <button class="btn pri" type="submit">添加成员</button>
      </form>
      <div class="memberList">
        <div v-for="m in people" :key="m.id" class="memberRow">
          <span class="avatar" :style="{ background: colorOf(m.id) }">{{ initialOf(m.id) }}</span>
          <span class="memberMain"><strong>{{ m.name }}</strong><small>{{ titleOf(m.id) }}</small></span>
          <small class="memberMeta">负责 {{ memberDocCount(m.id) }} 个文档</small>
        </div>
      </div>
    </template>
    <template v-else>
      <div class="toolbar">
        <div class="seg" role="tablist" aria-label="分工视图">
          <button role="tab" :aria-selected="view === 'docs'" :class="{ on: view === 'docs' }" @click="view = 'docs'">分工</button>
          <button role="tab" :aria-selected="view === 'todo'" :class="{ on: view === 'todo' }" @click="view = 'todo'">
            我的待办<span v-if="todoCount" class="badge">{{ todoCount }}</span>
          </button>
          <button role="tab" :aria-selected="view === 'notice'" :class="{ on: view === 'notice' }" @click="view = 'notice'; loadNotices()">
            通知<span v-if="unread" class="badge hot">{{ unread }}</span>
          </button>
        </div>
        <p class="perm">{{ permText }}点文档行进项目页编辑与审阅。</p>
      </div>
      <template v-if="view === 'notice'">
        <p v-if="demo" class="empty">演示模式不发送通知；正式团队空间里被分派、待审阅、被打回、已通过会在这里出现。</p>
        <p v-else-if="!notices.length" class="empty">暂无通知。被分派、待审阅、被打回、已通过会在这里出现。</p>
        <div v-else class="noticeList">
          <button v-for="n in notices" :key="n.id" class="notice" :class="{ seen: n.seen }" @click="openNotice(n)">
            <span class="dot" :class="{ hot: !n.seen }" />
            <span class="noticeMain">
              <strong>{{ n.action }} · {{ n.title }}</strong>
              <small>{{ n.actor }}<template v-if="n.preview"> · {{ n.preview }}</template></small>
            </span>
            <small class="noticeTime">{{ fmtSent(n.sent) }}</small>
          </button>
        </div>
      </template>
      <template v-else>
        <p v-if="view === 'docs' && !docs.length" class="empty">还没有文档。在项目页新建分镜或脚本后，这里按文档分派负责人。</p>
        <p v-if="view === 'todo' && !todoGroups.length" class="empty">待办已清空。分派给你的文档、待你审阅和被打回的文档会出现在这里。</p>
        <template v-for="group in view === 'todo' ? todoGroups : [{ key: 'all', label: '', docs }]" :key="group.key">
          <h3 v-if="group.label" class="groupTitle">{{ group.label }}<span>{{ group.docs.length }}</span></h3>
          <div class="docList">
            <article v-for="d in group.docs" :key="d.id" class="docRow" :class="{ busy: busyIds.has(d.id) }">
              <button class="docMain" :aria-label="'打开项目页：' + d.name" @click="openProject(d)">
                <span class="thumb">
                  <img v-if="thumbOf(d)" :src="src(thumbOf(d))" alt="" draggable="false" />
                  <span v-else class="thumbFallback">{{ d.type === "脚本" ? "稿" : "镜" }}</span>
                </span>
                <span class="docText">
                  <strong>{{ d.name }}</strong>
                  <small>{{ projectOf(d)?.name || "未归项目" }} · {{ d.type }} · {{ d.shots.length }} 镜头</small>
                </span>
              </button>
              <div class="peopleCell">
                <div class="personWrap">
                  <span class="cellLabel">负责人</span>
                  <button class="personBtn" :disabled="busyIds.has(d.id)"
                    :aria-label="'负责人 ' + nameOf(assignOf(d).owner) + ' ' + titleOf(assignOf(d).owner) + (canAssign ? '，点击换人' : '')"
                    :aria-expanded="menu?.docId === d.id && menu.field === 'owner'"
                    @click.stop="toggleMenu(d, 'owner')">
                    <span class="avatar" :class="{ empty: !assignOf(d).owner }"
                      :style="assignOf(d).owner ? { background: colorOf(assignOf(d).owner) } : undefined">
                      {{ assignOf(d).owner ? initialOf(assignOf(d).owner) : "+" }}
                    </span>
                    <span class="personText">
                      <strong>{{ nameOf(assignOf(d).owner) }}</strong>
                      <small v-if="assignOf(d).owner">{{ titleOf(assignOf(d).owner) }}</small>
                    </span>
                  </button>
                  <div v-if="menu?.docId === d.id && menu.field === 'owner'" class="menu" role="menu" aria-label="选择负责人">
                    <button v-for="m in people" :key="m.id" role="menuitem" @click.stop="pickPerson(d, 'owner', m.id)">
                      <span class="avatar sm" :style="{ background: colorOf(m.id) }">{{ initialOf(m.id) }}</span>
                      <span class="menuText"><strong>{{ m.name }}</strong><small>{{ titleOf(m.id) }}</small></span>
                      <Check v-if="assignOf(d).owner === m.id" class="check" />
                    </button>
                    <button v-if="assignOf(d).owner" role="menuitem" class="clear" @click.stop="pickPerson(d, 'owner', '')">
                      <X class="check" /><span class="menuText"><strong>取消分派</strong></span>
                    </button>
                  </div>
                </div>
                <div class="personWrap">
                  <span class="cellLabel">审阅人</span>
                  <button class="personBtn" :disabled="busyIds.has(d.id)"
                    :aria-label="'审阅人 ' + nameOf(assignOf(d).reviewer) + ' ' + titleOf(assignOf(d).reviewer) + (canAssign ? '，点击换人' : '')"
                    :aria-expanded="menu?.docId === d.id && menu.field === 'reviewer'"
                    @click.stop="toggleMenu(d, 'reviewer')">
                    <span class="avatar" :class="{ empty: !assignOf(d).reviewer }"
                      :style="assignOf(d).reviewer ? { background: colorOf(assignOf(d).reviewer) } : undefined">
                      {{ assignOf(d).reviewer ? initialOf(assignOf(d).reviewer) : "+" }}
                    </span>
                    <span class="personText">
                      <strong>{{ assignOf(d).reviewer ? nameOf(assignOf(d).reviewer) : "未设置" }}</strong>
                      <small v-if="assignOf(d).reviewer">{{ titleOf(assignOf(d).reviewer) }}</small>
                    </span>
                  </button>
                  <div v-if="menu?.docId === d.id && menu.field === 'reviewer'" class="menu" role="menu" aria-label="选择审阅人">
                    <button v-for="m in people" :key="m.id" role="menuitem" @click.stop="pickPerson(d, 'reviewer', m.id)">
                      <span class="avatar sm" :style="{ background: colorOf(m.id) }">{{ initialOf(m.id) }}</span>
                      <span class="menuText"><strong>{{ m.name }}</strong><small>{{ titleOf(m.id) }}</small></span>
                      <Check v-if="assignOf(d).reviewer === m.id" class="check" />
                    </button>
                    <button v-if="assignOf(d).reviewer" role="menuitem" class="clear" @click.stop="pickPerson(d, 'reviewer', '')">
                      <X class="check" /><span class="menuText"><strong>取消审阅人</strong></span>
                    </button>
                  </div>
                </div>
              </div>
              <div class="statusCell">
                <span class="pill" :class="statusCls(d)">{{ statusLabel(d) }}</span>
                <span class="commentCount" :aria-label="commentCount(d) + ' 条评论'">
                  <MessageSquare class="cIcon" />{{ commentCount(d) }}
                </span>
                <div class="actions">
                  <button v-for="a in actionsOf(d)" :key="a.id" class="btn sm" :class="a.cls"
                    :disabled="busyIds.has(d.id)" @click.stop="runAction(d, a)">{{ a.label }}</button>
                  <span v-if="waitHintOf(d)" class="waitHint" :class="{ self: selfReview(d) }">{{ waitHintOf(d) }}</span>
                </div>
              </div>
              <div class="dueCell">
                <span class="cellLabel">截止</span>
                <span :class="{ overdue: isOverdue(d) }">
                  <DatePicker :model-value="assignOf(d).due" placeholder="未设置"
                    @update:model-value="setDue(d, $event)" />
                </span>
                <small v-if="isOverdue(d)" class="overdueText">已逾期</small>
              </div>
              <div v-if="retakeDocId === d.id" class="retakeBox">
                <label :for="'retake-' + d.id">打回意见（必填，会记入文档评论）</label>
                <textarea :id="'retake-' + d.id" v-model="retakeText" rows="3"
                  placeholder="写清要改什么，负责人会收到通知" />
                <div class="retakeActions">
                  <button class="btn" @click="retakeDocId = ''">取消</button>
                  <button class="btn dangerSolid" :disabled="!retakeText.trim() || busyIds.has(d.id)"
                    @click="confirmRetake(d)">确认打回</button>
                </div>
              </div>
            </article>
          </div>
        </template>
      </template>
    </template>
  </section>
</template>
<style scoped>
.tm { color: #242423; font-size: 15px; }
.tm button:focus-visible, .tm input:focus-visible, .tm textarea:focus-visible {
  outline: 2px solid #315bdb; outline-offset: 2px;
}
.row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.head { margin-bottom: 12px; }
.head strong { font-size: 17px; color: #242423; }
.head small, .note, .perm { font-size: 13px; color: #5f5f58; }
.grow { flex: 1; }
.tmToast {
  position: sticky; top: 8px; left: auto; bottom: auto; transform: none; pointer-events: auto;
  z-index: 40; margin: 0 0 12px; padding: 10px 14px;
  background: rgba(255,255,255,.92); backdrop-filter: blur(14px); color: #242423; border: 1px solid rgba(49,91,219,.28); box-shadow: 0 10px 30px rgba(36,36,35,.12); border-radius: 12px; font-size: 14px; font-weight: 600;
}
.btn {
  min-height: 38px; padding: 7px 14px; border-radius: 999px; cursor: pointer;
  border: 1px solid rgba(36,36,35,.16); background: #fff; color: #242423; font-size: 14px;
  white-space: nowrap; transition: transform .18s cubic-bezier(.22,1,.36,1), background .18s;
}
.btn:hover:not(:disabled) { transform: translateY(-1px); }
.btn:disabled { opacity: .45; cursor: not-allowed; }
.btn.pri { background: #315bdb; border-color: #315bdb; color: #fff; font-weight: 700; }
.btn.approve { background: #2e7d46; border-color: #2e7d46; color: #fff; font-weight: 700; }
.btn.danger { background: #fff; border-color: rgba(192,69,62,.45); color: #c0453e; font-weight: 700; }
.btn.dangerSolid { background: #c0453e; border-color: #c0453e; color: #fff; font-weight: 700; }
.btn.sm { min-height: 38px; padding: 6px 12px; font-size: 14px; }
.toolbar { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 14px; }
.seg {
  display: flex; gap: 4px; padding: 4px; border-radius: 999px; max-width: 100%;
  background: rgba(255,255,255,.72); backdrop-filter: blur(12px);
  border: 1px solid rgba(36,36,35,.08);
}
.seg button {
  border: none; background: transparent; border-radius: 999px; padding: 8px 16px;
  font-size: 15px; color: #242423; cursor: pointer; min-height: 40px; white-space: nowrap;
  display: inline-flex; align-items: center; gap: 6px;
}
.seg button.on { background: #315bdb; color: #fff; font-weight: 700; }
.badge {
  min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; font-size: 12px;
  background: rgba(36,36,35,.12); color: #242423; display: inline-flex; align-items: center; justify-content: center;
}
.seg button.on .badge { background: rgba(255,255,255,.24); color: #fff; }
.badge.hot { background: #c0453e; color: #fff; }
.perm { margin: 0; flex: 1; min-width: 220px; }
.empty {
  margin: 0; padding: 28px 18px; text-align: center; font-size: 14px; color: #5f5f58;
  border: 1px dashed rgba(36,36,35,.2); border-radius: 16px; background: rgba(255,255,255,.55);
}
.groupTitle { font-size: 15px; color: #242423; margin: 18px 0 10px; display: flex; gap: 8px; align-items: center; }
.groupTitle span { font-size: 12px; color: #5f5f58; background: rgba(36,36,35,.08); border-radius: 999px; padding: 2px 8px; }
.docList { display: grid; gap: 10px; }
.docRow {
  display: grid; grid-template-columns: minmax(230px, 1.4fr) minmax(300px, 1.3fr) minmax(170px, .8fr) 168px;
  gap: 14px; align-items: center; padding: 12px 14px; border-radius: 16px;
  background: rgba(255,255,255,.78); backdrop-filter: blur(14px);
  border: 1px solid rgba(36,36,35,.08); box-shadow: 0 6px 24px rgba(36,36,35,.05);
}
.docRow.busy { opacity: .65; }
.docMain {
  color: #242423; font-size: 14px;
  display: flex; align-items: center; gap: 12px; min-width: 0; text-align: left;
  border: none; background: transparent; cursor: pointer; padding: 0; min-height: 38px;
}
.thumb {
  flex: 0 0 112px; width: 112px; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden;
  background: linear-gradient(135deg, #dfe7fb, #f3e9d8); display: flex; align-items: center; justify-content: center;
}
.thumb img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
.thumbFallback { font-size: 20px; font-weight: 700; color: #5f5f58; }
.docText { display: grid; gap: 3px; min-width: 0; }
.docText strong { font-size: 15px; color: #242423; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.docText small { font-size: 13px; color: #5f5f58; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.peopleCell { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; min-width: 0; }
.personWrap { position: relative; display: grid; gap: 4px; min-width: 0; }
.cellLabel { font-size: 12px; color: #5f5f58; }
.personBtn {
  color: #242423; font-size: 14px;
  display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 42px; padding: 4px 8px 4px 4px;
  border: 1px solid transparent; border-radius: 999px; background: transparent; cursor: pointer; text-align: left;
}
.personBtn:hover { background: rgba(49,91,219,.07); border-color: rgba(49,91,219,.18); }
.avatar {
  flex: 0 0 34px; width: 34px; height: 34px; border-radius: 50%; color: #fff;
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 14px; font-weight: 700; background: #315bdb;
}
.avatar.sm { flex-basis: 28px; width: 28px; height: 28px; font-size: 12px; }
.avatar.empty { background: rgba(36,36,35,.08); color: #5f5f58; border: 1px dashed rgba(36,36,35,.28); }
.personText { display: grid; min-width: 0; }
.personText strong { font-size: 14px; color: #242423; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.personText small { font-size: 12px; color: #5f5f58; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.menu {
  position: absolute; top: calc(100% + 6px); left: 0; z-index: 50;
  width: min(280px, calc(100vw - 48px)); box-sizing: border-box; padding: 6px;
  background: rgba(255,255,255,.96); backdrop-filter: blur(18px);
  border: 1px solid rgba(36,36,35,.1); border-radius: 14px;
  box-shadow: 0 18px 44px rgba(36,36,35,.16); display: grid; gap: 2px;
}
.menu button {
  color: #242423; font-size: 14px;
  display: flex; align-items: center; gap: 9px; width: 100%; box-sizing: border-box;
  min-height: 42px; padding: 6px 9px; border: none; border-radius: 10px;
  background: transparent; cursor: pointer; text-align: left; white-space: normal;
}
.menu button:hover { background: rgba(49,91,219,.08); }
.menuText { display: grid; min-width: 0; flex: 1; }
.menuText strong { font-size: 14px; color: #242423; }
.menuText small { font-size: 12px; color: #5f5f58; }
.check { width: 17px; height: 17px; color: #315bdb; flex: 0 0 auto; }
.menu .clear strong { color: #c0453e; }
.menu .clear .check { color: #c0453e; }
.statusCell { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.pill { font-size: 13px; font-weight: 700; border-radius: 999px; padding: 4px 11px; white-space: nowrap; }
.pill.todo { background: rgba(36,36,35,.08); color: #242423; }
.pill.doing { background: rgba(49,91,219,.13); color: #315bdb; }
.pill.review { background: rgba(176,106,30,.16); color: #8a5212; }
.pill.retake { background: rgba(192,69,62,.13); color: #c0453e; }
.pill.done { background: rgba(46,125,70,.14); color: #2e7d46; }
.commentCount { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: #5f5f58; }
.cIcon { width: 15px; height: 15px; }
.actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.waitHint { font-size: 13px; color: #5f5f58; }
.waitHint.self { color: #8a5212; font-weight: 700; }
.dueCell { display: grid; gap: 4px; min-width: 0; }
.dueCell .overdue :deep(button) { color: #c0453e; font-weight: 700; }
.overdueText { font-size: 12px; color: #c0453e; font-weight: 700; }
.retakeBox {
  grid-column: 1 / -1; display: grid; gap: 8px; padding: 12px;
  border-radius: 12px; background: rgba(192,69,62,.06); border: 1px solid rgba(192,69,62,.18);
}
.retakeBox label { font-size: 13px; font-weight: 700; color: #242423; }
.retakeBox textarea {
  box-sizing: border-box; width: 100%; padding: 10px 12px; border-radius: 10px; resize: vertical;
  border: 1px solid rgba(36,36,35,.18); background: #fff; color: #242423; font-size: 14px;
}
.retakeActions { display: flex; justify-content: flex-end; gap: 8px; }
.noticeList { display: grid; gap: 8px; }
.notice {
  color: #242423; font-size: 14px;
  display: flex; align-items: center; gap: 11px; width: 100%; box-sizing: border-box;
  padding: 12px 14px; border-radius: 14px; text-align: left; cursor: pointer; min-height: 48px;
  background: rgba(255,255,255,.78); border: 1px solid rgba(36,36,35,.08);
}
.notice.seen { opacity: .72; }
.dot { flex: 0 0 9px; width: 9px; height: 9px; border-radius: 50%; background: rgba(36,36,35,.18); }
.dot.hot { background: #c0453e; }
.noticeMain { display: grid; gap: 2px; flex: 1; min-width: 0; }
.noticeMain strong { font-size: 14px; color: #242423; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.noticeMain small { font-size: 13px; color: #5f5f58; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.noticeTime { font-size: 12px; color: #5f5f58; white-space: nowrap; }
.addRow input {
  min-height: 40px; padding: 8px 12px; border-radius: 10px; font-size: 14px; color: #242423;
  border: 1px solid rgba(36,36,35,.18); background: #fff;
}
.memberList { display: grid; gap: 8px; margin-top: 14px; }
.memberRow {
  display: flex; align-items: center; gap: 11px; padding: 10px 14px; border-radius: 14px;
  background: rgba(255,255,255,.78); border: 1px solid rgba(36,36,35,.08);
}
.memberMain { display: grid; flex: 1; min-width: 0; }
.memberMain strong { font-size: 15px; color: #242423; }
.memberMain small, .memberMeta { font-size: 13px; color: #5f5f58; }
@media (max-width: 1080px) {
  .docRow { grid-template-columns: minmax(220px, 1.3fr) minmax(260px, 1.2fr); }
}
@media (max-width: 640px) {
  .docRow { grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 12px; }
  .thumb { flex-basis: 88px; width: 88px; }
  .peopleCell { grid-template-columns: 1fr 1fr; }
  .perm { min-width: 0; flex-basis: 100%; }
  .seg button { padding: 8px 12px; font-size: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .tm * { transition: none !important; }
}
</style>
