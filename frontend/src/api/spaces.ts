import { computed, ref } from "vue";
import { api, selectSpace } from "./client";
import { user } from "./auth";
import { pending, conflict, failed, loadWorkspace, workspaceRevision } from "./workspace";
import { loadStars } from "./stars";
import { progress } from "./assets";

export type Role = "OWNER" | "ADMIN" | "MEMBER";
export type Space = {
  id: string;
  name: string;
  role: Role;
  type: "TEAM" | "PERSONAL";
  revision: number;
  description: string;
  avatar: string;
};
export type Person = {
  id: string;
  displayName: string;
  email: string;
  role: Role;
  job: string;
  joined: string;
  avatar?: string;
};
export type Ticket = {
  id: string;
  workspaceId: string;
  name: string;
  email: string;
  role: Role;
  job: string;
  avatar?: string;
  inviter: string;
  createdAt: string;
  token?: string;
  expiresAt: string;
};
export const outdated = ref(false);
export const spaces = ref<Space[]>([]);
export const active = ref<Space>();
export const roster = ref<Person[]>([]);
export const inbox = ref<Ticket[]>([]);
export const team = computed(() => active.value?.type === "TEAM");
export const manager = computed(
  () => team.value && active.value?.role !== "MEMBER",
);
export const dialog = ref("");
export const base = () => "/workspaces/" + active.value!.id;
const storageKey = () => "frame-space-" + user.value!.id;
let leaving = false;
export function canLeave() {
  if (leaving) return false;
  if (pending.value || conflict.value || failed.value || progress.value >= 0) {
    alert(conflict.value
      ? "有保存冲突，本地修改只在本机草稿中。请先下载副本或重新加载服务器内容后再切换。"
      : "正在保存或上传，请完成后再切换。如保存失败，本地草稿已保留，请先确认后再切换。");
    return false;
  }
  return (
    !/^#\/(board|script)\//.test(location.hash) ||
    confirm("切换会关闭编辑器并清除未发送的评论草稿，确定继续？")
  );
}
export function switchTo(id: string, checked = false) {
  if (leaving || (!checked && !canLeave())) return;
  leaving = true;
  sessionStorage.setItem(storageKey(), id);
  history.replaceState(null, "", location.pathname + "#/0");
  location.reload();
}
export const refreshRoster = async () => {
  roster.value = await api<Person[]>(base() + "/members");
};
export const refreshInbox = async () => {
  inbox.value = await api<Ticket[]>("/me/invitations");
};
export async function enterSpace() {
  spaces.value = await api<Space[]>("/workspaces");
  const id = sessionStorage.getItem(storageKey());
  active.value = spaces.value.find((s) => s.id === id) || spaces.value[0];
  sessionStorage.setItem(storageKey(), active.value.id);
  selectSpace(active.value.id, user.value!.id);
  await Promise.all([loadWorkspace(), refreshRoster(), refreshInbox(), loadStars()]);
  let refreshing = false;
  async function check() {
    if (document.hidden || leaving || refreshing) return;
    refreshing = true;
    try {
      const list = await api<Space[]>("/workspaces");
      const current = list.find((s) => s.id === active.value!.id);
      if (!current) {
        switchTo(list[0].id, true);
        return;
      }
      outdated.value =
        current.type === "TEAM" && current.revision > workspaceRevision();
      active.value = current;
      spaces.value = list;
      await Promise.all([refreshInbox(), refreshRoster()]);
    } catch {
      /* 断网时保留当前编辑状态 */
    } finally {
      refreshing = false;
    }
  }
  window.addEventListener("focus", check);
  window.setInterval(check, 8000);
}
export const roleLabel = {
  OWNER: "所有者",
  ADMIN: "管理员",
  MEMBER: "全权限成员",
};
export const selected = ref<Person>();
export const outstanding = ref<Ticket[]>([]);
export async function refreshTeam() {
  const list = manager.value
    ? await api<Ticket[]>(base() + "/invitations")
    : [];
  outstanding.value = list;
  await refreshRoster();
}
export function manageable(role: Role) {
  return (
    role !== "OWNER" &&
    (active.value?.role === "OWNER" || (manager.value && role === "MEMBER"))
  );
}
export const issued = ref<Ticket>();
export const dateText = (date: string) => date.slice(0, 16).replace("T", " ");
export function remaining(date: string) {
  const mins = Math.ceil((Date.parse(date) - Date.now()) / 60000);
  return mins <= 0
    ? "已过期"
    : "还剩" +
        (mins >= 1440
          ? Math.floor(mins / 1440) + " 天"
          : mins >= 60
            ? Math.floor(mins / 60) + " 小时"
            : mins + " 分钟");
}
export const inviteLink = ref("");
export function showLink(ticket: Ticket) {
  issued.value = ticket;
  inviteLink.value =
    location.origin +
    location.pathname +
    "#/invite/" +
    ticket.id +
    "?key=" +
    ticket.token;
  dialog.value = "邀请已创建";
}
