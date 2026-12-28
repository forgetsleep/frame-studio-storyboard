import { api, demo } from "./api/client";
import { versionCommand } from "./api/workspace";
import { user } from "./api/auth";
import type { Doc } from "./service";

export type Snapshot = {
  data: Doc;
  at: number;
  note: string;
  name?: string;
  authorId?: string;
  authorName?: string;
  imported?: boolean;
  restoredFrom?: number;
  approvedByName?: string;
  approvedAt?: number;
  returnedByName?: string;
  returnedAt?: number;
  returnOpinion?: string;
  backupVersion?: number;
};
function openHistory(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(
      "huijing-history" + (user.value ? "-" + user.value.id : ""),
      1,
    );
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore("versions", {
        keyPath: ["data.id", "data.version"],
      });
      s.createIndex("document", "data.id");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function versions(id: string): Promise<Snapshot[]> {
  if (!demo) return api<Snapshot[]>("/frame/documents/" + id + "/versions");
  const db = await openHistory();
  try {
    return await new Promise<Snapshot[]>((resolve, reject) => {
      const tx = db.transaction("versions");
      const r = tx.objectStore("versions").index("document").getAll(id);
      tx.oncomplete = () => resolve(r.result.reverse());
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function archive(
  doc: Doc,
  note: string,
  persist: () => void,
  at = Date.now(),
  name = "",
) {
  if (!demo) {
    await versionCommand(doc.id, note, undefined, name);
    persist();
    return;
  }
  const data: Doc = JSON.parse(JSON.stringify(doc));
  const db = await openHistory();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("versions", "readwrite");
      const add = tx.objectStore("versions").add({
        data,
        at,
        note,
        name,
        authorName: user.value?.displayName || "本机用户",
      });
      add.onsuccess = () => {
        try {
          persist();
        } catch (e) {
          tx.abort();
          reject(e);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
