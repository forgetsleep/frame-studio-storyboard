import { computed, ref, watch } from "vue";
import { api, demo } from "../api/client";
import { active } from "../api/spaces";
import { user } from "../api/auth";
import { id } from "../service";
import type { Draft, Scope } from "./tools";
import type { AgentMessage, AgentStep } from "./agentTypes";
import type { SubagentRunLog } from "./subagents";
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
  subagents?: SubagentRunLog[];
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
export function createChat(): Chat {
  return {
    id: id(),
    title: "",
    input: "",
    scope: { primary: "", grants: {} },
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
function normalizeChat(input: Partial<Chat> | undefined): Chat | undefined {
  if (!input || typeof input.id !== "string" || !input.id) return undefined;
  const scope =
    input.scope &&
    typeof input.scope === "object" &&
    input.scope.grants &&
    typeof input.scope.grants === "object"
      ? { primary: input.scope.primary || "", grants: input.scope.grants }
      : { primary: "", grants: {} };
  return {
    id: input.id,
    title: typeof input.title === "string" ? input.title : "",
    scope,
    input: typeof input.input === "string" ? input.input : "",
    messages: Array.isArray(input.messages) ? input.messages : [],
    tableJob: Array.isArray(input.tableJob?.fields)&&typeof input.tableJob?.prompt==="string" ? input.tableJob : undefined,
    pendingTable: Array.isArray(input.pendingTable?.fields) ? input.pendingTable : undefined,
    tableId: typeof input.tableId==="string"?input.tableId:undefined,
    discussionOnly: input.discussionOnly===true,
    draft: input.draft,
    proposed: input.proposed,
    documentEdits: normalizeDocumentEdits(input.documentEdits),
    history: Array.isArray(input.history) ? input.history : undefined,
    subagents: Array.isArray(input.subagents) ? input.subagents : undefined,
    tasks: normalizeStoredTasks(input.tasks),
    pendingTasks: normalizeStoredTasks(input.pendingTasks),
    tasksRequireConfirm:
      typeof input.tasksRequireConfirm === "boolean"
        ? input.tasksRequireConfirm
        : undefined,
    taskLog: normalizeStoredTaskLog(input.taskLog),
    webSearchEnabled:
      typeof input.webSearchEnabled === "boolean"
        ? input.webSearchEnabled
        : undefined,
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
