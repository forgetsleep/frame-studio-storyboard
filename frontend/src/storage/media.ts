import { team } from "../api/spaces";
import { demo } from "../api/client";
import { content, uploadFile } from "../api/assets";
import { user } from "../api/auth";
import { reactive, ref } from "vue";
import { id } from "../service";
export interface Asset {
  origin?: { projectId:string; documentId:string; shotId:string; shotLabel:string };
  groupOverride?: string;
  name: string;
  kind: string;
  type: string;
  bytes: number;
  folder: string;
  tags: string;
  favorite: boolean;
  trash: boolean;
  used: number;
  created: number;
  details: Record<string, string>;
  refs: string[];
}
export function metadata(name: string, type = "image/*", bytes = 0): Asset {
  return {
    name,
    type,
    bytes,
    kind: type.startsWith("audio")
      ? "音频"
      : type.startsWith("video")
        ? "视频"
        : type.startsWith("image")
          ? "图片"
          : "附件",
    folder: "",
    tags: "",
    favorite: false,
    trash: false,
    used: 0,
    created: Date.now(),
    details: {},
    refs: [],
  };
}
const urls = reactive<Record<string, string>>({});
const loading = new Set<string>();
let db: Promise<IDBDatabase> | undefined;
function openFiles() {
  if (team.value) return Promise.reject(Error("团队空间不能访问个人本机素材"));
  return (db ??= new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(
      "frame-media" + (user.value ? "-" + user.value.id : ""),
      1,
    );
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => {
      db = undefined;
      fail(r.error);
    };
  }));
}
export async function put(blob: Blob) {
  if (!demo) return (await uploadFile(blob)).key;
  const key = "media:" + id(),
    database = await openFiles();
  await new Promise<void>((ok, fail) => {
    const tx = database.transaction("files", "readwrite");
    tx.objectStore("files").put(blob, key);
    tx.oncomplete = () => ok();
    tx.onabort = () => fail(tx.error);
  });
  urls[key] = URL.createObjectURL(blob);
  return key;
}
export async function read(key: string): Promise<Blob> {
  if (key.startsWith("asset:")) key = content(key);
  if (!key.startsWith("media:")) {
    const r = await fetch(key);
    if (!r.ok) throw Error("素材不可用");
    return r.blob();
  }
  const database = await openFiles();
  return new Promise((ok, fail) => {
    const r = database.transaction("files").objectStore("files").get(key);
    r.onsuccess = () => (r.result ? ok(r.result) : fail(Error("缺少素材")));
    r.onerror = () => fail(r.error);
  });
}
export function src(key?: string) {
  if (key?.startsWith("asset:")) return content(key);
  if (!key?.startsWith("media:")) return key;
  if (!urls[key] && !loading.has(key)) {
    loading.add(key);
    read(key)
      .then((b) => (urls[key] = URL.createObjectURL(b)))
      .catch(() => notify("无法读取本机素材，请恢复备份"))
      .finally(() => loading.delete(key));
  }
  return urls[key];
}
export const message = ref("");
let timer = 0;
export function notify(s: string) {
  message.value = s;
  clearTimeout(timer);
  timer = window.setTimeout(() => (message.value = ""), 3200);
}
export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
