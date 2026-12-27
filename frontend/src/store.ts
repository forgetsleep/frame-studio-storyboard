import { demo } from "./api/client";
import { workspace, bindWorkspace, schedule, pending, flush, consumeSuppressSave } from "./api/workspace";
import { metadata, put, notify } from "./storage/media";
import { defineStore } from "pinia";
import { reactive, ref, watch } from "vue";
import { initial, type Doc } from "./service";
export const useStudio = defineStore("studio", () => {
  const d: ReturnType<typeof initial> = reactive(
    demo
      ? JSON.parse(localStorage.getItem("huijing2") || "null") || initial()
      : workspace(),
  );
  if (!demo) bindWorkspace(d);
  d.catalog ??= {};
  d.scenes ??= {};
  d.sources ??= {};
  d.folders ??= [];
  d.assets.forEach((key, i) => register(key, "本地素材 " + (i + 1)));
  const error = ref("");
  // 老项目中的 Data URL 只在 Blob 写入成功后替换，历史快照仍能直接读取旧地址。
  async function migrateLegacy() {
    const legacy = new Set(
      [
        ...d.assets,
        ...d.docs.flatMap((a) =>
          a.shots.flatMap((s) => [...s.images, s.reference]),
        ),
      ].filter((k) => k?.startsWith("data:image/")),
    );
    for (const old of legacy) {
      try {
        const blob = await (await fetch(old)).blob();
        const key = await put(blob);
        if (d.catalog[old]) {
          d.catalog[key] = {
            ...d.catalog[old],
            bytes: blob.size,
            type: blob.type,
          };
          delete d.catalog[old];
        }
        const swap = (k: string) => (k === old ? key : k);
        d.assets = d.assets.map(swap);
        for (const doc of d.docs)
          for (const shot of doc.shots) {
            shot.images = shot.images.map(swap);
            shot.reference = swap(shot.reference);
          }
        for (const item of Object.values(d.catalog))
          item.refs = item.refs.map(swap);
      } catch {
        notify("旧素材保留原地址，暂未迁移到文件库");
      }
    }
  }
  if (demo) void migrateLegacy();
  else
    window.addEventListener("beforeunload", (event) => {
      if (pending.value) {
        event.preventDefault();
        event.returnValue = true;
      }
    });
  watch(
    d,
    () => {
      // 补空镜等仅本地占位变更不触发保存；已有未保存修改时仍正常保存。
      if (consumeSuppressSave() && !pending.value) return;
      if (!demo) return schedule(d);
      try {
        localStorage.setItem("huijing2", JSON.stringify(d));
        error.value = "";
      } catch {
        error.value = "本地空间不足，修改未保存";
      }
    },
    { deep: true, immediate: demo },
  );
  function persistRevision(next: Doc, added: Doc[] = []) {
    if (!demo) return schedule(d, true);
    const docs = d.docs.map((item) => (item.id === next.id ? next : item));
    localStorage.setItem(
      "huijing2",
      JSON.stringify({ ...d, docs: [...added, ...docs] }),
    );
  }
  // 立即保存并等待结果，供 ⌘S 与时间轴内重试使用；成功或失败都有明确反馈。
  async function saveNow() {
    if (demo) {
      try {
        localStorage.setItem("huijing2", JSON.stringify(d));
        error.value = "";
        notify("当前稿已保存");
      } catch {
        error.value = "本地空间不足，修改未保存";
        notify("本地空间不足，修改未保存");
        throw Error("本地空间不足，修改未保存");
      }
      return;
    }
    try {
      await flush(d);
      notify("当前稿已保存");
    } catch (e) {
      notify("保存失败：" + (e as Error).message);
      throw e;
    }
  }
  function log(title: string, path?: string) {
    d.logs.unshift(JSON.stringify({title, path, sent:Date.now()}));
  }
  function touch(doc: Doc, event = "") {
    doc.time = Date.now();
    const p = d.projects.find((p) => p.id === doc.parent);
    if (p) p.time = doc.time;
    // 同步标记未保存：深监听是异步的，编辑后同 tick 关页也应有离开警告。
    if (!demo) pending.value = true;
    if (event) log(event + " · " + doc.name, (doc.type==="脚本"?"/script/":"/board/")+doc.id);
  }
  function register(key: string, name: string, blob?: Blob) {
    d.catalog[key] ??= metadata(name, blob?.type, blob?.size);
    if (!d.assets.includes(key)) d.assets.unshift(key);
    return key;
  }
  async function upload(file: File) {
    try {
      if (demo && !/^(image|video|audio)\//.test(file.type)) throw Error();
      return register(await put(file), file.name, file);
    } catch (e) {
      notify((e as Error).message || "上传失败，请检查格式或存储空间");
      return "";
    }
  }
  return { d, error, log, touch, upload, register, persistRevision, saveNow };
});
