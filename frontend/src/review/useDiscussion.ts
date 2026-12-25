import {
  ref,
  reactive,
  computed,
  onUnmounted,
  provide,
  inject,
  type InjectionKey,
} from "vue";
import { api, ApiError, demo } from "../api/client";
import { user } from "../api/auth";
import { workspaceId, pending, failed } from "../api/workspace";
import type { Doc, Feedback } from "../service";

export type Actor = {
  avatar?: string;
  name: string;
  job: string;
  createdAt: number;
  id: string;
  shotId: string;
};
export type Note = Actor & {
  text: string;
  done: boolean;
  authorId: string;
  parent?: string;
  attachment?: string;
  team: boolean;
  offset: number | null;
  /** 发表时的工作稿版本；历史评论缺失为 undefined，显示“版本未知”。 */
  version?: number;
};
type Feed = {
  job: string;
  comments: Note[];
  events: (Actor & { action: string; commentId?: string })[];
  internal: boolean;
  owner: boolean;
  members: { username: string; job: string }[];
  revision: number;
  documentId: string;
  /** 发表评论时对照的当前文档版本。 */
  version?: number;
};
export const totals = reactive<Record<string, number>>({});
const key: InjectionKey<ReturnType<typeof provideDiscussion>> = Symbol();
export const useDiscussion = () => inject(key)!;
export function provideDiscussion(
  id: string,
  sharedSpace?: string,
  local?: Doc,
) {
  const space = sharedSpace || (!demo ? workspaceId() : "");
  const path = "/frame/reviews/" + space + "/" + id;
  const link =
    location.origin +
    location.pathname +
    "#/review/" +
    id +
    "?space=" +
    encodeURIComponent(space);
  const feed = ref<Feed>(),
    shared = ref<Doc>(),
    error = ref(""),
    now = ref(Date.now());
  const notes = computed<Note[]>(() => {
    if (!demo || !local) return feed.value?.comments || [];
    return [{ id: "", comments: local.comments }, ...local.shots].flatMap((s) =>
      s.comments.map((item, i) => {
        const c: Feedback =
          typeof item === "string"
            ? { text: item, done: false, offset: null }
            : item;
        return {
          id: c.id || s.id + "-local-" + i,
          shotId: s.id,
          text: c.text,
          name: "示例评论",
          job: "本地预览",
          authorId: "",
          createdAt: c.createdAt || 0,
          offset: c.offset ?? null,
          version: c.version,
          team: false,
          done: !!c.done,
        };
      }),
    );
  });
  const counts = computed(() => {
    const map = new Map<string, number>();
    for (const n of notes.value)
      map.set(n.shotId, (map.get(n.shotId) || 0) + 1);
    return map;
  });
  const drafts = reactive<
    Record<
      string,
      {
        text: string;
        team: boolean;
        attachment?: string;
        reply?: Note;
        mentions?: string[];
        edit?: Note;
        editText?: string;
      }
    >
  >({});
  let request = 0,
    loading = false;
  let retry = 0;
  async function refresh() {
    clearTimeout(retry);
    if (demo) {
      error.value = local ? "" : "请登录正式工作空间使用审阅";
      return;
    }
    // 新建分镜尚未落库时先等保存完成，避免 feed 404 噪音与评论暂不可用。
    if (!sharedSpace && !feed.value && pending.value) {
      retry = setTimeout(resume, 600);
      return;
    }
    const turn = ++request;
    loading = true;
    try {
      const data = await api<Feed>(path);
      if (
        sharedSpace &&
        (!shared.value || feed.value?.revision !== data.revision)
      ) {
        const board = await api<Doc>(path + "/board");
        if (turn !== request) return;
        shared.value = board;
      }
      if (turn !== request) return;
      if (!sharedSpace) totals[id] = data.comments.length;
      if (feed.value?.internal && !data.internal)
        for (const k of Object.keys(drafts)) delete drafts[k];
      feed.value = data;
      error.value = "";
    } catch (e) {
      if (turn !== request) return;
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        feed.value = undefined;
        shared.value = undefined;
        for (const k of Object.keys(drafts)) delete drafts[k];
      }
      error.value = (e as Error).message;
    } finally {
      if (turn === request) loading = false;
    }
  }
  function resume() {
    if (!document.hidden && !loading) void refresh();
  }
  window.addEventListener("focus", resume);
  const timer = setInterval(() => {
    now.value = Date.now();
    if (!loading && !document.hidden) void refresh();
  }, 3000);
  onUnmounted(() => {
    window.removeEventListener("focus", resume);
    clearInterval(timer);
    clearTimeout(retry);
    request++;
  });
  void refresh();
  async function change(body: object) {
    if (demo) throw Error("请登录正式工作空间使用审阅");
    if (!sharedSpace && pending.value) {
      for (let i = 0; i < 100 && pending.value && !failed.value; i++)
        await new Promise((r) => setTimeout(r, 50));
      if (pending.value) throw Error("分镜尚未保存，请稍后重试");
    }
    const result = await api<{ id: string }>(path, "POST", body);
    await refresh();
    return result.id;
  }
  function mine(n: Note) {
    return !!n.authorId && n.authorId === user.value?.id;
  }
  const ctx = {
    feed,
    shared,
    notes,
    counts,
    error,
    now,
    drafts,
    change,
    refresh,
    mine,
    path,
    link,
  };
  provide(key, ctx);
  return ctx;
}
