import { ref, computed, watch, onUnmounted } from "vue";
import { api, demo } from "../api/client";
import { active } from "../api/spaces";
import { user } from "../api/auth";
import type { TableJob } from "./tablePlan";

// 后台分镜表任务轮询（2026-12-28 选择性整合 §2.4，适配 Julian 助手抽屉）：
// 任务落库后端，关页面重开由 TaskHub（App 根一处）轮询恢复；BoardChat 只读
// 本对话任务状态，ready 后收集进 pendingTable 逐格勾选确认，不自动写入。
// demo 构建默认关（无后端）；harness 验收用 localStorage 旗标显式开启并 mock API。
export type BackgroundTask = {
  id: string;
  chatId: string;
  projectId?: string;
  title: string;
  status: "running" | "paused" | "failed" | "ready";
  failure?: string;
  revision: number;
  completed: number;
  total: number;
};
const path = "/me/agent-chats/tasks";
export const tasks = ref<BackgroundTask[]>([]);
export const taskError = ref("");
export function backgroundEnabled(): boolean {
  if (!demo) return true;
  try {
    return localStorage.getItem("frame:table-tasks-demo") === "1";
  } catch {
    return false;
  }
}
const scope = computed(() =>
  active.value && user.value ? user.value.id + "/" + active.value.id : "",
);
let seq = 0;
export async function refreshTasks() {
  if (!scope.value || !backgroundEnabled()) return;
  const id = ++seq,
    key = scope.value;
  try {
    const next = await api<BackgroundTask[]>(path);
    if (seq !== id || scope.value !== key) return;
    if (JSON.stringify(next) !== JSON.stringify(tasks.value))
      tasks.value = next;
    taskError.value = "";
  } catch (e) {
    if (seq === id) taskError.value = (e as Error).message;
  }
}
export function useTaskMonitor() {
  let timer: number | undefined,
    epoch = 0;
  async function poll(n: number) {
    await refreshTasks();
    if (n === epoch)
      timer = window.setTimeout(
        () => poll(n),
        tasks.value.some((t) => t.status === "running") ? 1500 : 7000,
      );
  }
  watch(
    scope,
    () => {
      seq++;
      epoch++;
      window.clearTimeout(timer);
      tasks.value = [];
      taskError.value = "";
      if (scope.value && backgroundEnabled()) void poll(epoch);
    },
    { immediate: true },
  );
  onUnmounted(() => {
    epoch++;
    window.clearTimeout(timer);
  });
}
export async function enqueue(input: unknown) {
  const result = await api<{ id: string }>(path, "POST", input);
  await refreshTasks();
  return result.id;
}
export async function controlTask(
  task: BackgroundTask,
  action: "resume" | "pause" | "cancel" | "collect",
) {
  try {
    await api(path + "/" + task.id + "/" + action, "POST", {});
  } finally {
    await refreshTasks();
  }
}
export const readTask = (id: string) => api<TableJob>(path + "/" + id);
export const taskForChat = (chatId: string) =>
  tasks.value.find((t) => t.chatId === chatId);
