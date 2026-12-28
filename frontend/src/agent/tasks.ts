export type TaskStatus = "pending" | "in_progress" | "done" | "cancelled";

export type ChatTask = {
  id: string;
  title: string;
  status: TaskStatus;
  note?: string;
  createdAt: number;
  updatedAt: number;
};

export type TaskLogKind =
  | "proposed"
  | "confirmed"
  | "cancelled"
  | "updated"
  | "cleared"
  | "settings";

export type TaskLogEntry = {
  id: string;
  at: number;
  kind: TaskLogKind;
  text: string;
};

export const MAX_TASK_LOG = 30;

export const TASK_STATUSES: TaskStatus[] = [
  "pending",
  "in_progress",
  "done",
  "cancelled",
];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending: "待办",
  in_progress: "进行中",
  done: "已完成",
  cancelled: "已取消",
};

export const MAX_TASKS = 20;
export const MAX_TASK_TITLE = 160;
export const MAX_TASK_NOTE = 600;

function normalizeStatus(raw: unknown): TaskStatus | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (value === "pending" || value === "todo" || value === "待办") return "pending";
  if (
    value === "in_progress" ||
    value === "doing" ||
    value === "active" ||
    value === "进行中"
  )
    return "in_progress";
  if (value === "done" || value === "completed" || value === "完成" || value === "已完成")
    return "done";
  if (
    value === "cancelled" ||
    value === "canceled" ||
    value === "dropped" ||
    value === "取消" ||
    value === "已取消"
  )
    return "cancelled";
  return undefined;
}

export type TaskPlanResult =
  | { ok: true; tasks: ChatTask[] }
  | { ok: false; error: string };

/**
 * Normalize a full task plan submitted by the model. Existing ids / createdAt are
 * preserved when a task matches by id (or by title when no id is given), so the
 * task list has a stable lifecycle across turns and context compactions.
 */
export function parseTaskPlanInput(
  raw: unknown,
  existing: ChatTask[] = [],
  now = Date.now(),
): TaskPlanResult {
  if (!Array.isArray(raw))
    return { ok: false, error: "tasks 必须是任务数组，请传入完整的任务清单" };
  if (raw.length > MAX_TASKS)
    return { ok: false, error: `任务最多 ${MAX_TASKS} 项，请合并或精简后再提交` };
  const byId = new Map(existing.map((task) => [task.id, task]));
  const byTitle = new Map(existing.map((task) => [task.title, task]));
  const usedIds = new Set<string>();
  const tasks: ChatTask[] = [];
  let nextNumber = 1;
  for (const item of existing) {
    const match = /^task-(\d+)$/.exec(item.id);
    if (match) nextNumber = Math.max(nextNumber, Number(match[1]) + 1);
  }
  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index];
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      return { ok: false, error: `第 ${index + 1} 项不是有效的任务对象` };
    const value = entry as Record<string, unknown>;
    const title = typeof value.title === "string" ? value.title.trim() : "";
    if (!title)
      return { ok: false, error: `第 ${index + 1} 项缺少 title` };
    if (title.length > MAX_TASK_TITLE)
      return {
        ok: false,
        error: `第 ${index + 1} 项标题超过 ${MAX_TASK_TITLE} 字符，请精简`,
      };
    const status = normalizeStatus(value.status ?? "pending");
    if (!status)
      return {
        ok: false,
        error: `第 ${index + 1} 项状态无效，只能是 pending / in_progress / done / cancelled`,
      };
    const note =
      typeof value.note === "string" && value.note.trim()
        ? value.note.trim().slice(0, MAX_TASK_NOTE)
        : undefined;
    const providedId =
      typeof value.id === "string" && value.id.trim() ? value.id.trim() : "";
    const prior =
      (providedId && byId.get(providedId)) ||
      (!providedId ? byTitle.get(title) : undefined) ||
      byTitle.get(title);
    let taskId = prior?.id || providedId || "";
    if (!taskId || usedIds.has(taskId) || (!prior && byId.has(taskId))) {
      while (usedIds.has(`task-${nextNumber}`) || byId.has(`task-${nextNumber}`))
        nextNumber += 1;
      taskId = `task-${nextNumber}`;
      nextNumber += 1;
    }
    usedIds.add(taskId);
    tasks.push({
      id: taskId,
      title,
      status,
      note,
      createdAt: prior?.createdAt ?? now,
      updatedAt: prior && prior.title === title && prior.status === status && prior.note === note ? prior.updatedAt : now,
    });
  }
  return { ok: true, tasks };
}

export function normalizeStoredTasks(input: unknown): ChatTask[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const tasks: ChatTask[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const value = item as Partial<ChatTask>;
    const title = typeof value.title === "string" ? value.title.trim() : "";
    const status = normalizeStatus(value.status);
    if (!title || !status) continue;
    const id =
      typeof value.id === "string" && value.id.trim()
        ? value.id.trim()
        : `task-${tasks.length + 1}`;
    const now = Date.now();
    tasks.push({
      id,
      title: title.slice(0, MAX_TASK_TITLE),
      status,
      note:
        typeof value.note === "string" && value.note.trim()
          ? value.note.trim().slice(0, MAX_TASK_NOTE)
          : undefined,
      createdAt: Number.isFinite(value.createdAt) ? Number(value.createdAt) : now,
      updatedAt: Number.isFinite(value.updatedAt) ? Number(value.updatedAt) : now,
    });
    if (tasks.length >= MAX_TASKS) break;
  }
  return tasks.length ? tasks : undefined;
}

export function normalizeStoredTaskLog(input: unknown): TaskLogEntry[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const allowed: TaskLogKind[] = [
    "proposed",
    "confirmed",
    "cancelled",
    "updated",
    "cleared",
    "settings",
  ];
  const out: TaskLogEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const value = item as Partial<TaskLogEntry>;
    const text = typeof value.text === "string" ? value.text.trim() : "";
    if (!text) continue;
    const kind = allowed.includes(value.kind as TaskLogKind)
      ? (value.kind as TaskLogKind)
      : "updated";
    out.push({
      id:
        typeof value.id === "string" && value.id
          ? value.id
          : `log-${out.length + 1}`,
      at: Number.isFinite(value.at) ? Number(value.at) : Date.now(),
      kind,
      text: text.slice(0, 300),
    });
    if (out.length >= MAX_TASK_LOG) break;
  }
  return out.length ? out : undefined;
}

export type TaskPlanChange = {
  requiresConfirmation: boolean;
  added: string[];
  changed: string[];
  removed: string[];
};

/**
 * Decide whether a new task plan changes scope relative to the active plan.
 * Status / note updates to existing tasks are routine; newly added tasks,
 * renamed goals or dropped tasks must be reviewed by the user first.
 */
export function classifyTaskPlanChange(
  active: ChatTask[],
  next: ChatTask[],
): TaskPlanChange {
  const activeById = new Map(active.map((task) => [task.id, task]));
  const nextIds = new Set(next.map((task) => task.id));
  const added: string[] = [];
  const changed: string[] = [];
  for (const task of next) {
    const prior = activeById.get(task.id);
    if (!prior) added.push(task.title);
    else if (prior.title !== task.title)
      changed.push(`${prior.title} → ${task.title}`);
  }
  const removed = active
    .filter((task) => !nextIds.has(task.id))
    .map((task) => task.title);
  return {
    requiresConfirmation:
      added.length > 0 || changed.length > 0 || removed.length > 0,
    added,
    changed,
    removed,
  };
}

export function isBlockedByPendingPlan(
  pendingCount: number,
  tool: { name: string; access: string },
): boolean {
  if (!pendingCount) return false;
  if (tool.name === "update_task_plan") return false;
  if (tool.name === "delegate_task") return true;
  return tool.access !== "read";
}

export function formatPendingTaskPlanForPrompt(
  tasks: ChatTask[] | undefined,
): string {
  const list = tasks || [];
  if (!list.length) return "";
  const lines = [
    "待确认任务计划（用户尚未确认，尚未生效）：",
  ];
  for (const task of list) {
    const note = task.note ? ` — ${task.note.slice(0, 220)}` : "";
    lines.push(
      `- [${TASK_STATUS_LABELS[task.status]}] #${task.id} ${task.title}${note}`,
    );
  }
  lines.push(
    "在用户点击确认之前，不要执行写入（write_*_draft、update_*_document）、delegate_task 或其他执行类工具，也不要声称任务已经开始；只能向用户说明或调整计划并等待确认。",
  );
  return lines.join("\n");
}

export function taskSummary(tasks: ChatTask[] | undefined) {
  const list = tasks || [];
  return {
    total: list.length,
    pending: list.filter((task) => task.status === "pending").length,
    inProgress: list.filter((task) => task.status === "in_progress").length,
    done: list.filter((task) => task.status === "done").length,
    cancelled: list.filter((task) => task.status === "cancelled").length,
    active: list.filter(
      (task) => task.status === "pending" || task.status === "in_progress",
    ).length,
  };
}

/**
 * Prompt block for the current task plan. It is part of the system prompt, so it
 * is refreshed on every agent step and survives context compaction even when the
 * earlier tool calls that created the tasks are summarized away.
 */
export function formatTaskPlanForPrompt(tasks: ChatTask[] | undefined): string {
  const list = tasks || [];
  if (!list.length) return "";
  const lines = [
    "当前任务计划（由 update_task_plan 维护；跨轮次和上下文压缩保留。请在开始、推进、完成或取消任务时调用 update_task_plan 更新完整清单）：",
  ];
  for (const task of list) {
    const note = task.note ? ` — ${task.note.slice(0, 220)}` : "";
    lines.push(
      `- [${TASK_STATUS_LABELS[task.status]}] #${task.id} ${task.title}${note}`,
    );
  }
  const counts = taskSummary(list);
  lines.push(
    `任务统计：共 ${counts.total} 项，进行中 ${counts.inProgress}，待办 ${counts.pending}，已完成 ${counts.done}，已取消 ${counts.cancelled}。继续推进未完成的任务时请以此为准。`,
  );
  return lines.join("\n");
}
