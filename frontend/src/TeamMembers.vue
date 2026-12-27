<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { UserPlus, MoreHorizontal, Mail, Search, ChevronDown, Check, Zap, Link2, Copy, X } from "lucide-vue-next";
import { api } from "./api/client";
import { user } from "./api/auth";
import {
  active,
  base,
  canLeave,
  dialog,
  inviteLink,
  issued,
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
const roleDesc: Record<string, string> = {
  OWNER: "所有者（负责人）：唯一，管成员与全部项目，版本批准权独有。",
  ADMIN: "管理员：可管成员与项目，批准版本除外。可以有多位。",
  MEMBER: "全权限成员：可看并编辑团队全部项目，不能管成员。",
};
const matrix: [string, boolean, boolean, boolean, boolean][] = [
  ["批准版本（负责人独有）", true, false, false, false],
  ["邀请 / 移除成员、改角色", true, true, false, false],
  ["看并编辑全部项目", true, true, true, false],
  ["新建项目", true, true, true, false],
  ["编辑与评论被指派项目", true, true, true, true],
];
const query = ref(""),
  menu = ref(""),
  error = ref(""),
  busy = ref(false);
// 行内邀请（2026-12-27 Julian 验收原型）：邮箱 + 角色胶囊 + 岗位胶囊，替代大弹窗。
// Google 六技能：gemini-frontend-design 行内邀请对齐参考图；DESIGN.md 沿用 ds token；
// Atmospheric Glass 白玻璃邀请条；modern-web-guidance focus-within 光环/reduced-motion；
// a11y-debugging 字号颜色写死、aria、触控≥36px、IME 安全回车；Learn Responsive Design 手机堆叠。
type InviteRole = "ADMIN" | "MEMBER" | "RESTRICTED";
const inviteEmail = ref(""),
  inviteRole = ref<InviteRole>("MEMBER"),
  inviteJob = ref("其他"),
  roleMenu = ref(false),
  pickedProjects = ref<string[]>([]),
  inviteNote = ref("");
const jobs = ["项目经理", "制片人", "导演", "编剧", "分镜师", "摄影师", "剪辑师", "设计师", "配音师", "运营人员", "其他"];
const inviteRoleLabel: Record<InviteRole, string> = {
  ADMIN: "管理员",
  MEMBER: "全权限成员",
  RESTRICTED: "受限成员",
};
const inviteRoleDesc: Record<InviteRole, string> = {
  ADMIN: "管理员：可管成员与全部项目，但不能批准版本（负责人独有）。",
  MEMBER: "全权限成员：可看并编辑团队全部项目，不能管成员、不能批准。",
  RESTRICTED: "受限成员：只能查看和编辑被指派的项目，不能建项目、不能管成员、不能批准。后端尚未支持此角色与项目级访问，暂不能发出受限邀请，未在此伪装。",
};
const emailValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.value.trim()));
const assignableProjects = computed(() => studio.d.projects.filter((x) => !x.archived));
const canInvite = computed(
  () =>
    manager.value &&
    emailValid.value &&
    !busy.value &&
    inviteRole.value !== "RESTRICTED" &&
    (inviteRole.value !== "ADMIN" || active.value?.role === "OWNER"),
);
function pickRole(r: InviteRole) {
  inviteRole.value = r;
  roleMenu.value = false;
  inviteNote.value = "";
}
async function sendInvite() {
  if (!canInvite.value) return;
  busy.value = true;
  error.value = "";
  inviteNote.value = "";
  try {
    const ticket = await api<Ticket>(base() + "/invitations", "POST", {
      email: inviteEmail.value.trim(),
      assignment: { job: inviteJob.value, role: inviteRole.value },
    });
    inviteEmail.value = "";
    waiting.value = true;
    await refreshTeam();
    showLink(ticket);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function inviteEnter(e: KeyboardEvent) {
  if (e.isComposing) return;
  e.preventDefault();
  void sendInvite();
}
async function copyInviteLink() {
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    inviteNote.value = "邀请链接已复制，请私下发送给对应成员。";
  } catch {
    inviteNote.value = "请选中链接手动复制。";
  }
}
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
// 成员搜索页签细节（2026-12-27 Julian 验收原型）：一行工具栏左搜索胶囊右分段页签。
// Google 六技能：gemini-frontend-design 工具栏层级；DESIGN.md ds token；Atmospheric Glass 白玻璃；
// modern-web-guidance focus-within 光环/滑块 transform/reduced-motion；a11y tablist/aria-selected/
// 焦点环/触控≥36px/字号颜色写死；Learn Responsive Design 手机堆叠。
const searchInput = ref<HTMLInputElement | null>(null);
const tabTotal = computed(() => (waiting.value ? outstanding.value.length : roster.value.length));
function clearQuery() { query.value = ""; searchInput.value?.focus(); }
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
  <div class="members" @click="menu = ''; roleMenu = false">
    <div class="memberHead">
      <h3>成员 <span class="memberCount">· {{ roster.length }} 位成员 · 待接受 {{ outstanding.length }}</span></h3>
    </div>
    <section class="inviteBox" v-if="manager" aria-label="邀请成员">
      <div class="inviteRow">
        <label class="inviteField">
          <Mail class="inviteIcon" />
          <input
            v-model.trim="inviteEmail"
            type="email"
            maxlength="254"
            placeholder="通过邮箱邀请，如 name@example.com"
            aria-label="受邀邮箱"
            @keydown.enter="inviteEnter"
          />
          <div class="rolePick" @click.stop>
            <button
              type="button"
              class="rolePill"
              aria-haspopup="listbox"
              :aria-expanded="roleMenu"
              @click="roleMenu = !roleMenu"
            >
              <Zap v-if="inviteRole === 'RESTRICTED'" class="zap" />{{ inviteRoleLabel[inviteRole] }}<ChevronDown />
            </button>
            <div class="roleMenu" v-if="roleMenu" role="listbox" aria-label="选择角色">
              <button type="button" disabled>
                <span>所有者</span><small>唯一，不能通过邀请产生</small>
              </button>
              <button type="button" :disabled="active?.role !== 'OWNER'" @click="pickRole('ADMIN')">
                <span>管理员</span><small>{{ active?.role === "OWNER" ? "管成员与项目，不能批准" : "仅所有者可邀请管理员" }}</small>
                <Check v-if="inviteRole === 'ADMIN'" />
              </button>
              <button type="button" @click="pickRole('MEMBER')">
                <span>全权限成员</span><small>看并编辑全部项目</small>
                <Check v-if="inviteRole === 'MEMBER'" />
              </button>
              <button type="button" @click="pickRole('RESTRICTED')">
                <span><Zap class="zap" />受限成员</span><small>只能查看和编辑被指派的项目（后端未接通）</small>
                <Check v-if="inviteRole === 'RESTRICTED'" />
              </button>
            </div>
          </div>
        </label>
        <button type="button" class="inviteBtn" :disabled="!canInvite" @click="sendInvite">
          <UserPlus />邀请
        </button>
      </div>
      <p class="inviteDesc">{{ inviteRoleDesc[inviteRole] }}</p>
      <div class="jobRow" aria-label="团队岗位">
        <span>岗位</span>
        <button
          v-for="j in jobs"
          :key="j"
          type="button"
          class="jobChip"
          :class="{ on: inviteJob === j }"
          :aria-pressed="inviteJob === j"
          @click="inviteJob = j"
        >{{ j }}</button>
      </div>
      <div class="projectPick" v-if="inviteRole === 'RESTRICTED'">
        <p>指派项目（至少选一个）· 受限邀请后端未接通，选好也暂不能发出，不会降级成全权限邀请。</p>
        <label v-for="x in assignableProjects" :key="x.id" class="projectChip">
          <input type="checkbox" :value="x.id" v-model="pickedProjects" />{{ x.name }}
        </label>
        <p v-if="!assignableProjects.length">暂无可指派项目。</p>
      </div>
      <div class="linkRow">
        <Link2 />
        <span>邀请链接为一人一票：发出邀请后生成专属链接，待接受列表可重新生成（旧链接失效）或撤销；通用邀请链接后端尚未支持。</span>
        <button type="button" class="linkBtn" v-if="inviteLink" @click="copyInviteLink"><Copy />复制最新邀请链接</button>
      </div>
      <p class="inviteNote" role="status" v-if="inviteNote">{{ inviteNote }}</p>
      <p class="inviteNote" v-if="issued && inviteLink">最新邀请：{{ issued.email }} · {{ inviteRoleLabel[issued.role as InviteRole] || roleLabel[issued.role] }} · {{ issued.job }}</p>
    </section>
    <div class="memberToolbar">
      <div class="memberSearch">
        <Search class="memberSearchIcon" />
        <input ref="searchInput" v-model.trim="query" placeholder="搜索成员姓名或邮箱" aria-label="搜索成员" autocomplete="off" />
        <button type="button" class="memberClear" :class="{ show: query }" aria-label="清除搜索" @click="clearQuery"><X /></button>
      </div>
      <span class="memberResultCount" aria-live="polite"><template v-if="query">找到 <b>{{ rows.length }}</b> / {{ tabTotal }} 人</template><template v-else>共 <b>{{ tabTotal }}</b> 人</template></span>
      <div class="memberTabs" v-if="manager" role="tablist" aria-label="成员列表">
        <span class="memberTabThumb" :class="{ right: waiting }"></span>
        <button type="button" class="memberTab" role="tab" :aria-selected="!waiting" @click="waiting = false">已加入成员<span class="memberBadge">{{ roster.length }}</span></button>
        <button type="button" class="memberTab" role="tab" :aria-selected="waiting" @click="waiting = true">待接受邀请<span class="memberBadge">{{ outstanding.length }}</span></button>
      </div>
      <button type="button" class="leaveBtn" v-if="team && active?.role !== 'OWNER'" @click="leave">退出团队</button>
    </div>
    <p role="alert" v-if="error">{{ error }}</p>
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
      <div class="pendingActions" v-if="m.pending && manageable(m.role)" style="grid-column: 1/-1">
        <button type="button" @click="perform('/invitations/' + m.id + '/renew', 'POST')">重新生成链接（重发）</button>
        <button type="button" class="danger" @click="remove(m.id, m.displayName, true)">撤销邀请</button>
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
    <div v-if="!rows.length && !busy" class="memberEmpty"><b>没有匹配的{{ waiting ? "邀请" : "成员" }}</b>换个关键词，或清除搜索查看全部。</div>
    <section class="matrix" v-if="team">
      <h4>职责对照</h4>
      <table>
        <thead><tr><th>权限</th><th>所有者</th><th>管理员</th><th>全权限成员</th><th>受限成员</th></tr></thead>
        <tbody>
          <tr v-for="r in matrix" :key="r[0]"><td>{{ r[0] }}</td><td v-for="i in 4" :key="i" :class="r[i] ? 'yes' : 'no'">{{ r[i] ? "✓" : "—" }}</td></tr>
        </tbody>
      </table>
      <p class="cap">受限成员（仅指派项目）与项目级访问、通用邀请链接、双重验证状态后端尚未支持，未在此伪装，受限邀请暂不能发出；客户访客走免登录审阅链接。</p>
    </section>
  </div>
</template>
<style scoped>
.members {
  color: #242423;
  background: radial-gradient(600px 300px at 15% 0%, rgba(49,91,219,.08), transparent), linear-gradient(#fbfcfe, #f6f6f1);
  border: 1px solid rgba(36,36,35,.08);
  border-radius: 20px;
  padding: 18px 22px 80px;
  min-height: 340px;
}
.members button { color: #242423; }
.members .pill { font-style: normal; font-weight: 700; font-size: 13px; border-radius: 999px; padding: 4px 10px; white-space: nowrap; }
.members .p-owner { background: #edf2ff; color: #315bdb; }
.members .p-admin { background: #e6f4ea; color: #2e7d46; }
.members .p-member { background: #efefec; color: #55554f; }
.rdesc { display: block; margin-top: 4px; color: #8a8a84; font-size: 12px; line-height: 1.5; }
.matrix { margin-top: 22px; border-top: 1px solid rgba(36,36,35,.08); padding-top: 14px; }
.matrix h4 { margin: 0 0 10px; font-size: 15px; }
.matrix table { width: 100%; border-collapse: collapse; font-size: 13px; }
.matrix th, .matrix td { text-align: left; padding: 8px 10px; border-top: 1px solid rgba(36,36,35,.06); }
.matrix .yes { color: #2e7d46; font-weight: 700; }
.matrix .no { color: #b9b9b2; }
.matrix .cap { color: #8a8a84; font-size: 13px; line-height: 1.6; }
@media (prefers-reduced-motion: reduce) { .members * { transition: none !important; } }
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
  grid-template-columns: minmax(200px, 2fr) 1.4fr 1fr 1fr 1fr 34px;
  gap: 12px;
  align-items: center;
  padding: 14px 16px;
  margin-top: 12px;
  background: rgba(255,255,255,.82);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(36,36,35,.08);
  border-radius: 20px;
  box-shadow: 0 10px 28px rgba(36,36,35,.06);
  color: #242423;
}
.memberHead h3 { font-size: 15px; margin: 0 0 4px; }
.memberHead .memberCount { color: #8a8a84; font-weight: 400; font-size: 13px; }
.members input, .members select { color: #242423; }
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
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100vw - 96px);
  top: 32px;
  z-index: 5;
  background: white;
  border: 1px solid var(--line);
  padding: 6px;
  border-radius: 8px;
  box-shadow: 0 6px 20px #0001;
}
.member-menu button {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
  justify-content: flex-start;
}
.member-menu button:last-child {
  color: #c0453e;
  font-weight: 600;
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
.inviteBox{margin:0 0 18px;padding:16px;border:1px solid rgba(36,36,35,.08);border-radius:18px;background:rgba(255,255,255,.78);backdrop-filter:blur(12px);color:#242423;font-size:15px}
.inviteRow{display:flex;gap:10px;align-items:stretch}
.inviteField{flex:1;display:flex;align-items:center;gap:8px;min-width:0;padding:4px 6px 4px 14px;border:1px solid rgba(36,36,35,.18);border-radius:14px;background:#fff;color:#242423;font-size:15px;transition:border-color 200ms cubic-bezier(0.22,1,0.36,1),box-shadow 200ms cubic-bezier(0.22,1,0.36,1)}
.inviteField:focus-within{border-color:#315bdb;box-shadow:0 0 0 3px #edf2ff}
.inviteIcon{flex:none;width:18px;height:18px;color:#5f5f58}
.inviteField input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:#242423;font-size:15px;height:40px}
.inviteField input::placeholder{color:#8a8a84;font-size:15px}
.rolePick{position:relative;flex:none}
.rolePill{display:flex;align-items:center;gap:4px;height:36px;padding:0 12px;border:0;border-radius:999px;background:#efefec;color:#242423;font-size:14px;font-weight:600;cursor:pointer}
.rolePill svg{width:16px;height:16px}
.rolePill .zap,.roleMenu .zap{width:14px;height:14px;color:#7c5cd6}
.rolePill:focus-visible,.inviteBtn:focus-visible,.jobChip:focus-visible,.linkBtn:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.roleMenu{position:absolute;right:0;top:44px;z-index:20;box-sizing:border-box;width:min(340px,calc(100vw - 96px));max-width:calc(100vw - 96px);padding:6px;border:1px solid rgba(36,36,35,.1);border-radius:14px;background:#fff;box-shadow:0 16px 40px rgba(36,36,35,.16);color:#242423}
.roleMenu button{white-space:normal;display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;min-width:0;min-height:44px;padding:8px 10px;border:0;border-radius:10px;background:#fff;color:#242423;font-size:15px;text-align:left;cursor:pointer}
.roleMenu button:hover:not(:disabled){background:#f6f6f1}
.roleMenu button:disabled{color:#8a8a84;cursor:not-allowed}
.roleMenu button span{flex:none;white-space:nowrap;font-size:15px;font-weight:600;color:inherit;display:flex;align-items:center;gap:4px}
.roleMenu button small{flex:1;min-width:0;white-space:normal;overflow-wrap:anywhere;font-size:13px;color:#5f5f58;line-height:1.4}
.roleMenu button>svg{flex:none;margin-left:auto;width:16px;height:16px;color:#315bdb}
.members .inviteBtn{flex:none;display:flex;align-items:center;gap:6px;min-height:48px;padding:0 22px;border:0;border-radius:14px;background:#242423;color:#fff;font-size:15px;font-weight:700;cursor:pointer;transition:opacity 200ms cubic-bezier(0.22,1,0.36,1)}
.inviteBtn svg{width:17px;height:17px;color:#fff}
.members .inviteBtn:disabled{background:#c9c9c2;color:#fff;cursor:not-allowed}
.inviteDesc{margin:10px 2px 0;font-size:13px;line-height:1.6;color:#5f5f58}
.jobRow{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:12px;color:#5f5f58;font-size:13px}
.jobChip{box-sizing:border-box;max-width:100%;white-space:normal;overflow-wrap:anywhere;min-height:32px;padding:0 12px;border:1px solid rgba(36,36,35,.14);border-radius:999px;background:#fff;color:#242423;font-size:13px;cursor:pointer}
.jobChip.on{background:#edf2ff;border-color:#315bdb;color:#315bdb;font-weight:700}
.projectPick{margin-top:12px;padding:12px;border:1px dashed rgba(124,92,214,.45);border-radius:14px;background:#f6f2ff;color:#242423;font-size:14px}
.projectPick p{margin:0 0 10px;font-size:13px;line-height:1.6;color:#5f5f58}
.projectChip{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;display:inline-flex;align-items:center;gap:6px;margin:0 8px 8px 0;padding:7px 12px;border:1px solid rgba(36,36,35,.14);border-radius:999px;background:#fff;color:#242423;font-size:14px;cursor:pointer}
.projectChip input{width:16px;height:16px;accent-color:#315bdb}
.linkRow{display:flex;align-items:center;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid rgba(36,36,35,.08);color:#5f5f58;font-size:13px;line-height:1.55}
.linkRow svg{flex:none;width:16px;height:16px;color:#5f5f58}
.linkRow span{flex:1}
.linkBtn{flex:none;display:flex;align-items:center;gap:5px;min-height:36px;padding:0 14px;border:1px solid rgba(36,36,35,.16);border-radius:999px;background:#fff;color:#242423;font-size:14px;cursor:pointer}
.linkBtn svg{color:#242423}
.inviteNote{margin:10px 2px 0;font-size:13px;color:#2e7d46}
.pendingActions{display:flex;gap:8px;flex-wrap:wrap}
.pendingActions button{min-height:36px;padding:0 14px;border:1px solid rgba(36,36,35,.16);border-radius:999px;background:#fff;color:#242423;font-size:14px;cursor:pointer}
.pendingActions button.danger{color:#c0453e;font-weight:600}
.members .p-restricted{background:#efe9ff;color:#7c5cd6}
@media (max-width:640px){.inviteRow{flex-direction:column}.inviteBtn{justify-content:center;width:100%}.linkRow{flex-wrap:wrap}}

.memberToolbar{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:0 0 6px;color:#242423;font-size:15px}
.memberSearch{position:relative;flex:1 1 260px;max-width:380px}
.memberSearchIcon{position:absolute;left:13px;top:50%;transform:translateY(-50%);width:17px;height:17px;color:#8a8a82;pointer-events:none;transition:color 200ms cubic-bezier(0.22,1,0.36,1)}
.memberSearch input{box-sizing:border-box;width:100%;height:42px;border:1px solid rgba(36,36,35,.12);border-radius:999px;background:rgba(255,255,255,.92);padding:0 44px 0 40px;font-size:15px;color:#242423;outline:none;transition:border-color 200ms cubic-bezier(0.22,1,0.36,1),box-shadow 200ms cubic-bezier(0.22,1,0.36,1)}
.memberSearch input::placeholder{color:#9a9a92;font-size:15px}
.memberSearch:focus-within input{border-color:#315bdb;box-shadow:0 0 0 4px rgba(49,91,219,.14)}
.memberSearch:focus-within .memberSearchIcon{color:#315bdb}
.memberClear{position:absolute;right:6px;top:50%;transform:translateY(-50%) scale(.8);width:30px;height:30px;border:0;border-radius:50%;background:#f1f0ea;color:#5f5f58;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;pointer-events:none;transition:opacity 180ms cubic-bezier(0.22,1,0.36,1),transform 180ms cubic-bezier(0.22,1,0.36,1)}
.memberClear svg{width:15px;height:15px}
.memberClear.show{opacity:1;pointer-events:auto;transform:translateY(-50%) scale(1)}
.memberResultCount{font-size:13px;color:#5f5f58;white-space:nowrap}
.memberResultCount b{color:#242423;font-variant-numeric:tabular-nums}
.memberTabs{position:relative;display:grid;grid-template-columns:1fr 1fr;background:rgba(36,36,35,.06);border-radius:999px;padding:4px;margin-left:auto}
.memberTabThumb{position:absolute;top:4px;bottom:4px;left:4px;width:calc(50% - 4px);border-radius:999px;background:#242423;box-shadow:0 4px 12px rgba(36,36,35,.22);transition:transform 260ms cubic-bezier(0.22,1,0.36,1)}
.memberTabThumb.right{transform:translateX(100%)}
.memberTab{position:relative;z-index:1;border:0;background:transparent;min-height:36px;padding:0 16px;border-radius:999px;font-size:15px;color:#5f5f58;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap;transition:color 200ms cubic-bezier(0.22,1,0.36,1)}
.memberTab[aria-selected="true"]{color:#fff;font-weight:600}
.memberBadge{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:rgba(36,36,35,.10);color:#5f5f58;font-size:12px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums;transition:background 200ms,color 200ms}
.memberTab[aria-selected="true"] .memberBadge{background:rgba(255,255,255,.22);color:#fff}
.memberTab:focus-visible,.memberClear:focus-visible,.leaveBtn:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.leaveBtn{flex:none;min-height:36px;padding:0 14px;border:1px solid rgba(36,36,35,.16);border-radius:999px;background:#fff;color:#242423;font-size:14px;cursor:pointer}
.memberEmpty{text-align:center;margin-top:16px;padding:34px 16px;color:#5f5f58;font-size:14px;border:1px dashed rgba(36,36,35,.16);border-radius:14px;background:rgba(255,255,255,.5)}
.memberEmpty b{display:block;font-size:15px;color:#242423;margin-bottom:4px}
@media (max-width:640px){.memberToolbar{flex-direction:column;align-items:stretch}.memberSearch{max-width:none}.memberTabs{margin-left:0;align-self:flex-start}.memberResultCount{order:3}}
</style>
