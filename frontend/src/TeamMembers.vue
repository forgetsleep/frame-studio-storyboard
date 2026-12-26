<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { UserPlus, MoreHorizontal, Mail, Search } from "lucide-vue-next";
import { api } from "./api/client";
import { user } from "./api/auth";
import {
  active,
  base,
  canLeave,
  dialog,
  manageable,
  manager,
  outstanding,
  dateText,
  remaining,
  refreshTeam,
  roleLabel,
  roster,
  selected,
  showLink,
  spaces,
  switchTo,
  team,
  type Ticket,
} from "./api/spaces";
import { useStudio } from "./store";
const studio = useStudio();
const workload = computed(() => {
  const counts = new Map<string, { owned: number; review: number }>();
  for (const m of roster.value) counts.set(m.id, { owned: 0, review: 0 });
  for (const d of studio.d.docs) {
    if (!d.assignment || d.status === "已完成") continue;
    const p = studio.d.projects.find((x) => x.id === d.parent);
    if (!p || p.archived) continue;
    const a = counts.get(d.assignment.owner),
      b = counts.get(d.assignment.reviewer);
    if (a) a.owned++;
    if (b && d.status === "审阅中") b.review++;
  }
  return counts;
});
const waiting = ref(false);
const query = ref(""),
  menu = ref(""),
  error = ref(""),
  busy = ref(false);
const rows = computed(() =>
  [
    ...roster.value.map((m) => ({ ...m, pending: false as const })),
    ...(manager.value ? outstanding.value : []).map((i) => ({
      ...i,
      pending: true as const,
      displayName: i.inviter + " 邀请",
      joined: i.createdAt,
    })),
  ]
    .filter((m) => m.pending === waiting.value)
    .filter((m) =>
      [m.displayName, m.email, m.job, roleLabel[m.role]]
        .join(" ")
        .toLowerCase()
        .includes(query.value.toLowerCase()),
    ),
);
async function perform(path = "", method: "GET" | "POST" | "DELETE" = "GET") {
  if (busy.value) return;
  if (
    path.endsWith("/renew") &&
    !confirm("重新生成后旧链接立即失效，确定继续？")
  )
    return;
  menu.value = "";
  busy.value = true;
  error.value = "";
  try {
    if (path) {
      const result = await api<Ticket>(base() + path, method);
      if (path === "/leave") return switchTo(spaces.value[0].id, true);
      if (path.endsWith("/renew")) showLink(result);
    }
    await refreshTeam();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function remove(id: string, name: string, invite: boolean) {
  if (
    confirm(
      invite
        ? "确定撤销这份邀请？"
        : "确定移除「" +
            name +
            "」？负责与审阅的任务会变为待分派，内容和评论将保留。",
    )
  )
    void perform((invite ? "/invitations/" : "/members/") + id, "DELETE");
}
function leave() {
  if (
    canLeave() &&
    confirm("确定退出「" + active.value?.name + "」？将失去团队内容访问权限。")
  )
    void perform("/leave", "POST");
}
onMounted(() => perform());
const timer = setInterval(() => {
  if (!document.hidden && !dialog.value && !menu.value) void perform();
}, 10000);
onUnmounted(() => clearInterval(timer));
</script>
<template>
  <div class="members" @click="menu = ''">
    <div class="row actions">
      <label class="row"
        ><Search /><input v-model.trim="query" placeholder="搜索成员"
      /></label>
      <div class="grow" />
      <button v-if="manager" class="black" @click="dialog = '邀请成员'">
        <UserPlus />邀请成员
      </button>
      <button v-if="team && active?.role !== 'OWNER'" @click="leave">
        退出团队
      </button>
    </div>
    <div class="row actions" v-if="manager">
      <button :class="{ active: !waiting }" @click="waiting = false">
        已加入成员 · {{ roster.length }}
      </button>
      <button :class="{ active: waiting }" @click="waiting = true">
        待接受邀请 · {{ outstanding.length }}
      </button>
    </div>
    <p role="alert" v-if="error">{{ error }}</p>
    <div class="member-row muted">
      <span>{{ waiting ? "邀请人 / 受邀邮箱" : "成员" }}</span
      ><span>工作空间权限</span><span>团队岗位</span
      ><span>{{ waiting ? "邀请时间" : "加入时间" }}</span
      ><span>状态</span>
    </div>
    <div v-for="m in rows" :key="m.id" class="member-row">
      <div class="row identity">
        <img
          v-if="!m.pending && m.avatar"
          class="avatar"
          style="object-fit: cover"
          :src="m.avatar"
        /><span v-else class="avatar"
          ><Mail v-if="m.pending" /><template v-else>{{
            m.displayName[0]
          }}</template></span
        >
        <div>
          <b>{{ m.displayName }}{{ user?.id === m.id ? " · 我" : "" }}</b
          ><small>{{ m.email || "未绑定邮箱" }}</small>
          <small v-if="!m.pending"
            >负责 {{ workload.get(m.id)?.owned }} 项 · 待审
            {{ workload.get(m.id)?.review }} 项</small
          >
        </div>
      </div>
      <span>{{ roleLabel[m.role] }}</span
      ><span>{{ m.job }}</span
      ><span>{{ dateText(m.joined) || "—" }}</span>
      <span :class="{ waiting: m.pending }">{{
        m.pending ? "待接受邀请" : "已加入"
      }}</span>
      <div class="relative" v-if="manageable(m.role)">
        <button title="更多操作" @click.stop="menu = menu === m.id ? '' : m.id">
          <MoreHorizontal />
        </button>
        <div class="member-menu" v-if="menu === m.id">
          <button
            v-if="m.pending"
            @click="perform('/invitations/' + m.id + '/renew', 'POST')"
          >
            重新生成邀请链接
          </button>
          <button
            v-else
            @click="
              selected = roster.find((r) => r.id === m.id);
              dialog = '修改成员';
            "
          >
            {{ active?.role === "OWNER" ? "修改权限与岗位" : "修改岗位" }}
          </button>
          <button @click="remove(m.id, m.displayName, m.pending)">
            {{ m.pending ? "撤销邀请" : "移除成员" }}
          </button>
        </div>
      </div>
      <details v-if="m.pending" style="grid-column: 1/-1">
        <summary style="cursor: pointer">
          查看邀请详情 · {{ dateText(m.expiresAt) }} 失效 ·
          {{ remaining(m.expiresAt) }}
        </summary>
        <p>
          {{ m.inviter }} 于 {{ dateText(m.createdAt) }} 邀请
          {{ m.email }} 担任{{ m.job }}（{{
            roleLabel[m.role]
          }}）。重新生成链接将使旧链接立即失效。
        </p>
      </details>
    </div>
    <p v-if="!rows.length && !busy" class="muted">没有匹配的成员</p>
  </div>
</template>
<style scoped>
.members {
  background: white;
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 18px 22px 80px;
  min-height: 340px;
}
.actions {
  margin-bottom: 16px;
  flex-wrap: wrap;
}
.actions label {
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 7px;
}
.member-row {
  display: grid;
  grid-template-columns: minmax(200px, 2fr) 1fr 1fr 1fr 1fr 34px;
  gap: 12px;
  align-items: center;
  padding: 14px 2px;
  border-top: 1px solid var(--line);
}
.identity {
  overflow-wrap: anywhere;
  gap: 12px;
}
.avatar {
  flex: none;
}
.waiting {
  color: #966523;
}
.member-menu {
  position: absolute;
  right: 0;
  top: 32px;
  z-index: 5;
  background: white;
  border: 1px solid var(--line);
  padding: 6px;
  border-radius: 8px;
  box-shadow: 0 6px 20px #0001;
}
.member-menu button {
  width: 100%;
  justify-content: flex-start;
}
.member-menu button:last-child {
  color: #ad443b;
}
@media (max-width: 1080px) {
  .member-row {
    display: flex;
    flex-wrap: wrap;
  }
  .identity {
    width: 100%;
  }
  .member-row.muted {
    display: none;
  }
}
</style>
