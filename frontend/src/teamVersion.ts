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
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: number;
  returnedBy?: string;
  returnedByName?: string;
  returnedAt?: number;
  returnOpinion?: string;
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

export type DiffType =
  | "add" | "del" | "narration" | "duration" | "picture" | "move" | "other";
export type Chip = { text: string; cls: string; type: DiffType | "none" };
export type DiffDetail = {
  key: string; type: DiffType; tag: string; cls: string;
  label: string; left: string; right: string;
};
export type DiffGroup = {
  key: string; title: string; shotId?: string; shotNo?: number;
  details: DiffDetail[];
};
export type DiffRow = {
  key: string; tag: string; cls: string; title: string; shotId?: string;
  values: { label: string; left: string; right: string }[];
};

// 状态流转不是内容差异；自动重算时长也不是人主动修改：
// 脚本拆镜/节奏分配按旁白朗读量估时（scriptSplit/Pace 的 distribute），
// 产生 6.41/4.14 这类百分秒小数。时长变化 <1 秒视为自动重算不计；
// 旁白已改时时长是派生结果，不再重复计一条。手动改时长 ≥1 秒仍计。
const isAutoDuration = (r: Difference, v: { label: string; left: string; right: string }) =>
  v.label === "时长" &&
  (Math.abs(Number(v.right) - Number(v.left)) < 1 ||
    r.values.some((x) => x.label === "旁白"));
const changed = (rows: Difference[]) =>
  rows
    .map((r) => ({
      ...r,
      values: r.values.filter((v) => v.label !== "状态" && !isAutoDuration(r, v)),
    }))
    .filter(
      (r) =>
        r.kind !== "未变" &&
        (r.values.length > 0 || r.kind === "新增" || r.kind === "删除" || r.kind === "移动"),
    );

const typeOfLabel = (label: string): DiffType =>
  label === "旁白" ? "narration"
  : label === "时长" ? "duration"
  : label === "画面" ? "picture" : "other";
const tagOfType: Record<DiffType, { tag: string; cls: string }> = {
  add: { tag: "新增", cls: "add" },
  del: { tag: "删除", cls: "del" },
  narration: { tag: "改旁白", cls: "mod" },
  duration: { tag: "时长", cls: "dur" },
  picture: { tag: "换画面", cls: "pic" },
  move: { tag: "调序", cls: "move" },
  other: { tag: "修改", cls: "mod" },
};

/**
 * 差异按镜头分组，每处修改一条明细。胶囊计数与清单同口径：
 * 新增/删除/改旁白/时长/换画面/调序按「涉及镜头数」计（与清单分组数一致），
 * 其他修改按明细条数计。清单筛选某类型时，显示的分组数即胶囊数字。
 */
export function diffGroups(older: Doc, newer: Doc): DiffGroup[] {
  return changed(compare(older, newer)).map((row, i) => {
    const m = row.title.match(/^镜头 (\d+)(?: → (\d+))? · (.*)$/);
    let shotId: string | undefined;
    let shotNo: number | undefined;
    if (m) {
      const newerIdx = Number(m[2] || m[1]) - 1;
      const olderIdx = Number(m[1]) - 1;
      shotNo = Number(m[2] || m[1]);
      shotId =
        newer.shots[newerIdx]?.title === m[3]
          ? newer.shots[newerIdx].id
          : (newer.shots.find((s) => s.title === m[3])?.id ??
            older.shots[olderIdx]?.id ??
            newer.shots[newerIdx]?.id);
    }
    const details: DiffDetail[] = [];
    const push = (type: DiffType, label: string, left: string, right: string) =>
      details.push({
        key: row.title + "#" + i + ":" + details.length,
        type, ...tagOfType[type], label, left, right,
      });
    if (row.kind === "新增") push("add", "新增镜头", "", row.title.replace(/^镜头 \d+ · /, ""));
    else if (row.kind === "删除") push("del", "删除镜头", row.title.replace(/^镜头 \d+ · /, ""), "");
    else {
      if (row.kind.startsWith("移动") && m)
        push("move", "调序", "镜头 " + m[1], "镜头 " + (m[2] || m[1]));
      for (const v of row.values)
        push(
          typeOfLabel(v.label), v.label,
          v.label === "时长" && v.left ? v.left + "s" : v.left,
          v.label === "时长" && v.right ? v.right + "s" : v.right,
        );
    }
    return { key: row.title + "#" + i, title: row.title, shotId, shotNo, details };
  });
}

/** 差异摘要胶囊：由 diffGroups 真实计算，与清单同口径，不编造。 */
export function diffChips(older: Doc, newer: Doc): Chip[] {
  const groups = diffGroups(older, newer);
  if (!groups.length) return [{ text: "与上一版无差异", cls: "", type: "none" }];
  const shotsWith = (t: DiffType) =>
    groups.filter((g) => g.details.some((d) => d.type === t)).length;
  const chips: Chip[] = [];
  const add = (type: DiffType, text: string) =>
    chips.push({ text, cls: tagOfType[type].cls === "mod" ? "" : tagOfType[type].cls, type });
  if (shotsWith("add")) add("add", "新增 " + shotsWith("add") + " 镜");
  if (shotsWith("del")) add("del", "删除 " + shotsWith("del") + " 镜");
  if (shotsWith("narration")) add("narration", shotsWith("narration") + " 镜改旁白");
  if (shotsWith("duration")) add("duration", shotsWith("duration") + " 处时长");
  if (shotsWith("picture")) add("picture", shotsWith("picture") + " 镜换画面");
  if (shotsWith("move")) add("move", shotsWith("move") + " 处调序");
  const other = groups.reduce(
    (n, g) => n + g.details.filter((d) => d.type === "other").length, 0);
  if (other) add("other", other + " 处其他修改");
  return chips;
}

/** 一句话摘要（自动检查点 summary 用）。 */
export function diffSentence(older: Doc, newer: Doc): string {
  const chips = diffChips(older, newer).filter((c) => c.type !== "none");
  return chips.length ? chips.map((c) => c.text).join("，") : "内容有更新";
}

/** 兼容旧调用：一组一行，values 为该镜头全部明细。 */
export function diffRows(older: Doc, newer: Doc): DiffRow[] {
  return diffGroups(older, newer).map((g) => ({
    key: g.key,
    tag: g.details[0]?.tag || "修改",
    cls: g.details[0]?.cls || "mod",
    title: g.title,
    shotId: g.shotId,
    values: g.details.map((d) => ({ label: d.label, left: d.left, right: d.right })),
  }));
}

export function nodeLabel(n: VersionNode): string {
  if (n.kind === "milestone")
    return "v" + (n.versionNo ?? n.ref) + " " + (n.title || "未命名版本");
  return "检查点 " + new Date(nodeTime(n)).toLocaleString("zh-CN");
}
