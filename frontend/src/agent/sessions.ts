import { computed, ref, watch } from "vue";
import { api, demo } from "../api/client";
import { active } from "../api/spaces";
import { user } from "../api/auth";
import type { Draft, Scope } from "./tools";
import type { AgentMessage, AgentStep } from "./agentTypes";
import {
  normalizeThinkingEffort,
  type RequestThinkingEffort,
} from "./modelSettings";
import {
  normalizeStoredTaskLog,
  normalizeStoredTasks,
  type ChatTask,
  type TaskLogEntry,
} from "./tasks";
// 持久化契约：正式模式整 blob 存 /me/agent-chats（GET 列表 / PUT {title, chat} /
// DELETE），按账号+空间隔离（X-Workspace 由 api/client 注入）；demo 存 localStorage。
export type ChatAnnotation = {
  id: string;
  quote: string;
  location: string;
  createdAt: number;
  note?: string;
};
export type PendingDocumentEdit = {
  documentId: string;
  kind: "脚本" | "分镜";
  body: string;
  rows: { text: string; seconds: number; size: string }[];
  updatedAt: number;
};
export type Chat = {
  id: string;
  title: string;
  scope: Scope;
  input: string;
  draft?: Draft;
  proposed?: Draft;
  documentEdits?: Record<string, PendingDocumentEdit>;
  history?: AgentMessage[];
  annotations?: ChatAnnotation[];
  tasks?: ChatTask[];
  pendingTasks?: ChatTask[];
  tasksRequireConfirm?: boolean;
  taskLog?: TaskLogEntry[];
  tableId?:string;
  tableJob?:import("./tablePlan").TableJob;
  pendingTable?:import("./tablePlan").PendingTable;
  discussionOnly?: boolean;
  webSearchEnabled?: boolean;
  thinkingEffort?: RequestThinkingEffort;
  updatedAt?: number;
  messages: {
    prompt: string;
    text: string;
    boardId?:string;
    tool: string;
    source: string;
    model?: string;
    steps?: AgentStep[];
    thinking?: string;
  }[];
};
type StoredChat = {
  id: string;
  title: string;
  chat: Partial<Chat>;
  updatedAt: number;
};
// 对话 id 与后端 /me/agent-chats 校验一致：^[A-Za-z0-9_-]{1,36}$。
// crypto.randomUUID() 正好 36 字符（含连字符），落在上限内。
export const CHAT_ID_PATTERN = /^[A-Za-z0-9_-]{1,36}$/;
export const isValidChatId = (value: unknown): value is string =>
  typeof value === "string" && CHAT_ID_PATTERN.test(value);
export const newChatId = (): string => crypto.randomUUID();

export function createChat(): Chat {
  return {
    id: newChatId(),
    title: "",
    input: "",
    scope: { primary: "", grants: {} },
    // SearchGateway 未吸收：默认关且当前不可开启（normalizeChat 同样强制 false）。
    webSearchEnabled: false,
    messages: [],
  };
}
function normalizeDocumentEdits(
  input: unknown,
): Record<string, PendingDocumentEdit> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const out: Record<string, PendingDocumentEdit> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const item = value as Partial<PendingDocumentEdit>;
    if (typeof item.documentId !== "string" || !item.documentId) continue;
    const kind = item.kind === "分镜" ? "分镜" : "脚本";
    if (kind === "脚本") {
      if (typeof item.body !== "string") continue;
      out[key] = {
        documentId: item.documentId,
        kind,
        body: item.body,
        rows: [],
        updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : Date.now(),
      };
    } else {
      const rows = Array.isArray(item.rows)
        ? item.rows
            .filter(
              (row) =>
                row &&
                typeof row === "object" &&
                typeof (row as { text?: unknown }).text === "string" &&
                Number.isFinite((row as { seconds?: unknown }).seconds),
            )
            .map((row) => ({
              text: row.text,
              seconds: Number(row.seconds),
              size: typeof row.size === "string" ? row.size : "中景",
            }))
        : [];
      if (!rows.length) continue;
      out[key] = {
        documentId: item.documentId,
        kind,
        body: "",
        rows,
        updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : Date.now(),
      };
    }
  }
  return Object.keys(out).length ? out : undefined;
}
function normalizeDraft(input: unknown): Draft | undefined {
  if (!input || typeof input !== "object") return undefined;
  const d = input as Partial<Draft>;
  if (typeof d.title !== "string" || (d.kind !== "脚本" && d.kind !== "分镜"))
    return undefined;
  const rows = Array.isArray(d.rows)
    ? d.rows
        .filter(
          (row) =>
            row &&
            typeof row === "object" &&
            typeof (row as { text?: unknown }).text === "string" &&
            Number.isFinite((row as { seconds?: unknown }).seconds),
        )
        .map((row) => ({
          text: row.text,
          seconds: Number(row.seconds),
          size: typeof row.size === "string" ? row.size : "中景",
        }))
    : [];
  return {
    title: d.title,
    kind: d.kind,
    body: typeof d.body === "string" ? d.body : "",
    rows,
  };
}

function normalizeChat(input: Partial<Chat> | undefined): Chat | undefined {
  if (!input || typeof input !== "object") return undefined;
  const scope =
    input.scope &&
    typeof input.scope === "object" &&
    input.scope.grants &&
    typeof input.scope.grants === "object"
      ? {
          primary:
            typeof input.scope.primary === "string" ? input.scope.primary : "",
          grants: Object.fromEntries(
            Object.entries(input.scope.grants).filter(
              ([, grant]) => grant === "read" || grant === "write",
            ),
          ),
        }
      : { primary: "", grants: {} };
  return {
    // 旧数据 id 若不符合后端正则（>36 等），换新 id 保住内容而不是丢对话。
    id: isValidChatId(input.id) ? input.id : newChatId(),
    title: typeof input.title === "string" ? input.title : "",
    scope,
    input: typeof input.input === "string" ? input.input : "",
    messages: Array.isArray(input.messages)
      ? input.messages.filter(
          (m) =>
            m &&
            typeof m === "object" &&
            typeof m.prompt === "string" &&
            typeof m.text === "string",
        )
      : [],
    tableJob: Array.isArray(input.tableJob?.fields)&&typeof input.tableJob?.prompt==="string" ? input.tableJob : undefined,
    pendingTable: Array.isArray(input.pendingTable?.fields) ? input.pendingTable : undefined,
    tableId: typeof input.tableId==="string"?input.tableId:undefined,
    discussionOnly: input.discussionOnly===true,
    draft: normalizeDraft(input.draft),
    proposed: normalizeDraft(input.proposed),
    documentEdits: normalizeDocumentEdits(input.documentEdits),
    history: Array.isArray(input.history) ? input.history : undefined,
    tasks: normalizeStoredTasks(input.tasks),
    pendingTasks: normalizeStoredTasks(input.pendingTasks),
    tasksRequireConfirm:
      typeof input.tasksRequireConfirm === "boolean"
        ? input.tasksRequireConfirm
        : undefined,
    taskLog: normalizeStoredTaskLog(input.taskLog),
    // SearchGateway 未吸收：存量 true 也不生效，避免假装联网。
    webSearchEnabled: false,
    thinkingEffort: (() => {
      const effort = normalizeThinkingEffort(input.thinkingEffort);
      return effort === "auto" ? undefined : effort;
    })(),
    annotations: Array.isArray(input.annotations)
      ? input.annotations.filter(
          (item) =>
            item &&
            typeof item.id === "string" &&
            typeof item.quote === "string" &&
            typeof item.location === "string",
        )
      : undefined,
    updatedAt:
      typeof input.updatedAt === "number" ? input.updatedAt : undefined,
  };
}

let flushNow: () => Promise<void> = async () => {};
export function saveChatsNow() {
  return flushNow();
}

export function useChats() {
  const spaceKey = computed(() =>
    demo
      ? "demo"
      : user.value && active.value
        ? `${user.value.id}:${active.value.id}`
        : "",
  );
  const chats = ref<Chat[]>([]);
  const problem = ref(false);
  const loading = ref(false);
  const last = new Map<string, string>();
  let loadedKey = "";
  let timer = 0;
  let retry = 0;
  let saving = false;
  let finished=Promise.resolve();
  let dirty = false;

  function titleOf(c: Chat) {
    const title = (c.title || "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (title) return title;
    const first =
      c.messages?.[0]?.prompt?.replace(/\s+/g, " ").trim().slice(0, 200) || "";
    return first || "新对话";
  }
  function hasContent(c: Chat) {
    return !!(
      (c.title || "").trim() ||
      c.messages?.length ||
      c.draft ||
      c.tableJob ||
      c.pendingTable ||
      c.proposed ||
      (c.documentEdits && Object.keys(c.documentEdits).length) ||
      c.tasks?.length ||
      c.pendingTasks?.length ||
      c.taskLog?.length ||
      c.history?.length
    );
  }
  function saveDemo() {
    try {
      localStorage.setItem("frame:chat:demo", JSON.stringify(chats.value));
      problem.value = false;
    } catch {
      problem.value = true;
    }
  }

  async function load() {
    window.clearTimeout(timer);
    window.clearTimeout(retry);
    const keyNow = spaceKey.value;
    loadedKey = "";
    last.clear();
    dirty = false;
    if (!keyNow) {
      chats.value = [];
      loading.value = false;
      return;
    }
    loading.value = true;
    problem.value = false;
    try {
      if (demo) {
        let raw: string | null = null;
        try {
          raw = localStorage.getItem("frame:chat:demo");
          if (!raw) raw = sessionStorage.getItem("frame:chat:demo");
        } catch {
          raw = null;
        }
        let data: unknown = [];
        try {
          data = JSON.parse(raw || "[]");
        } catch {
          data = [];
        }
        const loaded = (Array.isArray(data) ? data : [])
          .map((item) => normalizeChat(item))
          .filter(Boolean) as Chat[];
        chats.value = loaded;
        loadedKey = keyNow;
        for (const c of loaded) last.set(c.id, JSON.stringify(c));
        if (raw) saveDemo();
        return;
      }
      const saved = await api<StoredChat[]>("/me/agent-chats");
      if (spaceKey.value !== keyNow) return;
      const loaded = saved
        .map((item) =>
          normalizeChat({
            ...(item.chat || {}),
            id: item.id,
            title: item.chat?.title || item.title,
            updatedAt: item.updatedAt,
          }),
        )
        .filter(Boolean) as Chat[];
      const migrated: Chat[] = [];
      try {
        const legacyKey = `frame:chat:${keyNow}`;
        const raw = sessionStorage.getItem(legacyKey);
        if (raw) {
          const old = JSON.parse(raw);
          if (Array.isArray(old))
            for (const item of old) {
              const chat = normalizeChat(item);
              if (chat && !loaded.some((c) => c.id === chat.id))
                migrated.push(chat);
            }
          sessionStorage.removeItem(legacyKey);
        }
      } catch {
        /* legacy tab cache is optional */
      }
      chats.value = [...loaded, ...migrated];
      loadedKey = keyNow;
      for (const c of loaded) last.set(c.id, JSON.stringify(c));
      if (migrated.length) scheduleSave();
    } catch {
      if (spaceKey.value !== keyNow) return;
      problem.value = true;
      loadedKey = "";
      retry = window.setTimeout(() => {
        if (spaceKey.value === keyNow) void load();
      }, 5000);
    } finally {
      if (spaceKey.value === keyNow) loading.value = false;
    }
  }

  function scheduleSave() {
    if (demo) {
      window.clearTimeout(timer);
      timer = window.setTimeout(saveDemo, 200);
      return;
    }
    if (!loadedKey || loadedKey !== spaceKey.value) return;
    dirty = true;
    window.clearTimeout(timer);
    window.clearTimeout(retry);
    timer = window.setTimeout(() => void flushSaves(), 350);
  }

  async function flushSaves() {
    if (demo) {
      saveDemo();
      return;
    }
    const keyNow = spaceKey.value;
    if (!keyNow || loadedKey !== keyNow) return;
    if (saving) {
      dirty = true;
      return;
    }
    saving = true;
    let release!:()=>void
    finished=new Promise<void>(resolve=>{release=resolve})
    dirty = false;
    let failed = false;
    const snapshot = [...chats.value];
    try {
      for (const c of snapshot) {
        if (!chats.value.some((item) => item.id === c.id)) continue;
        const text = JSON.stringify(c);
        if (!hasContent(c) || last.get(c.id) === text) continue;
        const saved = await api<StoredChat>(
          `/me/agent-chats/${encodeURIComponent(c.id)}`,
          "PUT",
          { title: titleOf(c), chat: JSON.parse(text) },
          undefined,
          30000,
        );
        if (spaceKey.value !== keyNow || loadedKey !== keyNow) break;
        if (chats.value.some((item) => item.id === c.id)) {
          if (JSON.stringify(c) === text) {
            c.updatedAt = saved.updatedAt;
            last.set(c.id, JSON.stringify(c));
          }
        }
      }
      problem.value = false;
    } catch {
      failed = true;
      problem.value = true;
    } finally {
      saving = false;
      release()
    }
    if (spaceKey.value !== keyNow || loadedKey !== keyNow) return;
    if (failed) {
      window.clearTimeout(retry);
      retry = window.setTimeout(() => {
        if (loadedKey === spaceKey.value) void flushSaves();
      }, 5000);
      return;
    }
    const changed = chats.value.some(
      (c) => hasContent(c) && last.get(c.id) !== JSON.stringify(c),
    );
    if (dirty || changed) scheduleSave();
  }

  async function removeChat(key: string) {
    window.clearTimeout(timer);
    chats.value = chats.value.filter((c) => c.id !== key);
    last.delete(key);
    if (demo) {
      saveDemo();
      return;
    }
    if (!spaceKey.value) return;
    while (saving) await new Promise((resolve) => setTimeout(resolve, 20));
    try {
      await api(`/me/agent-chats/${encodeURIComponent(key)}`, "DELETE");
      problem.value = false;
    } catch {
      problem.value = true;
    }
  }

  watch(spaceKey, () => void load(), { immediate: true });
  watch(chats, scheduleSave, { deep: true });
  flushNow = async () => {
    while(saving)await finished
    window.clearTimeout(timer);
    await flushSaves();
  };
  return { chats, problem, loading, removeChat };
}
