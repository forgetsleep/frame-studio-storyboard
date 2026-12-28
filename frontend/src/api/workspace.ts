import { api, ApiError, actorId, spaceId } from "./client";
import type { initial, Doc } from "../service";
import { ref } from "vue";
import {
  payloadOf, payloadJson, saveDraft, listDrafts, deleteDraft,
  clearConfirmedDrafts, legacyScriptDrafts, deleteLegacyDraft, tabId,
  draftState, flushDrafts, type DraftRecord, type DocPayload,
} from "./drafts";

type Studio = ReturnType<typeof initial>;
type State = Pick<Studio, "projects" | "docs"> & {
  workspaceId: string;
  revision: number;
  preferences: Partial<Omit<Studio, "projects" | "docs">>;
};
type WorkspaceWrite = Omit<State, "projects"> & {
  projects: Array<Omit<State["projects"][number], "favorite"> & { favorite?: never }>;
};
let state: State;
export const status = ref("");
export const pending = ref(false);
export const conflict = ref(false);
export const failed = ref(false);
let suppressSave = false;
export function suppressNextSave() { suppressSave = true; }
export function consumeSuppressSave() {
  const value = suppressSave;
  suppressSave = false;
  return value;
}
let epoch = 0;
export async function loadWorkspace() {
  const loaded = await api<State>("/frame/workspace");
  epoch++;
  state = loaded;
  confirmed = new Map(state.docs.map((d) => [d.id, payloadJson(d as Doc)]));
}
export function workspace(): Studio {
  return {
    assets: [], scenes: {}, sources: {}, catalog: {}, folders: [],
    members: [], logs: [], welcome: false, view: 0, sort: 0,
    ...state.preferences, projects: state.projects, docs: state.docs,
  };
}

/**
 * 11.1-A 保存引擎：generation 只随真实编辑递增；发送深拷贝快照，
 * 响应只确认它携带的那一代；只有最新内容获确认才显示「已保存」。
 * 409 停自动重试并保留草稿供差异/下载；断网恢复自动重试。
 */
let saving = false, generation = 0, confirmedGeneration = 0, timer = 0, timerPending = false,
  wasOfflineFailure = false, retryAttempt = 0, retryTimer = 0;
let draftPromise: Promise<boolean> = Promise.resolve(true);
const RETRY_DELAYS = [2000, 5000, 15000, 30000]; // 有界重试，禁止无限重试
let confirmed = new Map<string, string>();
let workspaceData: Studio | undefined;
export function bindWorkspace(data: Studio) { workspaceData = data; }
const clock = (t = Date.now()) =>
  new Date(t).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });

export type RecoveryItem = {
  record: DraftRecord; canApply: boolean; reason: string;
  /** 提示出现时的快照：恢复前据此复检账户/空间/版本/提示后是否又编辑。 */
  shownGeneration: number; shownDocJson: string | null; shownRevision: number;
  accountId: string; workspaceId: string;
};
export const recovery = ref<RecoveryItem[]>([]);
export const conflictInfo = ref<{
  serverRevision: number; serverDocs: DocPayload[];
  localDocs: (DocPayload | null)[]; at: number;
} | null>(null);

function queueDrafts(data: Studio, seq: number): Promise<boolean> {
  const account = actorId(), ws = spaceId() || state?.workspaceId;
  if (!account || !ws) return Promise.resolve(false);
  const jobs: Promise<boolean>[] = [];
  const seen = new Set<string>();
  for (const doc of data.docs) {
    seen.add(doc.id);
    const json = payloadJson(doc);
    if (confirmed.get(doc.id) === json) continue;
    jobs.push(saveDraft({
      key: [account, ws, doc.id, tabId()].join("|"), format: 1,
      accountId: account, workspaceId: ws, docId: doc.id, docName: doc.name,
      tabId: tabId(), baseRevision: state.revision, editedAt: Date.now(),
      seq, payload: JSON.parse(json),
      // 可信基线：服务器当前确认稿；无此文档 = 离线新建（服务器无对应 ID）。
      basePayloadJson: confirmed.has(doc.id) ? confirmed.get(doc.id)! : null,
      isNew: !confirmed.has(doc.id),
    }));
  }
  for (const id of confirmed.keys()) {
    if (seen.has(id)) continue;
    jobs.push(saveDraft({
      key: [account, ws, id, tabId()].join("|"), format: 1,
      accountId: account, workspaceId: ws, docId: id, docName: "已删除文档",
      tabId: tabId(), baseRevision: state.revision, editedAt: Date.now(),
      seq, deleted: true, payload: null,
      basePayloadJson: confirmed.get(id)!, isNew: false,
    }));
  }
  const all = Promise.all(jobs).then((r) => r.every(Boolean));
  draftPromise = all;
  return all;
}
const localLabel = () => draftState.value.state === "failed"
  ? "本机草稿未能保存，刷新或关页将丢失未保存修改"
  : "本机草稿已存 " + clock(draftState.value.at || Date.now()) + " · 尚未同步服务器";

export function schedule(data: Studio, immediate = false, edited = true) {
  if (edited) {
    generation++;
    pending.value = true;
    const seq = generation;
    // 保存标签只能依据已完成写入：草稿落盘确认后才更新本机状态文案。
    void queueDrafts(data, seq).then((ok) => {
      if (seq !== generation) return;
      if (!ok) status.value = "未保存 · " + localLabel();
      else if (failed.value || conflict.value)
        status.value = (conflict.value ? "保存冲突 · " : "未保存到服务器 · ") + localLabel();
    });
  } else if (generation > confirmedGeneration) pending.value = true;
  if (immediate && !edited) retryAttempt = 0; // 手动重试重置有界重试计数
  if (conflict.value) {
    status.value = "保存冲突 · 本地修改已保留在本机，未覆盖服务器";
    return;
  }
  if (saving || (failed.value && !immediate)) return;
  clearTimeout(timer);
  if (pending.value && !failed.value) status.value = "等待保存";
  timerPending = true;
  timer = window.setTimeout(() => { timerPending = false; void save(data); }, immediate ? 0 : 450);
}

async function onConflict(data: Studio, localDocs: (DocPayload | null)[]) {
  conflict.value = true; failed.value = true; pending.value = true;
  status.value = "保存冲突 · 本地修改已保留在本机，未覆盖服务器";
  await queueDrafts(data, generation);
  status.value = "保存冲突 · " + localLabel() + "，未覆盖服务器";
  try {
    const server = await api<State>("/frame/workspace");
    conflictInfo.value = {
      serverRevision: server.revision,
      serverDocs: server.docs.map((d) => payloadOf(d as Doc)),
      localDocs, at: Date.now(),
    };
  } catch {
    conflictInfo.value = { serverRevision: state.revision, serverDocs: [], localDocs, at: Date.now() };
  }
}

async function save(data: Studio) {
  if (saving || conflict.value) return;
  const sent = generation;
  const sentEpoch = epoch, sentAccount = actorId(), sentSpace = spaceId();
  const snapshot = JSON.parse(JSON.stringify({
    projects: data.projects, docs: data.docs,
    preferences: (() => { const { projects, docs, ...rest } = data; return rest; })(),
  })) as { projects: Studio["projects"]; docs: Studio["docs"]; preferences: Record<string, unknown> };
  const sentPayloads = new Map(snapshot.docs.map((d) => [d.id, payloadJson(d as Doc)]));
  saving = true; failed.value = false; status.value = "正在保存";
  try {
    const response = await api<{ revision: number }>("/frame/workspace", "PUT", {
      workspaceId: state.workspaceId, revision: state.revision,
      projects: snapshot.projects.map(({ favorite, ...p }) => p),
      docs: snapshot.docs.map((d) => ({
        ...d, comments: [], shots: d.shots.map((s) => ({ ...s, comments: [] })),
      })),
      preferences: snapshot.preferences,
    } satisfies WorkspaceWrite);
    if (sentEpoch !== epoch || sentAccount !== actorId() || sentSpace !== spaceId())
      return; // 账号/空间已切换：旧响应不得回退新上下文状态
    retryAttempt = 0;
    state.revision = response.revision;
    confirmed = sentPayloads;
    confirmedGeneration = Math.max(confirmedGeneration, sent);
    void clearConfirmedDrafts(actorId(), spaceId() || state.workspaceId, sent, confirmed);
    recovery.value = recovery.value.filter(
      (item) => confirmed.get(item.record.docId) !== JSON.stringify(item.record.payload));
    if (sent === generation) {
      pending.value = false;
      status.value = (wasOfflineFailure ? "已保存（网络恢复）· 服务器已同步 " : "已保存 · 服务器已同步 ") + clock();
      wasOfflineFailure = false;
    } else {
      pending.value = true; status.value = "等待保存";
      schedule(data, true, false);
    }
  } catch (e) {
    if (sentEpoch !== epoch || sentAccount !== actorId() || sentSpace !== spaceId()) return;
    if (e instanceof ApiError && e.status === 409) {
      // 冲突副本用发送快照（不是失败后又编辑的当前稿），双方保留、禁止静默覆盖。
      await onConflict(data, snapshot.docs.map((d) => payloadOf(d as Doc)));
    } else {
      failed.value = true; pending.value = true;
      wasOfflineFailure = e instanceof ApiError && e.status === 0;
      await queueDrafts(data, generation); // 等本机写入落定后再下结论
      status.value = e instanceof ApiError && e.status === 401
        ? "登录已失效 · " + localLabel() + "，请在新标签页登录同一账户后重试"
        : "未保存到服务器 · " + (e as Error).message + " · " + localLabel();
      if (wasOfflineFailure && retryAttempt < RETRY_DELAYS.length && !conflict.value) {
        const delay = RETRY_DELAYS[retryAttempt++];
        clearTimeout(retryTimer);
        retryTimer = window.setTimeout(() => {
          if (!conflict.value && pending.value) { failed.value = false; void save(data); }
        }, delay);
      }
      if (sent !== generation && !wasOfflineFailure) schedule(data, true, false);
    }
  } finally {
    saving = false;
    if (pending.value && !failed.value && !conflict.value) schedule(data, true, false);
  }
}
export const workspaceRevision = () => state.revision;
export const workspaceId = () => state.workspaceId;

let flushPromise: Promise<void> | null = null;
export function flush(data: Studio): Promise<void> {
  if (conflict.value)
    return draftPromise.then(() => {
      throw Error("保存冲突：本地修改已保留，请查看差异或下载副本后重新加载");
    });
  if (flushPromise) return flushPromise;
  flushPromise = (async () => {
    schedule(data, true, false);
    const deadline = Date.now() + 60000;
    while (pending.value) {
      if (failed.value && !saving && !timerPending && retryAttempt >= RETRY_DELAYS.length)
        throw Error(status.value);
      if (failed.value && !saving && !timerPending && !wasOfflineFailure)
        throw Error(status.value);
      if (conflict.value) throw Error(status.value);
      if (Date.now() > deadline) throw Error("保存超时，本地草稿已保留，请检查网络后重试");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  })().finally(() => { flushPromise = null; });
  return flushPromise;
}

let operation: Promise<unknown> = Promise.resolve();
function serialize<T>(run: () => Promise<T>): Promise<T> {
  const next = operation.then(run, run);
  operation = next.catch(() => {});
  return next;
}

/** 团队版本接口（里程碑/恢复/复制）已落库后同步本地 revision 与确认基线，
 * 避免下一次整空间 PUT 用旧 revision 触发 409。 */
export function applyVersionResult(revision: number, data: Doc) {
  if (state && typeof revision === "number" && revision > state.revision)
    state.revision = revision;
  confirmed.set(data.id, payloadJson(data));
}

export function versionCommand(id: string, note: string, restore?: number, name?: string, personal = false) {
  return serialize(async () => {
    const data = workspaceData;
    if (!data) throw Error("工作空间尚未加载");
    await flush(data);
    const sent = generation;
    saving = true; pending.value = true; status.value = "正在保存版本";
    try {
      const result = await api<{ revision: number; data: Studio["docs"][number] }>(
        "/frame/documents/" + id + "/versions", "POST",
        { workspaceId: state.workspaceId, revision: state.revision, note, restore, name, personal });
      state.revision = result.revision;
      confirmed.set(id, payloadJson(result.data as Doc));
      confirmedGeneration = Math.max(confirmedGeneration, sent);
      void clearConfirmedDrafts(actorId(), spaceId() || state.workspaceId, sent, confirmed);
      if (sent === generation) { pending.value = false; status.value = "已保存 " + clock(); }
      else { pending.value = true; status.value = "等待保存"; schedule(data, true, false); }
      return result.data;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        await onConflict(data, data.docs.map((d) => payloadOf(d)));
      } else {
        failed.value = false;
        status.value = "版本操作未确认 · " + (e as Error).message;
        pending.value = sent !== generation;
        if (pending.value) schedule(data, true, false);
      }
      throw e;
    } finally {
      saving = false;
      if (pending.value && !failed.value && !conflict.value) schedule(data, true, false);
    }
  });
}

export function importDraft(data: Studio, next: Studio, history: unknown[]) {
  return serialize(async () => {
    await flush(data);
    const sent = generation;
    saving = true; pending.value = true; status.value = "正在导入";
    try {
      const snapshot = JSON.parse(JSON.stringify(next)) as Studio;
      const { projects, docs, ...preferences } = snapshot;
      const response = await api<{ revision: number }>("/frame/import", "POST", {
        state: {
          workspaceId: state.workspaceId, revision: state.revision,
          projects: projects.map(({ favorite, ...p }) => p), docs, preferences,
        },
        history,
      });
      state.revision = response.revision;
      confirmed = new Map(docs.map((d) => [d.id, payloadJson(d as Doc)]));
      confirmedGeneration = Math.max(confirmedGeneration, sent);
      void clearConfirmedDrafts(actorId(), spaceId() || state.workspaceId, sent, confirmed);
      if (sent === generation) { pending.value = false; status.value = "已保存 " + clock(); }
      else { pending.value = true; status.value = "等待保存"; schedule(data, true, false); }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        await onConflict(data, data.docs.map((d) => payloadOf(d)));
      } else {
        failed.value = false;
        status.value = "导入未确认 · " + (e as Error).message;
        pending.value = sent !== generation;
        if (pending.value) schedule(data, true, false);
      }
      throw e;
    } finally {
      saving = false;
      if (pending.value && !failed.value && !conflict.value) schedule(data, true, false);
    }
  });
}

type RecoveryOpts = { canEdit?: (projectId: string) => boolean };
function archivedChain(data: Studio, projectId: string): boolean {
  let cur = data.projects.find((x) => x.id === projectId);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    if ((cur as { archived?: boolean }).archived) return true;
    seen.add(cur.id);
    cur = data.projects.find((x) => x.id === (cur as { parent?: string }).parent);
  }
  return false;
}
/**
 * 恢复资格判定（提示时与点击恢复时各跑一遍）：
 * 账户/空间由 key 与 item 快照隔离；权限、归档、已完成只读、服务器当前版本
 * （confirmed 基线）逐项复检；无可信基线旧稿仅供导出；冲突禁止静默覆盖；
 * 离线新建（服务器无对应 ID）可找回为新文档；服务器已删除不静默恢复。
 */
function evaluateRecovery(
  record: DraftRecord, data: Studio, opts: RecoveryOpts,
): { canApply: boolean; reason: string; drop?: boolean } {
  const doc = data.docs.find((d) => d.id === record.docId);
  const parentId = doc?.parent || record.payload?.parent || "";
  const project = data.projects.find((x) => x.id === parentId);
  const archived = parentId ? archivedChain(data, parentId) : false;
  const canEdit = !opts.canEdit || !parentId || opts.canEdit(parentId);
  if (record.deleted && !doc) return { canApply: false, reason: "", drop: true };
  if (doc && !record.deleted && record.payload &&
      JSON.stringify(record.payload) === payloadJson(doc))
    return { canApply: false, reason: "", drop: true };
  if (!doc && !record.deleted) {
    if (record.isNew || record.basePayloadJson === null) {
      if (!project) return { canApply: false, reason: "离线新建文档的所属项目已不存在，草稿保留，仅供下载副本" };
      if (archived) return { canApply: false, reason: "项目已归档（只读），离线新建草稿保留，可下载副本" };
      if (!canEdit) return { canApply: false, reason: "当前账号对该项目无编辑权限，离线新建草稿保留，可下载副本" };
      return { canApply: true, reason: "离线新建文档，服务器无对应 ID，可恢复为新文档" };
    }
    return { canApply: false, reason: "服务器上已不存在此文档（可能已被删除），不静默恢复，草稿仅供下载副本" };
  }
  if (archived) return { canApply: false, reason: "项目已归档（只读），草稿保留，可下载副本" };
  if (!canEdit) return { canApply: false, reason: "当前账号对该项目无编辑权限，草稿保留，可下载副本" };
  if (doc && doc.status === "已完成")
    return { canApply: false, reason: "文档已完成（只读，须审批转回），草稿保留，可下载副本" };
  if (record.legacy)
    return { canApply: false, reason: "旧版草稿缺少可信基线，仅供下载导出，不直接覆盖当前文档" };
  if (record.basePayloadJson === undefined) {
    // 11.1-A 旧稿：只有 baseRevision 与当前服务器版本一致才算可信基线。
    return record.baseRevision === state.revision
      ? { canApply: true, reason: "与服务器基线一致，可恢复到编辑状态" }
      : { canApply: false, reason: "服务器已变化（基线 r" + record.baseRevision + " → r" + state.revision + "），缺少可信基线，仅供下载手工提取，不直接回写" };
  }
  if (record.basePayloadJson === null)
    return { canApply: false, reason: "服务器已出现同 ID 文档，与离线新建稿冲突，禁止静默覆盖，草稿仅供下载副本" };
  const serverNow = confirmed.get(record.docId);
  if (serverNow !== undefined && serverNow === record.basePayloadJson)
    return { canApply: true, reason: "服务器该文档未变化（基线一致），可恢复到编辑状态" };
  return { canApply: false, reason: "服务器该文档已变化（基线 r" + record.baseRevision + " → r" + state.revision + "），冲突时禁止静默覆盖，草稿仅供下载手工提取" };
}

export async function checkRecovery(data: Studio, opts: RecoveryOpts = {}) {
  const account = actorId(), ws = spaceId() || state?.workspaceId;
  if (!account || !ws) return;
  const drafts = await listDrafts(account, ws);
  const legacy = legacyScriptDrafts(account, ws, state.revision)
    .filter((r) => !drafts.some((d) => d.docId === r.docId));
  const byDoc = new Map<string, DraftRecord>();
  for (const r of [...drafts, ...legacy]) {
    const prev = byDoc.get(r.docId);
    if (!prev || r.editedAt > prev.editedAt) byDoc.set(r.docId, r);
  }
  const items: RecoveryItem[] = [];
  for (const record of byDoc.values()) {
    const verdict = evaluateRecovery(record, data, opts);
    if (verdict.drop) { void deleteDraft(record.key); deleteLegacyDraft(record); continue; }
    const doc = data.docs.find((d) => d.id === record.docId);
    items.push({
      record: { ...record, docName: record.docName || record.payload?.name || doc?.name || "未命名文档" },
      canApply: verdict.canApply, reason: verdict.reason,
      shownGeneration: generation,
      shownDocJson: doc ? payloadJson(doc) : null,
      shownRevision: state.revision, accountId: account, workspaceId: ws,
    });
  }
  recovery.value = items;
}

function refuseRecovery(item: RecoveryItem, reason: string): false {
  // 恢复失败不删旧稿：更新提示原因，保留下载/放弃入口。
  recovery.value = recovery.value.map((x) =>
    x === item ? { ...x, canApply: false, reason } : x);
  status.value = "未恢复草稿 · " + reason;
  return false;
}

export function applyRecovery(item: RecoveryItem, data: Studio, opts: RecoveryOpts = {}): boolean {
  const record = item.record;
  // 恢复前重新检查账户、空间（切换后旧提示一律失效）。
  if (item.accountId !== actorId() ||
      item.workspaceId !== (spaceId() || state?.workspaceId))
    return refuseRecovery(item, "账号或空间已切换，旧草稿提示已失效，草稿保留在原账号空间");
  const doc = data.docs.find((d) => d.id === record.docId);
  // 提示出现后又编辑了同一文档：禁止用旧草稿覆盖新编辑。
  if (doc && item.shownDocJson !== null &&
      payloadJson(doc) !== item.shownDocJson &&
      (!record.payload || payloadJson(doc) !== JSON.stringify(record.payload)))
    return refuseRecovery(item, "提示出现后你又编辑了此文档，为避免覆盖新编辑已禁止恢复；草稿保留，可下载副本");
  if (!doc && item.shownDocJson !== null && !record.deleted)
    return refuseRecovery(item, "文档状态已变化（可能已被删除），不静默恢复；草稿保留，可下载副本");
  // 权限/归档/当前版本再次复检（提示后服务器或权限可能已变）。
  const verdict = evaluateRecovery(record, data, opts);
  if (verdict.drop) {
    recovery.value = recovery.value.filter((x) => x !== item);
    void deleteDraft(record.key); deleteLegacyDraft(record);
    return false;
  }
  if (!verdict.canApply) return refuseRecovery(item, verdict.reason);
  if (record.deleted) {
    data.docs = data.docs.filter((d) => d.id !== record.docId);
  } else if (record.payload) {
    const p = record.payload;
    const shots = p.shots.map((draft) => {
      const sh = { ...draft };
      if (sh.narration === null) sh.narration = undefined;
      const old = doc?.shots.find((x) => x.id === sh.id);
      return old
        ? { ...old, ...sh, comments: old.comments, attachments: old.attachments,
            imageHistory: old.imageHistory, prompt: old.prompt, mentions: old.mentions,
            negative: old.negative, edit: old.edit, custom: old.custom, style: old.style }
        : { ...sh, comments: [], attachments: [], imageHistory: [], prompt: "",
            mentions: {}, negative: "", edit: "", custom: "", style: "手绘",
            roleProfile: undefined };
    }) as Doc["shots"];
    if (doc) {
      doc.name = p.name; doc.status = p.status; doc.body = p.body;
      doc.visual = p.visual; doc.dual = p.dual; doc.selected = p.selected;
      doc.shots = shots;
      doc.time = Date.now();
    } else {
      // 离线新建找回：以原 ID 建为新文档（防重复创建：同 ID 已存在已在上方拦截）。
      data.docs.unshift({
        id: p.id, name: p.name, parent: p.parent, type: p.type, status: p.status || "草稿",
        body: p.body, visual: p.visual, dual: p.dual, selected: p.selected, shots,
        time: Date.now(), comments: [], version: 1,
        timeline: { loop: false, captions: true, magnify: 1 }, tracks: [],
        order: ["title", "voice", "desc", "sec"], hidden: [],
        assignment: { owner: "", reviewer: "", due: "" },
        sourceScriptId: "", sourceScriptHash: "", sourceShotHash: "",
      } as unknown as Doc);
    }
  }
  recovery.value = recovery.value.filter((x) => x !== item);
  schedule(data, true, true);
  return true;
}

export async function discardRecovery(item: RecoveryItem) {
  recovery.value = recovery.value.filter((x) => x !== item);
  deleteLegacyDraft(item.record);
  await deleteDraft(item.record.key);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    if (workspaceData && failed.value && !conflict.value) {
      status.value = "网络已恢复，正在重试保存";
      schedule(workspaceData, true, false);
    }
  });
  // 切到后台/关页前尽量把防抖窗口内的保存发出；草稿已在编辑时串行落盘，
  // beforeunload 警告（store.ts）在 pending 时仍会拦截关页。sendBeacon 无法带
  // CSRF 头，故不伪造关页同步，靠本机草稿 + 恢复提示兜底。
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
    if (document.hidden && workspaceData && pending.value && !failed.value && !conflict.value)
      schedule(workspaceData, true, false);
  });
  window.addEventListener("pagehide", () => { void flushDrafts(); });
}
export { draftState };
