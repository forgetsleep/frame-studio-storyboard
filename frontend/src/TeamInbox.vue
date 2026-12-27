<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { active, team, inbox, refreshInbox } from "./api/spaces";
import { api } from "./api/client";
import { user } from "./api/auth";
import { useStudio } from "./store";
import type { Doc } from "./service";
type Item = {
  id: string;
  docId: string;
  shotId?: string;
  commentId?: string;
  actor: string;
  action: string;
  title: string;
  sent: number;
  seen: boolean;
  preview: string;
};
const props = defineProps<{ show: boolean; docs: Doc[] }>();
const emit = defineEmits<{ count: [number] }>();
const router = useRouter(),
  store = useStudio();
const data = ref<{ inbox: Item[]; activity: Item[] }>({
  inbox: [],
  activity: [],
});
const filter = ref("全部"),
  error = ref(""),
  busy = ref(false);
const types = ["全部", "邀请", "审阅", "评论", "系统"];
const accepts = (type: string) =>
  filter.value === "全部" || filter.value === type;
const reviews = computed(() =>
  props.docs.filter(
    (d) =>
      d.status === "审阅中" &&
      (d.assignment?.reviewer === user.value?.id ||
        store.d.projects
          .find((p) => p.id === d.parent)
          ?.approverIds?.includes(user.value?.id || "")),
  ),
);
const pending = computed(() => data.value.inbox.filter((i) => !i.seen));
const count = computed(
  () => inbox.value.length + reviews.value.length + pending.value.length,
);
watch(count, (n) => emit("count", n), { immediate: true });
let sequence = 0;
async function refresh() {
  if (document.hidden) return;
  const ticket = ++sequence;
  try {
    const [feed] = await Promise.all([
      team.value
        ? api<typeof data.value>("/frame/inbox?activity=" + props.show)
        : Promise.resolve({ activity: [], inbox: [] }),
      refreshInbox(),
    ]);
    if (ticket === sequence) {
      data.value = feed;
      error.value = "";
    }
  } catch (e) {
    if (ticket === sequence) error.value = (e as Error).message;
  }
}
watch(() => props.show, refresh, { immediate: true });
const timer = setInterval(refresh, 15000);
onMounted(() => window.addEventListener("focus", refresh));
onUnmounted(() => {
  sequence++;
  clearInterval(timer);
  window.removeEventListener("focus", refresh);
});
async function open(item: Item) {
  const doc = props.docs.find((d) => d.id === item.docId);
  if (!doc) {
    error.value = "此文档已移除或当前账号无权查看";
    return;
  }
  if (data.value.inbox.some((i) => i.id === item.id && !i.seen)) {
    try {
      await api("/frame/inbox/seen", "POST", [item.id]);
      item.seen = true;
    } catch (e) {
      error.value = (e as Error).message;
      return;
    }
  }
  router.push({
    path: (doc.type === "脚本" ? "/script/" : "/board/") + doc.id,
    query: { review: "1", shot: item.shotId, comment: item.commentId },
  });
}
const proof = ref(""),
  invitation = ref(""),
  decision = ref(false);
async function respond() {
  const id = invitation.value;
  if (!id || busy.value) return;
  const [path, query] = proof.value.trim().split("?");
  const params = new URLSearchParams(query);
  if (
    !(path.endsWith("#/invite/" + id) || params.get("invite") === id) ||
    !params.get("key")
  ) {
    error.value = "请输入邀请人发来的本次专属链接";
    return;
  }
  busy.value = true;
  try {
    await api(
      "/invitations/" + id + "/" + (decision.value ? "accept" : "reject"),
      "POST",
      { token: params.get("key") },
    );
    invitation.value = "";
    proof.value = "";
    await refresh();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
type EventRow = {
  id: string;
  title: string;
  type: string;
  time: number;
  path?: string;
  item?: Item;
  total: number;
  seen: boolean;
  actor: string;
  verb: string;
  objectName: string;
  detail: string;
  pill: string;
};
const actorName = () => user.value?.displayName || user.value?.username || "Julian";
function sentence(action: string, name: string) {
  const map: Record<string, string> = {
    撤销: "撤销了在",
    新增镜头: "在",
    移除镜头: "移除了",
    调整镜头时长: "调整了",
    设置镜头状态: "更新了",
    保存分镜脚本: "保存了",
    更新画面: "更新了",
    切换图片修订: "切换了",
    调整镜序: "调整了",
  };
  const tail: Record<string, string> = {
    撤销: "的上一步操作",
    新增镜头: "新增了镜头",
    移除镜头: "的镜头",
    调整镜头时长: "的镜头时长",
    设置镜头状态: "的镜头状态",
    保存分镜脚本: "的分镜脚本",
    更新画面: "的镜头画面",
    切换图片修订: "的图片修订",
    调整镜序: "的镜头顺序",
  };
  if (map[action] && name)
    return { verb: map[action], objectName: name, detail: tail[action] };
  return { verb: name ? "在" : "进行了", objectName: name, detail: name ? "的「" + action + "」操作" : "「" + action + "」" };
}
function statusPill(text: string) {
  for (const word of ["已完成", "审阅中", "制作中", "草稿"])
    if (text.includes(word)) return word;
  return "";
}
const days = computed(() => {
  const events: EventRow[] = [];
  for (const item of [
    ...data.value.activity,
    ...data.value.inbox.filter((i) => i.seen),
  ]) {
    if (
      events.some(
        (row) => row.item?.commentId && row.item.commentId === item.commentId,
      )
    )
      continue;
    const type = item.commentId ? "评论" : "审阅";
    if (accepts(type))
      events.push({
        id: item.id,
        title: [item.actor, item.action, item.title].join(" · "),
        type,
        time: item.sent,
        item,
        total: 1,
        seen: item.seen,
        actor: item.actor || actorName(),
        verb: item.action,
        objectName: item.title,
        detail: item.preview || "",
        pill: statusPill(item.action + " " + item.preview),
      });
  }
  if (accepts("系统"))
    for (const line of store.d.logs) {
      let record: { title: string; sent: number; path?: string } | undefined;
      if (typeof line === "string" && line.startsWith("{")) {
        try {
          const obj = JSON.parse(line);
          if (typeof obj.title === "string" && Number.isFinite(obj.sent))
            record = obj;
        } catch {
          /* historical text */
        }
      }
      const parts = String(record?.title ?? line).split(" · ");
      const time = record?.sent ?? (Date.parse(parts.pop() || "") || 0);
      const action = parts.shift() || "工作空间更新",
        name = parts.join(" · ");
      const matches = [
        ...props.docs.map((d) => ({
          name: d.name,
          path: (d.type === "脚本" ? "/script/" : "/board/") + d.id,
        })),
        ...store.d.projects.map((p) => ({
          name: p.name,
          path: "/project/" + p.id,
        })),
      ].filter((row) => row.name === name);
      const path = record
        ? [
            ...props.docs.map(
              (d) => (d.type === "脚本" ? "/script/" : "/board/") + d.id,
            ),
            ...store.d.projects.map((p) => "/project/" + p.id),
          ].find((path) => path === record.path)
        : matches.length === 1
          ? matches[0].path
          : undefined;
      const id = JSON.stringify([
        new Date(time).toDateString(),
        action,
        path || name,
      ]);
      const group = events.find((e) => e.id === id);
      if (group) {
        group.total++;
        group.time = Math.max(group.time, time);
        group.detail =
          sentence(action, name).detail +
          "（当天共 " + group.total + " 次）";
      } else {
        const parts2 = sentence(action, name);
        events.push({
          id,
          title: parts.length ? action + " · " + name : action,
          type: "系统",
          path,
          time,
          total: 1,
          seen: true,
          actor: actorName(),
          verb: parts2.verb,
          objectName: parts2.objectName,
          detail: parts2.detail,
          pill: statusPill(action),
        });
      }
    }
  const groups = new Map<string, EventRow[]>();
  for (const row of events.sort((a, b) => b.time - a.time)) {
    const day = row.time
      ? (() => {
          const d = new Date(row.time);
          const today = new Date();
          const yesterday = new Date(today.getTime() - 86400000);
          const label = d.toLocaleDateString("zh-CN", {
            month: "long",
            day: "numeric",
          });
          if (d.toDateString() === today.toDateString())
            return "今天 · " + label;
          if (d.toDateString() === yesterday.toDateString())
            return "昨天 · " + label;
          return d.toLocaleDateString("zh-CN");
        })()
      : "历史记录";
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(row);
  }
  return [...groups];
});
function ago(time: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  return minutes < 1
    ? "刚刚"
    : minutes < 60
      ? minutes + " 分钟前"
      : minutes < 1440
        ? Math.floor(minutes / 60) + " 小时前"
        : Math.floor(minutes / 1440) + " 天前";
}
</script>
<template>
  <section v-if="show" class="feed">
    <h1>通知</h1>
    <div class="filters">
      <button
        v-for="type in types"
        :aria-pressed="filter === type"
        @click="filter = type"
      >
        {{ type }}
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <section class="action">
      <h2>需要你行动</h2>
      <template v-if="accepts('邀请')"
        ><article v-for="i in inbox" :key="i.id">
          <strong>{{ i.inviter }} 邀请你加入 {{ i.name }}</strong>
          <div>
            <button
              v-for="answer in [true, false]"
              @click="
                invitation = i.id;
                decision = answer;
                proof = '';
                error = '';
              "
            >
              {{ answer ? "接受" : "拒绝" }}
            </button>
          </div>
          <form v-if="invitation === i.id" @submit.prevent="respond">
            <input
              v-model="proof"
              required
              placeholder="粘贴此次邀请的专属链接"
            /><button :disabled="busy">
              确认{{ decision ? "接受" : "拒绝" }}
            </button>
          </form>
        </article></template
      >
      <button
        class="entry unread"
        v-if="accepts('审阅')"
        v-for="d in reviews"
        @click="
          router.push({
            path: (d.type === '脚本' ? '/script/' : '/board/') + d.id,
            query: { review: '1' },
          })
        "
      >
        待你审阅 · {{ d.name }}
      </button>
      <button
        class="entry unread"
        v-if="accepts('评论')"
        v-for="item in pending"
        @click="open(item)"
      >
        {{ item.actor }} {{ item.action }} · {{ item.title
        }}<small>{{ item.preview }}</small>
      </button>
      <p
        v-if="
          !(
            (accepts('邀请') && inbox.length) ||
            (accepts('审阅') && reviews.length) ||
            (accepts('评论') && pending.length)
          )
        "
      >
        暂无待处理事项
      </p>
    </section>
    <div class="activityHead">
      <h2>动态记录</h2>
      <p>查看全部活动历史</p>
    </div>
    <section v-for="[day, rows] in days" :key="day">
      <h3 class="dayHead">{{ day }}</h3>
      <component
        v-for="row in rows"
        :key="row.id"
        :is="row.path || row.item ? 'button' : 'div'"
        class="activityItem"
        :class="{ unread: !row.seen }"
        @click="row.item ? open(row.item) : row.path && router.push(row.path)"
      >
        <span
          class="activityAvatar"
          :class="{ ai: row.actor.includes('助手') }"
          aria-hidden="true"
          >{{ row.actor.includes("助手") ? "✦" : row.actor.slice(0, 1) }}</span
        >
        <span class="activityMain">
          <span class="activityText">
            <b>{{ row.actor }}</b> {{ row.verb }}
            <span v-if="row.objectName" class="activityLink">{{ row.objectName }}</span>
            <template v-if="row.detail && row.type === '系统'">{{ row.detail }}</template>
            <span v-if="row.pill" class="activityPill" :class="'pill-' + row.pill">
              <i></i>{{ row.pill }}
            </span>
          </span>
          <small v-if="row.detail && row.type !== '系统'">{{ row.detail }}</small>
          <small v-else-if="row.total > 1">当天共 {{ row.total }} 次，最近一次在{{ ago(row.time) }}</small>
        </span>
        <small class="activityTime">{{ row.time ? ago(row.time) : "" }}</small>
      </component>
    </section>
    <p v-if="!days.length">暂无此类动态</p>
  </section>
</template>
<style scoped>
.feed {
  max-width: 960px;
  margin: auto;
}
.feed h1 {
  font-size: 26px;
}
.feed h2 {
  font-size: 18px;
  margin: 22px 0 12px;
}
.feed h3,
.feed p,
.entry small {
  font-size: 13px;
  color: #657084;
}
.filters,
article > div,
form {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.filters button,
article button {
  padding: 7px 14px;
  border-radius: 8px;
}
.filters [aria-pressed="true"] {
  background: #e8edff;
  color: #2546a4;
}
.action {
  padding: 0 18px 12px;
  border: 1px solid #dfe3ec;
  border-radius: 12px;
  background: white;
}
.entry,
article {
  width: 100%;
  text-align: left;
  padding: 13px 4px;
  border-bottom: 1px solid #e5e7ec;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: #687182;
}
.entry.unread,
article strong {
  color: #203d83;
  font-weight: 600;
}
.entry small {
  margin-left: auto;
}
article {
  flex-wrap: wrap;
}
</style>

<style scoped>
/* 动态记录：参考 Boords 活动流（Julian 2026-12-27 验收）。 */
.activityHead h2 { margin-bottom: 4px; }
.activityHead p { margin: 0 0 6px; font-size: 14px; color: #9a9d96; }
.dayHead {
  position: sticky; top: 0; z-index: 1;
  margin: 20px -6px 0; padding: 8px 6px;
  font-size: 13px; font-weight: 700; color: #5f625c;
  background: linear-gradient(180deg, rgba(250, 249, 246, 0.96), rgba(250, 249, 246, 0.82));
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
.activityItem {
  width: 100%;
  display: flex; gap: 14px;
  margin: 0 -8px; padding: 18px 8px;
  border: 0; border-bottom: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 14px;
  background: transparent;
  text-align: left; font: inherit; color: inherit;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
button.activityItem { cursor: pointer; }
.activityItem:hover { background: rgba(255, 255, 255, 0.75); }
.activityAvatar {
  flex: none; width: 38px; height: 38px; border-radius: 50%;
  display: grid; place-items: center;
  background: #f6e3c8; color: #9a6a2e;
  font-size: 15px; font-weight: 700;
}
.activityAvatar.ai { background: #edf2ff; color: #315bdb; }
.activityMain { flex: 1; min-width: 0; }
.activityText { display: block; font-size: 16px; line-height: 1.65; color: #3d3f3c; }
.activityText b { color: #242423; font-weight: 700; }
.activityItem.unread .activityText b { color: #203d83; }
.activityLink {
  text-decoration: underline;
  text-decoration-color: rgba(36, 36, 35, 0.35);
  text-underline-offset: 3px;
  transition: color 160ms cubic-bezier(0.22, 1, 0.36, 1),
    text-decoration-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.activityItem:hover .activityLink { color: #315bdb; text-decoration-color: #315bdb; }
.activityPill {
  display: inline-flex; align-items: center; gap: 7px;
  min-height: 28px; margin: 0 2px; padding: 0 12px;
  border-radius: 999px;
  font-size: 13px; font-weight: 600; vertical-align: 2px;
}
.activityPill i { width: 8px; height: 8px; border-radius: 50%; background: currentColor; opacity: 0.75; }
.pill-已完成 { background: #daf1df; color: #236e39; }
.pill-草稿 { background: #e9eae6; color: #5f625c; }
.pill-审阅中 { background: #fdeecb; color: #865500; }
.pill-制作中 { background: #dcecff; color: #22568e; }
.activityMain small {
  display: block; margin-top: 6px;
  font-size: 13px; line-height: 1.6; color: #9a9d96;
}
.activityTime {
  flex: none; padding-top: 4px;
  font-size: 14px; color: #9a9d96;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
@media (max-width: 560px) {
  .activityText { font-size: 15px; }
  .activityTime { font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .activityItem, .activityLink { transition: none !important; }
}
</style>
