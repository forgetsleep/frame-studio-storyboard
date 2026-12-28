import {
  blank,
  type Doc,
  type ScriptLink,
  type Shot,
  type SyncState,
} from "../service";
import { cell, createColumn, putCell } from "./columns";
import { effectiveDirections } from "./directions";
import {referencesFor,type Project} from "./entities";

export const channels = ["voice", "desc"] as const;
type Channel = (typeof channels)[number];
export type Line = { voice: string; desc: string; index: number };
export function scriptLines(s: Doc): Line[] {
  const a = s.body.split("\n"),
    b = s.dual ? s.visual.split("\n") : [];
  return Array.from({ length: Math.max(a.length, b.length) }, (_, index) => ({
    index,
    voice: a[index] ?? "",
    desc: b[index] ?? "",
  })).filter((l) => l.voice.trim() || l.desc.trim());
}
function link(s: Shot, l: Line): ScriptLink {
  return {
    shotId: s.id,
    voice: l.voice,
    desc: l.desc,
    written: { voice: s.voice, desc: s.desc },
  };
}
const copySettings = (s: Doc) => (s.directions ?? []).map((f) => ({ ...f }));
export function baseline(s: Doc, b: Doc): SyncState {
  const lines = scriptLines(s);
  return {
    links: lines.flatMap((l, i) => (b.shots[i] ? [link(b.shots[i], l)] : [])),
    settings: copySettings(s),
    dual: s.dual,
  };
}
export function guessLinks(s: Doc, b: Doc) {
  const lines = scriptLines(s);
  return lines.map((l, i) => {
    const matches = b.shots.filter(
      (t) => (l.voice && t.voice === l.voice) || (l.desc && t.desc === l.desc),
    );
    return matches.length === 1 ? matches[0].id : (b.shots[i]?.id ?? "");
  });
}
export function establish(s: Doc, b: Doc, ids: string[]) {
  const seen = new Set<string>();
  const state = baseline(s, b);
  state.links = scriptLines(s).flatMap((l, i) => {
    const shot = b.shots.find((t) => t.id === ids[i]);
    if (!shot) return [];
    if (seen.has(shot.id))
      throw Error("同一镜头只能绑定一个段落，请检查重复选择");
    seen.add(shot.id);
    const row = link(shot, l);
    row.protected = channels.filter((k) => !!shot[k] && shot[k] !== l[k]);
    return [row];
  });
  if (!state.links.length && ids.length) throw Error("至少选择一组段落与镜头");
  b.syncState = state;
}
// Match unique text before resolving edited runs. Never align unequal gaps by index.
export function align(old: ScriptLink[], lines: Line[]) {
  const matched = new Map<number, number>(),
    used = new Set<number>(),
    uncertain = new Set<number>();
  const pair = (i: number, j: number) => {
    matched.set(i, j);
    used.add(j);
  };
  const key = (l: Pick<Line, "voice" | "desc">) =>
    JSON.stringify([l.voice, l.desc]);
  const by = (fn: (l: Pick<Line, "voice" | "desc">) => string) => {
    const prev = new Map<string, number>(),
      next = new Map<string, number>();
    old.forEach((l, i) => {
      const t = fn(l);
      if (t && !matched.has(i)) prev.set(t, prev.has(t) ? -1 : i);
    });
    lines.forEach((l, j) => {
      const t = fn(l);
      if (t && !used.has(j)) next.set(t, next.has(t) ? -1 : j);
    });
    for (const [t, i] of prev) {
      const j = next.get(t);
      if (i >= 0 && j !== undefined && j >= 0) pair(i, j);
    }
  };
  by(key);
  by((l) => l.voice);
  by((l) => l.desc);
  const anchors = [
    [-1, -1],
    ...Array.from(matched.entries()).sort((a, b) => a[0] - b[0]),
    [old.length, lines.length],
  ];
  for (let x = 1; x < anchors.length; x++) {
    const [a, b] = anchors[x - 1],
      [c, d] = anchors[x];
    if (c - a !== d - b || c - a <= 1) continue;
    for (let i = a + 1; i < c; i++) {
      const j = b + i - a;
      if (used.has(j)) continue;
      pair(i, j);
      if (c - a > 2 && key(old[i]) !== key(lines[j])) uncertain.add(i);
    }
  }
  return { matched, used, uncertain };
}
export type Change = {
  id: string;
  shot: Shot;
  line?: Line;
  old?: ScriptLink;
  scriptChanges: Channel[];
  manual: Channel[];
  settings: string[];
  moved: boolean;
  uncertain: boolean;
  roles: string;
  scene: string;
  plan: string;
  related: string[];
  props:string;
  assetChanges:string[];
  no: number;
};
export function analyse(script: Doc, board: Doc,project?:Project) {
  const state = board.syncState,
    lines = scriptLines(script),
    old = state?.links ?? [];
  const { matched, used, uncertain } = align(old, lines);
  const settings = state
    ? [
        ...new Set(
          [...state.settings, ...(script.directions ?? [])].map((f) => f.id),
        ),
      ].flatMap((id) => {
        const before = state.settings.find((f) => f.id === id),
          after = script.directions?.find((f) => f.id === id);
        return before?.value === after?.value && before?.name === after?.name
          ? []
          : [
              {
                id,
                name: (after ?? before)!.name,
                before: before?.value ?? "",
                after: after?.value ?? "",
              },
            ];
      })
    : [];
  const byId = new Map(old.map((l, i) => [l.shotId, i]));
  const order = old.flatMap((l, i) => (matched.has(i) ? [l.shotId] : []));
  const reordered = [...matched]
    .sort((a, b) => a[1] - b[1])
    .map(([i]) => old[i].shotId);
  const changeIds = new Set(order.filter((v, i) => reordered[i] !== v));
  const rows: Change[] = board.shots.map((shot, n) => {
    const i = byId.get(shot.id) ?? -1;
    const j = matched.get(i),
      line = j === undefined ? undefined : lines[j],
      base = old[i];
    const scriptChanges = channels.filter(
      (k) =>
        base && line && (k === "voice" || script.dual) && line[k] !== base[k],
    );
    const manual = channels.filter(
      (k) =>
        base &&
        (shot[k] !== base.written[k] ||
          (scriptChanges.includes(k) && base.protected?.includes(k))),
    );
    const values = [
      ...effectiveDirections(script, shot),
      ...(board.columns ?? [])
        .filter((c) => !c.hidden && !c.directionId && !c.purpose)
        .map((c) => ({ name: c.name, value: cell(shot, c, script) })),
    ];
    const find = (re: RegExp) =>
      values
        .filter((v) => re.test(v.name))
        .map((v) => v.value)
        .filter(Boolean)
        .join("、");
    const plan = board.columns?.find((c) => c.purpose === "shootingPlan");
    const assets=referencesFor(project,shot);
    const assetNames=(kind:string)=>assets.filter(x=>x.card.kind===kind).map(x=>x.card.name);
    return {
      shot,
      id: shot.id,
      no: n + 1,
      line,
      old: base,
      scriptChanges,
      manual,
      moved: changeIds.has(shot.id),
      uncertain: uncertain.has(i),
      settings: settings
        .filter((f) => shot.directions?.[f.id] === undefined)
        .map((f) => f.name),
      roles: [shot.cast, find(/角色|演员|人物/),...assetNames("角色")].filter(Boolean).join("、"),
      scene: [find(/地点|环境|场景|天气|时间/),...assetNames("场景")].filter(Boolean).join("、"),
      props:[find(/道具/),...assetNames("道具")].filter(Boolean).join("、"),
      assetChanges:assets.filter(x=>x.card.revision!==x.link.revision).map(x=>x.card.name+" v"+x.link.revision+" → v"+x.card.revision),
      plan: plan ? cell(shot, plan) : "",
      related: [],
    };
  });
  const missing = old.filter(
    (l) => !board.shots.some((s) => s.id === l.shotId),
  );
  const added = lines.filter((_, j) => !used.has(j));
  const impacted = rows.filter(
    (r) =>
      r.scriptChanges.length ||
      r.manual.length ||
      r.assetChanges.length ||
      r.settings.length ||
      !r.line ||
      r.moved,
  );
  // References are review hints only. Never promote an indirect hit to a write.
  const tokens = (r: Change) => [
    ...new Set(
      [r.roles, r.scene,r.props].flatMap((v, i) =>
        v
          .split(/[、,，;；/\n]/)
          .map((t) => t.trim())
          .filter((t) => t && t.length <= 48)
          .map((t) => (["角色 · ","场景 · ","道具 · "][i]) + t),
      ),
    ),
  ];
  const direct = new Set(impacted.map((r) => r.id));
  const shared = new Map<string, number>();
  for (const r of impacted)
    for (const key of tokens(r)) if (!shared.has(key)) shared.set(key, r.no);
  const related = rows.filter((r) => {
    if (direct.has(r.id)) return false;
    r.related = tokens(r)
      .filter((k) => shared.has(k))
      .map((k) => "与镜 " + shared.get(k) + " 共用" + k);
    return r.related.length > 0;
  });
  return {
    rows,
    impacted,
    related,
    added,
    missing,
    settings,
    lines,
    reordered,
    count: impacted.length + added.length + missing.length,
  };
}
export type Choice = "pull" | "push" | "keep";
export type Edit = { id: string; key: Channel; choice: Choice };
export type Suggestion = {
  id: string;
  reason: string;
  roles: string;
  scene: string;
  changes: Partial<
    Record<"desc" | "camera" | "size" | "cast" | "prompt" | "plan", string>
  >;
};
export const labels = {
  voice: "旁白",
  desc: "画面动作",
  camera: "运镜",
  size: "景别",
  cast: "角色",
  prompt: "绘图提示词",
  plan: "拍摄方案",
};
export function parseImpact(raw: unknown, ids: string[]): Suggestion[] {
  const rows = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(rows) || rows.length !== ids.length)
    throw Error("模型返回的镜头数量不符");
  return ids.map((id) => {
    const row = rows.find((r) => r?.id === id);
    if (!row || typeof row.reason !== "string" || !row.reason.trim())
      throw Error("分析缺少镜头或依据");
    const changes: Suggestion["changes"] = {};
    for (const k of [
      "desc",
      "camera",
      "size",
      "cast",
      "prompt",
      "plan",
    ] as const) {
      const v = row.changes?.[k];
      if (
        typeof v === "string" &&
        v.trim() &&
        v.length <= (k === "plan" ? 4000 : 1500)
      )
        changes[k] = v.trim();
    }
    return {
      id,
      reason: row.reason.slice(0, 600),
      roles: typeof row.roles === "string" ? row.roles.slice(0, 300) : "",
      scene: typeof row.scene === "string" ? row.scene.slice(0, 300) : "",
      changes,
    };
  });
}
export function prepare(
  script: Doc,
  board: Doc,
  edits: Edit[],
  append: number[],
  reorder: boolean,
  ack: boolean,
  patches: Suggestion[],
  newLines: string[] = [],
) {
  const s: Doc = JSON.parse(JSON.stringify(script)),
    b: Doc = JSON.parse(JSON.stringify(board));
  if (!b.syncState) throw Error("请先建立段落关联");
  const state = b.syncState;
  const { rows, added, reordered, missing } = analyse(s, b);
  const raw = { voice: s.body.split("\n"), desc: s.visual.split("\n") };
  const touched = new Set<string>();
  for (const e of edits) {
    const r = rows.find((x) => x.id === e.id);
    if (
      !r?.old ||
      !r.line ||
      r.shot.locked ||
      (!s.dual && e.key === "desc" && e.choice === "pull")
    )
      throw Error("段落未关联或镜头已锁定");
    const k = e.key,
      link = r.old;
    if (e.choice === "push") {
      if (k === "desc" && !s.dual) {
        if (s.visual.trim())
          throw Error("脚本已有隐藏画面栏，请先打开双栏视听核对");
        s.dual = true;
      }
      const text = r.shot[k];
      if (/\r|\n/.test(text) || !text.trim())
        throw Error("回写内容需为非空单行，请先整理镜头文字");
      const a = raw[k];
      while (a.length <= r.line.index) a.push("");
      a[r.line.index] = text;
      link[k] = text;
    } else {
      link[k] = r.line[k];
      if (e.choice === "pull") r.shot[k] = r.line[k];
    }
    link.written[k] = r.shot[k];
    link.protected = (link.protected ?? []).filter((x) => x !== k);
    if (e.choice === "keep") link.protected.push(k);
    touched.add(e.id + k);
  }
  for (const p of patches) {
    const r = rows.find((x) => x.id === p.id);
    if (!r || r.shot.locked) throw Error("不能修改锁定镜头");
    for (const k of [
      "desc",
      "camera",
      "size",
      "cast",
      "prompt",
      "plan",
    ] as const) {
      const v = p.changes[k];
      if (!v) continue;
      if (touched.has(r.id + k))
        throw Error("同一字段不能同时同步和重新生成，请只选一项");
      if (k === "plan") {
        let c = b.columns?.find(
          (c) => c.purpose === "shootingPlan" && c.kind === "长文本",
        );
        if (!c) {
          let name = "拍摄方案",
            index = 1;
          while (b.columns?.some((x) => x.name === name))
            name = "拍摄方案 " + ++index;
          c = createColumn(b, { name, kind: "长文本" });
          c.purpose = "shootingPlan";
          (b.columns ??= []).push(c);
        }
        putCell(r.shot, c, v);
      } else r.shot[k] = v;
    }
  }
  for (const id of newLines) {
    const r = rows.find((t) => t.id === id);
    if (!r || r.old || r.shot.locked) throw Error("此镜头不能追加");
    const { voice, desc } = r.shot;
    if ((!voice.trim() && !desc.trim()) || /[\r\n]/.test(voice + desc))
      throw Error("追加镜头需要非空单行旁白或动作");
    if (desc && !s.dual) {
      if (s.visual.trim()) throw Error("请先打开双栏视听核对隐藏画面");
      s.dual = true;
    }
    const index = Math.max(raw.voice.length, raw.desc.length);
    for (const k of channels) {
      while (raw[k].length < index) raw[k].push("");
      raw[k].push(r.shot[k]);
    }
    state.links.push(link(r.shot, { voice, desc, index }));
  }
  if (newLines.length || edits.some((e) => e.choice === "push")) {
    s.body = raw.voice.join("\n");
    if (s.dual) s.visual = raw.desc.join("\n");
  }
  if (ack) {
    state.settings = copySettings(s);
    state.dual = s.dual;
  }
  if (reorder) {
    if (
      added.length ||
      missing.length ||
      reordered.length !== b.shots.length ||
      rows.some((r) => r.shot.locked || r.uncertain)
    )
      throw Error("仅在全部段落已唯一关联且镜头未锁定时可以重排");
    b.shots = reordered.map((id) => b.shots.find((t) => t.id === id)!);
    state.links = reordered.map(
      (id) => state.links.find((t) => t.shotId === id)!,
    );
  }
  for (const l of added.filter((l) => append.includes(l.index))) {
    const t = { ...blank(), voice: l.voice, desc: l.desc };
    const next = rows
      .filter((r) => r.line && r.line.index > l.index)
      .sort((a, b) => a.line!.index - b.line!.index)[0];
    b.shots.splice(next ? b.shots.indexOf(next.shot) : b.shots.length, 0, t);
    state.links.splice(
      next ? state.links.indexOf(next.old!) : state.links.length,
      0,
      link(t, l),
    );
  }
  return { script: s, board: b };
}
