import { ref } from "vue";
import { api, demo } from "./client";
import type { project } from "../service";

type Project = ReturnType<typeof project>;

/** 个人星标：正式模式按账号存后端，切换不触发整空间保存；demo 沿用本地 favorite。 */
export const starred = ref<Set<string>>(new Set());

export async function loadStars() {
  if (demo) return;
  try {
    const data = await api<{ stars: string[] }>("/frame/stars");
    starred.value = new Set(data.stars);
  } catch {
    starred.value = new Set(); // 加载失败不阻断进入空间，切换时以服务端返回为准
  }
}

export function isStarred(p: Project) {
  return demo ? !!p.favorite : starred.value.has(p.id);
}

// 串行化切换：快速连点时请求按序执行，避免响应乱序覆盖最终状态。
let queue: Promise<void> = Promise.resolve();
export function toggleStar(p: Project) {
  queue = queue.then(() => toggleOnce(p));
  return queue;
}
async function toggleOnce(p: Project) {
  if (demo) {
    p.favorite = !p.favorite;
    return;
  }
  const next = !starred.value.has(p.id);
  const apply = (on: boolean) => {
    const copy = new Set(starred.value);
    if (on) copy.add(p.id);
    else copy.delete(p.id);
    starred.value = copy;
  };
  apply(next); // 即时更新，失败回滚
  try {
    const data = await api<{ stars: string[] }>(
      "/frame/stars/" + encodeURIComponent(p.id),
      "PUT",
      { starred: next },
    );
    starred.value = new Set(data.stars);
  } catch (e) {
    apply(!next);
    alert("星标保存失败：" + (e as Error).message);
  }
}
