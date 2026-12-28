import { ref } from "vue";
import type { Doc, Shot } from "../service";

/**
 * 11.1-A 本地草稿层。
 * 按 账号 + 工作空间 + 文档 + 标签页 分开存 IndexedDB（localStorage 兜底），
 * 只存必要字段与素材引用，不存凭据、媒体二进制或整个团队工作区。
 * 记录基础 revision / 格式版本 / 编辑时间 / 本地序号（seq = 保存引擎 generation）。
 */
export type ShotDraft = Pick<
  Shot,
  | "id" | "title" | "voice" | "dialogue" | "desc" | "size" | "cast" | "sound"
  | "sub" | "sec" | "locked" | "camera" | "angle" | "images" | "reference" | "rev"
> & { narration?: Shot["narration"] | null; narrationTakes?: Shot["narrationTakes"] };
export type DocPayload = {
  id: string; name: string; parent: string; type: string; status: string;
  body: string; visual: string; dual: boolean; selected: string;
  shots: ShotDraft[];
};
export type DraftRecord = {
  key: string;
  format: 1;
  accountId: string;
  workspaceId: string;
  docId: string;
  docName: string;
  tabId: string;
  baseRevision: number;
  editedAt: number;
  seq: number;
  legacy?: boolean;
  deleted?: boolean;
  /** 可信基线：草稿产生时服务器上该文档的 payload JSON；null 表示服务器无此文档（离线新建）。缺失=旧稿无可信基线。 */
  basePayloadJson?: string | null;
  /** 服务器无对应 ID 的离线新建文档。 */
  isNew?: boolean;
  payload: DocPayload | null;
};

export const draftState = ref<{
  state: "idle" | "local" | "failed";
  /** 真实持久化完成时刻（事务 complete / 兜底写入并回读确认后），不是编辑时刻。 */
  at: number;
  docName: string;
  message: string;
  via: "indexeddb" | "localstorage" | "";
  seq: number;
}>({ state: "idle", at: 0, docName: "", message: "", via: "", seq: 0 });

export function tabId(): string {
  try {
    let id = sessionStorage.getItem("huijing-tab-id");
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem("huijing-tab-id", id);
    }
    return id;
  } catch {
    return "tab-unknown";
  }
}

export function payloadOf(doc: Doc): DocPayload {
  return {
    id: doc.id, name: doc.name, parent: doc.parent, type: doc.type,
    status: doc.status, body: doc.body || "", visual: doc.visual || "",
    dual: !!doc.dual, selected: doc.selected || "",
    shots: (doc.shots || []).map((s) => ({
      id: s.id, title: s.title, voice: s.voice, dialogue: s.dialogue,
      desc: s.desc, size: s.size, cast: s.cast, sound: s.sound, sub: s.sub,
      sec: s.sec, locked: !!s.locked, camera: s.camera, angle: s.angle,
      ...(s.narration || s.narrationTakes ? {
        narration: s.narration ? { ...s.narration } : null,
        narrationTakes: s.narrationTakes?.map(take => ({ ...take })) || [],
      } : {}),
      images: [...(s.images || [])], reference: s.reference || "", rev: s.rev || 0,
    })),
  };
}
export const payloadJson = (doc: Doc) => JSON.stringify(payloadOf(doc));

const DB = "huijing-drafts-v1";
const LS_PREFIX = "huijing-draft111-";
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(Error("IndexedDB 不可用"));
    let settled = false;
    const req = window.indexedDB.open(DB, 1);
    const timer = setTimeout(() => {
      if (!settled) { settled = true; reject(Error("IndexedDB 打开超时")); }
    }, 4000);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("drafts"))
        db.createObjectStore("drafts", { keyPath: "key" });
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      // 超时后才打开的连接立即关闭，避免泄漏与后续阻塞。
      if (settled) { try { req.result.close(); } catch { /* 忽略 */ } return; }
      settled = true; resolve(req.result);
    };
    req.onerror = () => { clearTimeout(timer); if (!settled) { settled = true; reject(req.error || Error("IndexedDB 打开失败")); } };
    req.onblocked = () => { clearTimeout(timer); if (!settled) { settled = true; reject(Error("IndexedDB 被其他标签页阻塞")); } };
  });
}
/**
 * 11.1-R：只在事务 complete 时确认成功。request success 后事务仍可能 abort
 * （配额、浏览器回收、强制中止），此时数据并未落盘，绝不能报已保存。
 * abort / error / request error 一律 reject 并关闭连接，交给兜底。
 */
function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        let settled = false;
        let result: T;
        const done = (fn: () => void) => {
          if (settled) return;
          settled = true;
          try { db.close(); } catch { /* 忽略 */ }
          fn();
        };
        let tx: IDBTransaction;
        try { tx = db.transaction("drafts", mode); }
        catch (e) { done(() => reject(e as Error)); return; }
        let req: IDBRequest<T>;
        try { req = run(tx.objectStore("drafts")); }
        catch (e) { try { tx.abort(); } catch { /* 忽略 */ } done(() => reject(e as Error)); return; }
        req.onsuccess = () => { result = req.result; };
        req.onerror = () => { /* 等事务 abort/error 统一 reject；阻止默认冒泡误判 */ };
        tx.oncomplete = () => done(() => resolve(result));
        tx.onabort = () => done(() => reject(tx.error || req.error || Error("IndexedDB 事务已中止，写入未落盘")));
        tx.onerror = () => done(() => reject(tx.error || req.error || Error("IndexedDB 事务失败")));
      }),
  );
}
const valid = (r: unknown): r is DraftRecord => {
  const x = r as DraftRecord;
  return !!x && x.format === 1 && typeof x.key === "string" &&
    typeof x.accountId === "string" && typeof x.workspaceId === "string" &&
    typeof x.docId === "string" && typeof x.baseRevision === "number" &&
    (x.deleted === true || (!!x.payload && Array.isArray(x.payload.shots)));
};
function readFallback(key: string): DraftRecord | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return null;
    const r = JSON.parse(raw);
    return valid(r) ? r : null;
  } catch { return null; }
}

/** 同 key 串行队列：快速输入的写入按序落盘，旧异步完成不得覆盖新状态。 */
const queues = new Map<string, Promise<unknown>>();
const highestSeq = new Map<string, number>();
function enqueue<T>(key: string, run: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.then(run, run);
  queues.set(key, next.catch(() => {}));
  return next;
}
/** 等待全部草稿写入落定（切空间/关页前检查用）。 */
export async function flushDrafts(): Promise<void> {
  await Promise.all([...queues.values()]);
}

async function saveDraftNow(record: DraftRecord): Promise<boolean> {
  // 迟到的旧 seq 直接丢弃：更新的稿已排队/落盘，旧稿不得覆盖，也不得改保存标签。
  if (record.seq < (highestSeq.get(record.key) ?? -1)) return false;
  try {
    await idb("readwrite", (s) => s.put(record));
    highestSeq.set(record.key, Math.max(highestSeq.get(record.key) ?? -1, record.seq));
    // 事务 complete 确认后才清旧兜底；兜底若更新（seq 更大）则保留。
    const fb = readFallback(record.key);
    if (!fb || fb.seq <= record.seq) {
      try { localStorage.removeItem(LS_PREFIX + record.key); } catch { /* 已入 IDB */ }
    }
    if (record.seq >= draftState.value.seq)
      draftState.value = { state: "local", at: Date.now(), docName: record.docName, message: "", via: "indexeddb", seq: record.seq };
    return true;
  } catch (e) {
    // IDB 中止/配额/禁用时退到 localStorage，写入后回读确认才算本机已保存。
    try {
      localStorage.setItem(LS_PREFIX + record.key, JSON.stringify(record));
      const back = readFallback(record.key);
      if (!back || back.seq !== record.seq ||
          JSON.stringify(back.payload) !== JSON.stringify(record.payload))
        throw Error("localStorage 回读不一致");
      highestSeq.set(record.key, Math.max(highestSeq.get(record.key) ?? -1, record.seq));
      if (record.seq >= draftState.value.seq)
        draftState.value = { state: "local", at: Date.now(), docName: record.docName, message: "", via: "localstorage", seq: record.seq };
      return true;
    } catch {
      // 双失败：明确未保存；不删除最后有效副本（旧兜底原样保留）。
      if (record.seq >= draftState.value.seq)
        draftState.value = {
          state: "failed", at: Date.now(), docName: record.docName, via: "", seq: record.seq,
          message: "本机草稿未能保存（" + ((e as Error).message || "存储不可用") +
            "），刷新或关页将丢失未保存修改",
        };
      return false;
    }
  }
}
export function saveDraft(record: DraftRecord): Promise<boolean> {
  if (record.seq < (highestSeq.get(record.key) ?? -1)) return Promise.resolve(false);
  highestSeq.set(record.key, Math.max(highestSeq.get(record.key) ?? -1, record.seq));
  return enqueue(record.key, () => saveDraftNow(record));
}

export async function listDrafts(accountId: string, workspaceId: string): Promise<DraftRecord[]> {
  const found = new Map<string, DraftRecord>();
  const consider = (r: DraftRecord) => {
    if (r.accountId !== accountId || r.workspaceId !== workspaceId) return;
    const prev = found.get(r.key);
    // IDB 与兜底并存时取更新的一份（seq 大者优先），旧兜底不得盖新稿。
    if (!prev || r.seq > prev.seq || (r.seq === prev.seq && r.editedAt > prev.editedAt))
      found.set(r.key, r);
  };
  try {
    const all = await idb<DraftRecord[]>("readonly", (s) => s.getAll());
    for (const r of all || []) {
      if (!valid(r)) { void deleteDraft((r as DraftRecord)?.key || ""); continue; }
      consider(r);
    }
  } catch { /* IDB 不可用时只看兜底 */ }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(LS_PREFIX)) continue;
      try {
        const r = JSON.parse(localStorage.getItem(k) || "null");
        if (valid(r)) consider(r);
        else localStorage.removeItem(k);
      } catch { localStorage.removeItem(k); }
    }
  } catch { /* 存储被禁用 */ }
  return [...found.values()].sort((a, b) => b.editedAt - a.editedAt);
}

/** 删除草稿；maxSeq 给定时仅当现存稿 seq 不大于它才删（防删掉确认后新编辑的稿）。返回是否已清除。 */
export function deleteDraft(key: string, maxSeq?: number): Promise<boolean> {
  if (!key) return Promise.resolve(true);
  return enqueue(key, async () => {
    if (maxSeq !== undefined) {
      const fb = readFallback(key);
      let cur: DraftRecord | undefined;
      try { cur = await idb<DraftRecord>("readonly", (s) => s.get(key)); } catch { /* 看兜底 */ }
      const newest = Math.max(cur?.seq ?? -1, fb?.seq ?? -1);
      if (newest > maxSeq) return false;
    }
    let ok = true;
    try { await idb("readwrite", (s) => s.delete(key)); } catch { ok = false; }
    try { localStorage.removeItem(LS_PREFIX + key); } catch { /* 忽略 */ }
    return ok;
  });
}

/** 只清理被服务端确认的那一份（seq 不大于已确认 generation 且内容与确认稿一致）。 */
export async function clearConfirmedDrafts(
  accountId: string, workspaceId: string, confirmedSeq: number,
  confirmed: Map<string, string>,
): Promise<void> {
  const drafts = await listDrafts(accountId, workspaceId);
  for (const r of drafts) {
    if (r.seq > confirmedSeq) continue;
    const now = confirmed.get(r.docId);
    if (r.deleted ? now === undefined : now !== undefined && JSON.stringify(r.payload) === now)
      await deleteDraft(r.key, confirmedSeq);
  }
  if (!(await listDrafts(accountId, workspaceId)).length)
    draftState.value = { state: "idle", at: 0, docName: "", message: "", via: "", seq: draftState.value.seq };
}

/** 旧版脚本草稿（huijing-script-draft-{账号}-{文档}）兼容读取，不立即删除。 */
export function legacyScriptDrafts(accountId: string, workspaceId: string, baseRevision: number): DraftRecord[] {
  const out: DraftRecord[] = [];
  const prefix = "huijing-script-draft-" + accountId + "-";
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix)) continue;
      try {
        const v = JSON.parse(localStorage.getItem(k) || "null");
        if (!v || typeof v.body !== "string") continue;
        const docId = k.slice(prefix.length);
        out.push({
          key: "legacy:" + k, format: 1, accountId, workspaceId, docId,
          docName: "", tabId: tabId(), baseRevision, editedAt: v.at || Date.now(),
          seq: 0, legacy: true, basePayloadJson: undefined,
          payload: {
            id: docId, name: "", parent: "", type: "脚本", status: "",
            body: v.body, visual: v.visual || "", dual: !!v.dual, selected: "", shots: [],
          },
        });
      } catch { /* 损坏的旧草稿跳过 */ }
    }
  } catch { /* 存储被禁用 */ }
  return out;
}
export function deleteLegacyDraft(record: DraftRecord) {
  if (record.key.startsWith("legacy:"))
    try { localStorage.removeItem(record.key.slice(7)); } catch { /* 忽略 */ }
}

const FIELD_LABEL: Record<string, string> = {
  title: "标题", voice: "旁白", dialogue: "台词", desc: "动作", size: "景别",
  cast: "角色", sound: "音效", sub: "屏幕文字", sec: "时长", camera: "运镜",
};
/** 按文档与镜头稳定 ID 生成人话差异（本地稿 vs 服务器稿）。 */
export function diffPayload(server: DocPayload | undefined, local: DocPayload | null, deleted = false): string[] {
  const lines: string[] = [];
  if (deleted) { lines.push("本地已删除此文档，服务器上仍存在"); return lines; }
  if (!local) return lines;
  if (!server) { lines.push("本地新增文档「" + local.name + "」，服务器上不存在"); return lines; }
  if (server.name !== local.name) lines.push("文档名：服务器「" + server.name + "」→ 本地「" + local.name + "」");
  if (server.body !== local.body)
    lines.push("脚本正文不同（服务器 " + server.body.length + " 字，本地 " + local.body.length + " 字）");
  if (server.visual !== local.visual || server.dual !== local.dual) lines.push("双栏画面栏不同");
  const serverById = new Map(server.shots.map((s, i) => [s.id, { s, i }]));
  const localIds = new Set(local.shots.map((s) => s.id));
  local.shots.forEach((s, i) => {
    const hit = serverById.get(s.id);
    if (!hit) { lines.push("本地新增第 " + (i + 1) + " 镜「" + (s.title || "未命名") + "」"); return; }
    const changes = Object.keys(FIELD_LABEL)
      .filter((k) => (hit.s as unknown as Record<string, unknown>)[k] !== (s as unknown as Record<string, unknown>)[k])
      .map((k) => FIELD_LABEL[k] + "：服务器「" + String((hit.s as unknown as Record<string, unknown>)[k] ?? "") +
        "」→ 本地「" + String((s as unknown as Record<string, unknown>)[k] ?? "") + "」");
    if (hit.i !== i) changes.push("顺序：第 " + (hit.i + 1) + " 镜 → 第 " + (i + 1) + " 镜（重排）");
    if (changes.length) lines.push("镜头「" + (s.title || hit.s.title || "未命名") + "」" + changes.join("；"));
  });
  server.shots.forEach((s, i) => {
    if (!localIds.has(s.id)) lines.push("本地删除第 " + (i + 1) + " 镜「" + (s.title || "未命名") + "」（服务器仍保留）");
  });
  return lines;
}

/** 下载可读副本（JSON，含正文与镜头文字，可手工提取）。 */
export function downloadCopy(title: string, workspaceId: string, revision: number, docs: (DocPayload | null)[]) {
  const file = new Blob(
    [JSON.stringify({ title, exportedAt: new Date().toISOString(), workspaceId, baseRevision: revision,
      documents: docs.filter(Boolean) }, null, 2)],
    { type: "application/json" },
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "未保存副本-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
