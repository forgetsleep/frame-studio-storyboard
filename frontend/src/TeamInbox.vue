<script setup lang="ts">
import { computed, ref, onUnmounted, watch } from "vue";
import { useRouter } from "vue-router";
import { roster } from "./api/spaces";
import { api, ApiError } from "./api/client";
import type { Doc } from "./service";
type Item = {
  id: string;
  docId: string;
  title: string;
  shotId?: string;
  commentId?: string;
  actor: string;
  action: string;
  sent: number;
  seen: boolean;
  preview: string;
};
type Feed = { inbox: Item[]; activity: Item[]; onlineIds: string[] };
const props = defineProps<{ show: boolean; docs: Doc[] }>();
const emit = defineEmits<{ count: [value: number] }>();
const router = useRouter(),
  data = ref<Feed>(),
  tab = ref("未读"),
  error = ref(""),
  notice = ref("");
const unread = computed(() => data.value?.inbox.filter((i) => !i.seen) ?? []);
const rows = computed(() =>
  tab.value === "未读"
    ? unread.value
    : tab.value === "全部提醒"
      ? data.value?.inbox
      : data.value?.activity,
);
const online = computed(() =>
  roster.value.filter((m) => data.value?.onlineIds.includes(m.id)),
);
watch(unread, (list) => emit("count", list.length));
let seq = 0;
async function refresh() {
  if (document.hidden) return;
  const ticket = ++seq;
  try {
    const result = await api<Feed>("/frame/inbox?activity=" + props.show);
    if (ticket === seq) {
      data.value = result;
      error.value = "";
    }
  } catch (e) {
    if (ticket !== seq) return;
    if (e instanceof ApiError && [401, 403].includes(e.status))
      data.value = undefined;
    error.value = "同步暂停 · " + (e as Error).message;
  }
}
watch(() => props.show, refresh, { immediate: true });
const timer = setInterval(refresh, 6000);
window.addEventListener("focus", refresh);
onUnmounted(() => {
  seq++;
  clearInterval(timer);
  window.removeEventListener("focus", refresh);
});
async function mark(list: Item[]) {
  try {
    await api(
      "/frame/inbox/seen",
      "POST",
      list.map((i) => i.id),
    );
    seq++;
    list.forEach((i) => (i.seen = true));
    void refresh();
  } catch (e) {
    notice.value = (e as Error).message;
  }
}
function open(item: Item) {
  const doc = props.docs.find((d) => d.id === item.docId);
  if (!doc || (item.shotId && !doc.shots.some((s) => s.id === item.shotId))) {
    notice.value = "当前工作区找不到对应内容，请先刷新查看最新版本";
    return;
  }
  if (!item.seen) void mark([item]);
  router.push({
    path: (doc.type === "脚本" ? "/script/" : "/board/") + doc.id,
    query: {
      review: "1",
      shot: item.shotId || undefined,
      comment: item.commentId || undefined,
    },
  });
}
</script>
<template>
  <section v-if="show" class="team-feed">
    <div class="presence">
      <b>近期在线 · {{ online.length }}</b
      ><span v-for="m in online" :key="m.id">{{ m.displayName }}</span>
    </div>
    <div class="filters">
      <button
        v-for="t in ['未读', '全部提醒', '团队动态']"
        :key="t"
        :aria-pressed="tab === t"
        @click="
          tab = t;
          notice = '';
        "
      >
        {{ t }}{{ t === "未读" ? " " + unread.length : "" }}
      </button>
      <button v-if="unread.length && tab !== '团队动态'" @click="mark(unread)">
        全部标为已读
      </button>
    </div>
    <p v-if="error || notice" role="status">{{ error || notice }}</p>
    <button
      class="entry"
      v-for="item in rows"
      :key="item.id"
      @click="open(item)"
    >
      <span
        ><strong>{{ item.actor }}</strong> {{ item.action }} · {{ item.title }}
        <small v-if="!item.seen">未读</small></span
      >
      <time>{{ new Date(item.sent).toLocaleString() }}</time>
      <span v-if="item.preview">{{ item.preview }}</span>
    </button>
    <p v-if="data && !rows?.length">
      {{
        tab === "未读"
          ? "暂无未读提醒"
          : tab === "全部提醒"
            ? "有人提到你或回复评论时，会在这里提醒你。"
            : "暂无审阅动态"
      }}
    </p>
  </section>
</template>
<style scoped>
.team-feed {
  max-width: 860px;
  margin: 16px auto;
  padding: 0 12px;
  overflow-wrap: anywhere;
}
.presence,
.filters,
.entry {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.presence {
  font-size: 13px;
  margin: 18px 0;
}
.presence span:before {
  content: "";
  display: inline-block;
  background: #299c69;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  margin-right: 6px;
}
.filters {
  border-bottom: 1px solid #dedede;
  padding-bottom: 10px;
}
.filters button {
  padding: 8px 12px;
  border-radius: 8px;
}
.filters [aria-pressed="true"] {
  background: #202124;
  color: white;
}
.entry {
  width: 100%;
  padding: 18px 8px;
  text-align: left;
  border-bottom: 1px solid #eee;
  justify-content: flex-start;
  white-space: normal;
  height: auto;
}
.entry:hover {
  background: #f7f8fb;
}
.entry span {
  min-width: 0;
}
.entry span:last-child {
  width: 100%;
  color: #494b53;
}
.entry small {
  color: #4058ad;
}
.entry time {
  margin-left: auto;
  font-size: 12px;
  color: #636672;
}
</style>
