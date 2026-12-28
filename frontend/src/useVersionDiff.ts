import { computed, reactive } from "vue";
import { api, demo } from "./api/client";
import { versions } from "./history";
import type { Doc } from "./service";
import { diffGroups, nodeTime, type DiffGroup, type Timeline, type VersionNode } from "./teamVersion";
import type { Role } from "./api/spaces";

/**
 * 团队极简轮次版共享状态（2026-12-27 Julian 修正版）：
 * 编辑与审阅两处共用同一份 timeline，避免重复请求、口径一致。
 * 差异标记口径：工作稿与最新里程碑有差异时比最新里程碑；
 * 无差异（刚定格）时比上一里程碑，即「这一版改了什么」。
 */
type State = {
  nodes: VersionNode[];
  role?: Role;
  loading: boolean;
  error: string;
  loaded: boolean;
};
const cache = new Map<string, State>();
const inflight = new Map<string, Promise<void>>();

function stateOf(doc: Doc): State {
  let s = cache.get(doc.id);
  if (!s) {
    s = reactive({ nodes: [], loading: false, error: "", loaded: false });
    cache.set(doc.id, s);
  }
  return s;
}

export function useVersionDiff(doc: Doc) {
  const state = stateOf(doc);
  const nodes = computed(() => state.nodes);
  const role = computed(() => state.role);
  const milestones = computed(() =>
    [...state.nodes]
      .filter((n) => n.kind === "milestone")
      .sort((a, b) => nodeTime(b) - nodeTime(a)),
  );
  const checkpoints = computed(() =>
    [...state.nodes]
      .filter((n) => n.kind === "checkpoint")
      .sort((a, b) => nodeTime(b) - nodeTime(a)),
  );
  const latest = computed(() => milestones.value[0]);

  const diffPair = computed<{ older: Doc; newer: Doc; label: string } | undefined>(() => {
    const top = latest.value;
    if (!top?.data) return undefined;
    const current = diffGroups(top.data, doc);
    if (current.length)
      return { older: top.data, newer: doc, label: "与 v" + (top.versionNo ?? top.ref) + " 比" };
    const prev = milestones.value[1];
    if (prev?.data)
      return {
        older: prev.data,
        newer: top.data,
        label: "v" + (top.versionNo ?? top.ref) + " 与上一版比",
      };
    return undefined;
  });
  const groups = computed<DiffGroup[]>(() =>
    diffPair.value ? diffGroups(diffPair.value.older, diffPair.value.newer) : [],
  );
  const changedIds = computed(
    () => new Set(groups.value.map((g) => g.shotId).filter(Boolean) as string[]),
  );
  const groupOf = (shotId: string) => groups.value.find((g) => g.shotId === shotId);
  // 橙点 hover 摘要：「改了旁白 · 换画面」，不展开清单也能知道改了什么。
  const diffSummary = computed(
    () =>
      new Map(
        groups.value
          .filter((g) => g.shotId)
          .map((g) => [
            g.shotId as string,
            [...new Set(g.details.map((d) => d.tag))].join(" · "),
          ]),
      ),
  );
  const changedCount = computed(() => changedIds.value.size);

  async function load(force = false) {
    if (state.loaded && !force) return;
    const running = inflight.get(doc.id);
    if (running && !force) return running;
    const job = (async () => {
      state.loading = true;
      try {
        if (demo) {
          state.role = "OWNER";
          const snaps = await versions(doc.id);
          state.nodes = snaps.map((s) => ({
            kind: "milestone" as const,
            ref: s.data.version,
            versionNo: s.data.version,
            title: s.name || s.note || "版本 " + s.data.version,
            description: s.note && s.note !== s.name ? s.note : "",
            status: s.data.status,
            at: s.at,
            authorId: s.authorId,
            authorName: s.authorName || "本机用户",
            approvedByName: s.approvedByName,
            approvedAt: s.approvedAt,
            returnedByName: s.returnedByName,
            returnedAt: s.returnedAt,
            returnOpinion: s.returnOpinion,
            locked: false,
            data: s.data,
          }));
        } else {
          const timeline = await api<Timeline>(
            "/frame/documents/" + encodeURIComponent(doc.id) + "/timeline",
          );
          state.nodes = timeline.nodes || [];
          state.role = timeline.role;
        }
        state.error = "";
        state.loaded = true;
      } catch (e) {
        state.error = (e as Error)?.message || "读取版本失败";
      } finally {
        state.loading = false;
        inflight.delete(doc.id);
      }
    })();
    inflight.set(doc.id, job);
    return job;
  }

  function replaceNode(returned: VersionNode, fallback?: VersionNode) {
    const i = state.nodes.findIndex(
      (n) =>
        (n.kind === returned.kind && String(n.ref) === String(returned.ref)) ||
        (fallback && n.kind === fallback.kind && String(n.ref) === String(fallback.ref)) ||
        (returned.kind === "milestone" &&
          n.kind === "milestone" &&
          returned.versionNo != null &&
          n.versionNo === returned.versionNo),
    );
    const merged = { ...(i >= 0 ? state.nodes[i] : fallback), ...returned };
    if (!merged.data && i >= 0) merged.data = state.nodes[i].data;
    if (i >= 0) state.nodes.splice(i, 1, merged);
    else state.nodes.unshift(merged);
  }

  return {
    state, nodes, role, milestones, checkpoints, latest,
    diffPair, groups, changedIds, changedCount, diffSummary, groupOf, load, replaceNode,
    loading: computed(() => state.loading),
    error: computed(() => state.error),
  };
}
