import { computed } from "vue";
import { roster } from "../../api/spaces";
import type { Project } from "../../api/projectRoles";
import { src } from "../../storage/media";
import { useStudio } from "../../store";
import type { Doc } from "../../service";

export function useProjectCards(projects: () => Project[]) {
  const store = useStudio();
  return computed(() => {
    const all = new Map(store.d.projects.map((p) => [p.id, p]));
    const groups = new Map<string, Doc[]>();
    for (const doc of store.d.docs) {
      const path = new Set<string>();
      let parent = all.get(doc.parent);
      while (parent && !path.has(parent.id) && !parent.archived) {
        path.add(parent.id);
        const group = groups.get(parent.id) || [];
        group.push(doc);
        groups.set(parent.id, group);
        parent = all.get(parent.parent);
      }
    }
    return projects()
      .map((p) => {
        const docs = (groups.get(p.id) || []).sort((a, b) => b.time - a.time);
        const shots = docs.flatMap((d) => d.shots || []);
        const cover = shots.find((s) => s.images?.[s.rev]);
        const coverKey =
          p.coverAssetId && !store.d.catalog[p.coverAssetId]?.trash
            ? p.coverAssetId
            : "";
        const image = coverKey || cover?.images[cover.rev];
        const status =
          ["要求修改", "审阅中", "制作中", "草稿", "已完成"].find((s) =>
            docs.some((d) => d.status === s),
          ) || "草稿";
        const owner = roster.value.find(
          (m) => m.id === p.leaderId,
        )?.displayName;
        // 10.1：最近项目露出上次编辑位置，便于断点续作。
        const latest = docs[0];
        let resume = "";
        if (latest) {
          if (latest.type === "脚本") {
            const lines = (latest.body || "")
              .split("\n")
              .filter((x) => x.trim()).length;
            resume = "脚本 · " + lines + " 行";
          } else if (latest.type === "分镜") {
            const n = (latest.shots || []).length;
            const sel = Math.max(
              0,
              (latest.shots || []).findIndex((s) => s.id === latest.selected),
            );
            resume = "分镜 · 第 " + (sel + 1) + " / " + n + " 镜";
          } else resume = latest.type + " · " + latest.name;
        }
        return {
          p,
          docs,
          shots: shots.length,
          status,
          owner,
          time: Math.max(p.time || 0, docs[0]?.time || 0),
          image: image ? src(image) : preset(p),
          resume,
          resumeDoc: latest,
        };
      })
      .sort((a, b) => b.time - a.time);
  });
}
export function preset(p: Project) {
  return p.coverPreset != null && [0, 6, 13, 5, 11, 17].includes(p.coverPreset)
    ? "/" + p.coverPreset + ".jpg"
    : "";
}
export function coverFallback(e: Event, p: Project) {
  const img = e.target as HTMLImageElement,
    fallback = preset(p);
  if (fallback && !img.src.endsWith(fallback)) img.src = fallback;
  else img.style.display = "none";
}
