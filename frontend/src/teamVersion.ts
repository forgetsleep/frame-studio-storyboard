import { compare, type Difference } from "./comparison";
import type { Doc } from "./service";
import type { Role } from "./api/spaces";

/** 团队版 Figma 式版本历史：后端 timeline 节点契约（字段已定）。 */
export type VersionNode = {
  kind: "milestone" | "checkpoint";
  ref: string | number;
  versionNo?: number | null;
  title?: string;
  description?: string;
  status?: string;
  at: number | string;
  authorId?: string;
  authorName?: string;
  summary?: string;
  locked?: boolean;
  data?: Doc;
};
export type Timeline = { role?: Role; nodes: VersionNode[] };

export const nodeKey = (n: VersionNode) => n.kind + ":" + n.ref;
export const nodeTime = (n: VersionNode) =>
  typeof n.at === "number" ? n.at : Date.parse(n.at) || 0;

/** 后端状态可能是中文或英文枚举，统一成展示文案。 */
export function statusLabel(status?: string): string {
  const s = (status || "").trim();
  if (/^(已批准|approved|approve|通过)$/i.test(s)) return "已批准";
  if (/^(已退回|returned|return|要求修改|changes)$/i.test(s)) return "已退回";
  if (/^(待审阅|审阅中|review|in_review|pending)$/i.test(s)) return "待审阅";
  if (/^(已完成|done|completed)$/i.test(s)) return "已完成";
  return s || "制作中";
}
export const isApproved = (n: VersionNode) =>
  statusLabel(n.status) === "已批准";
export const inReview = (n: VersionNode) =>
  statusLabel(n.status) === "待审阅";

/** 权限：批准仅 OWNER；恢复/删除版本信息/改名 OWNER+ADMIN。 */
export const canApprove = (role?: Role) => role === "OWNER";
export const canManage = (role?: Role) =>
  role === "OWNER" || role === "ADMIN";
export const approveReason = "批准仅所有者（OWNER）可操作";
export const manageReason = "恢复、删除与改名仅所有者/管理员可操作";

export type Chip = { text: string; cls: string };
export type DiffRow = {
  key: string;
  tag: string;
  cls: string;
  title: string;
  shotId?: string;
  values: { label: string; left: string; right: string }[];
};

// 状态流转（审阅中/已批准）不是内容差异，不进摘要与清单；名称等设置变更保留。
const changed = (rows: Difference[]) =>
  rows
    .map((r) => ({ ...r, values: r.values.filter((v) => v.label !== "状态") }))
    .filter(
      (r) =>
        r.kind !== "未变" &&
        (r.values.length > 0 || r.kind === "新增" || r.kind === "删除" || r.kind === "移动"),
    );

/** 差异摘要胶囊：由 comparison.compare 真实计算，不编造。 */
export function diffChips(older: Doc, newer: Doc): Chip[] {
  const rows = changed(compare(older, newer));
  if (!rows.length) return [{ text: "与上一版无差异", cls: "" }];
  const count = (kind: string) => rows.filter((r) => r.kind === kind).length;
  const withLabel = (label: string) =>
    rows.filter((r) => r.values.some((v) => v.label === label)).length;
  const chips: Chip[] = [];
  if (count("新增")) chips.push({ text: "新增 " + count("新增") + " 镜", cls: "add" });
  if (count("删除")) chips.push({ text: "删除 " + count("删除") + " 镜", cls: "del" });
  if (withLabel("旁白"))
    chips.push({ text: withLabel("旁白") + " 镜改旁白", cls: "" });
  if (withLabel("时长"))
    chips.push({ text: withLabel("时长") + " 处时长", cls: "dur" });
  if (withLabel("画面"))
    chips.push({ text: withLabel("画面") + " 镜换画面", cls: "pic" });
  const moved = count("移动") + count("移动并修改");
  if (moved) chips.push({ text: moved + " 处调序", cls: "" });
  const rest =
    rows.length -
    count("新增") -
    count("删除") -
    rows.filter(
      (r) =>
        r.kind !== "新增" &&
        r.kind !== "删除" &&
        r.values.some((v) => ["旁白", "时长", "画面"].includes(v.label)),
    ).length;
  if (rest > 0) chips.push({ text: rest + " 处修改", cls: "" });
  return chips;
}

/** 一句话摘要（自动检查点 summary 用）。 */
export function diffSentence(older: Doc, newer: Doc): string {
  const chips = diffChips(older, newer).filter(
    (c) => c.text !== "与上一版无差异",
  );
  return chips.length ? chips.map((c) => c.text).join("，") : "内容有更新";
}

function tagOf(row: Difference): { tag: string; cls: string } {
  if (row.kind === "新增") return { tag: "新增", cls: "add" };
  if (row.kind === "删除") return { tag: "删除", cls: "del" };
  if (row.kind.startsWith("移动")) return { tag: "调序", cls: "move" };
  if (row.values.some((v) => v.label === "画面"))
    return { tag: "换画面", cls: "pic" };
  if (row.values.some((v) => v.label === "时长"))
    return { tag: "时长", cls: "dur" };
  if (row.values.some((v) => v.label === "旁白"))
    return { tag: "改旁白", cls: "mod" };
  return { tag: "修改", cls: "mod" };
}

/** 差异清单行：带 shotId 供点击定位（删除的镜头定位到旧版 id，当前网格找不到时由 Board 忽略滚动）。 */
export function diffRows(older: Doc, newer: Doc): DiffRow[] {
  return changed(compare(older, newer)).map((row, i) => {
    const m = row.title.match(/^镜头 (\d+)(?: → (\d+))? · (.*)$/);
    let shotId: string | undefined;
    if (m) {
      const newerIdx = Number(m[2] || m[1]) - 1;
      const olderIdx = Number(m[1]) - 1;
      shotId =
        newer.shots[newerIdx]?.title === m[3]
          ? newer.shots[newerIdx].id
          : (newer.shots.find((s) => s.title === m[3])?.id ??
            older.shots[olderIdx]?.id ??
            newer.shots[newerIdx]?.id);
    }
    const { tag, cls } = tagOf(row);
    return {
      key: row.title + "#" + i,
      tag,
      cls,
      title: row.title,
      shotId,
      values: row.values.map((v) => ({
        label: v.label,
        left: v.label === "时长" && v.left ? v.left + "s" : v.left,
        right: v.label === "时长" && v.right ? v.right + "s" : v.right,
      })),
    };
  });
}

export function nodeLabel(n: VersionNode): string {
  if (n.kind === "milestone")
    return "v" + (n.versionNo ?? n.ref) + " " + (n.title || "未命名版本");
  return "检查点 " + new Date(nodeTime(n)).toLocaleString("zh-CN");
}
