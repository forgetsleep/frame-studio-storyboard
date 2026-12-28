// 脚本与分镜联动（ScriptSync）：2026-12-28 按 Julian 拍板吸收合作者
// zfq2005 提交 046dad7 的 scriptSync.ts 逻辑，保守对齐策略原样保留：
// 唯一文本先匹配、不等长间隙不按下标硬对齐、pull/push/keep 三选一。
// 与合作者版的差异（其依赖模块未吸收）：
// - Directions 未吸收：syncState.settings 恒留空数组，analyse 不报设定变化；
// - 自定义列未吸收：AI 影响建议不含拍摄方案（plan）字段，parseImpact 直接丢弃；
// - 实体引用未吸收：关联复核只按镜头 cast（角色）共用提示，不含资产变化。
import { blank, type Doc, type ScriptLink, type Shot, type SyncState } from "../service";

export const channels = ["voice", "desc"] as const;
type Channel = (typeof channels)[number];
export type SyncLine = { voice: string; desc: string; index: number };
/** 脚本按行拆段（与 splitScript 同口径：双栏配对、跳过双空行、首尾空白不计）。
 * index 为原始行号，push 回写脚本时按此定位。 */
export function syncLines(s: Doc): SyncLine[] {
  const a = s.body.split("\n"),
    b = s.dual ? s.visual.split("\n") : [];
  return Array.from({ length: Math.max(a.length, b.length) }, (_, index) => ({
    index,
    voice: (a[index] ?? "").trim(),
    desc: (b[index] ?? "").trim(),
  })).filter((l) => l.voice || l.desc);
}
function link(s: Shot, l: SyncLine): ScriptLink {
  return {
    shotId: s.id,
    voice: l.voice,
    desc: l.desc,
    written: { voice: s.voice, desc: s.desc },
  };
}
/** 建分镜时（逐行拆镜）写来源与基线：之后脚本改动按基线逐镜核对。 */
export function baseline(s: Doc, b: Doc): SyncState {
  const lines = syncLines(s);
  return {
    links: lines.flatMap((l, i) => (b.shots[i] ? [link(b.shots[i], l)] : [])),
    settings: [],
    dual: s.dual,
  };
}
export function attachScriptBaseline(script: Doc, board: Doc) {
  board.sourceScriptId = script.id;
  board.syncState = baseline(script, board);
}
export function guessLinks(s: Doc, b: Doc) {
  const lines = syncLines(s);
  return lines.map((l, i) => {
    const matches = b.shots.filter(
      (t) => (l.voice && t.voice === l.voice) || (l.desc && t.desc === l.desc),
    );
    return matches.length === 1 ? matches[0].id : (b.shots[i]?.id ?? "");
  });
}
/** 人工配对建立基线（旧分镜无 syncState 时）：不改正文与镜头，
 * 与脚本原文不同的镜头通道标 protected，之后脚本改动不会默认覆盖。 */
export function establish(s: Doc, b: Doc, ids: string[]) {
  const seen = new Set<string>();
  const state = baseline(s, b);
  state.links = syncLines(s).flatMap((l, i) => {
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
// （合作者原注释保留：先按唯一文本锚定，锚点之间等长间隙才按顺序对位，
// 不等长间隙宁可不配对也不错位；多段同时改写标 uncertain 待人工核对。）
export function align(old: ScriptLink[], lines: SyncLine[]) {
  const matched = new Map<number, number>(),
    used = new Set<number>(),
    uncertain = new Set<number>();
  const pair = (i: number, j: number) => {
    matched.set(i, j);
    used.add(j);
  };
  const key = (l: Pick<SyncLine, "voice" | "desc">) =>
    JSON.stringify([l.voice, l.desc]);
  const by = (fn: (l: Pick<SyncLine, "voice" | "desc">) => string) => {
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
  line?: SyncLine;
  old?: ScriptLink;
  scriptChanges: Channel[];
  manual: Channel[];
  moved: boolean;
  uncertain: boolean;
  roles: string;
  related: string[];
  no: number;
};
export function analyse(script: Doc, board: Doc) {
  const state = board.syncState,
    lines = syncLines(script),
    old = state?.links ?? [];
  const { matched, used, uncertain } = align(old, lines);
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
      roles: shot.cast,
      related: [],
    };
  });
  const missing = old.filter(
    (l) => !board.shots.some((s) => s.id === l.shotId),
  );
  const added = lines.filter((_, j) => !used.has(j));
  const impacted = rows.filter(
    (r) => r.scriptChanges.length || r.manual.length || !r.line || r.moved,
  );
  // References are review hints only. Never promote an indirect hit to a write.
  // （关联复核仅提示：与受影响镜头共用角色的镜头列出供核对，永不自动写入。）
  const tokens = (r: Change) => [
    ...new Set(
      r.roles
        .split(/[、,，;；/\n]/)
        .map((t) => t.trim())
        .filter((t) => t && t.length <= 48)
        .map((t) => "角色 · " + t),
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
    Record<"desc" | "camera" | "size" | "cast" | "prompt", string>
  >;
};
export const labels = {
  voice: "旁白",
  desc: "画面动作",
  camera: "运镜",
  size: "景别",
  cast: "角色",
  prompt: "绘图提示词",
};
/** 解析 AI 影响建议：镜头数量/依据不符即整批拒绝，不部分采纳；
 * plan（拍摄方案列）未吸收，模型返回也丢弃，避免无处落地的建议。 */
export function parseImpact(raw: unknown, ids: string[]): Suggestion[] {
  const rows = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(rows) || rows.length !== ids.length)
    throw Error("模型返回的镜头数量不符");
  return ids.map((id) => {
    const row = rows.find((r) => r?.id === id);
    if (!row || typeof row.reason !== "string" || !row.reason.trim())
      throw Error("分析缺少镜头或依据");
    const changes: Suggestion["changes"] = {};
    for (const k of ["desc", "camera", "size", "cast", "prompt"] as const) {
      const v = row.changes?.[k];
      if (typeof v === "string" && v.trim() && v.length <= 1500)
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
/** 在深拷贝上应用所选同步（pull 脚本→镜头 / push 镜头→脚本 / keep 保留镜头并标已核对），
 * 返回新 script/board；调用方确认后才写回并先存历史版本。原文档不被修改。 */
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
    for (const k of ["desc", "camera", "size", "cast", "prompt"] as const) {
      const v = p.changes[k];
      if (!v) continue;
      if (touched.has(r.id + k))
        throw Error("同一字段不能同时同步和重新生成，请只选一项");
      r.shot[k] = v;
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
    // Directions 未吸收：settings 保持留空，只同步双栏状态。
    state.settings = [];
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
/** 版本恢复/整文档回写时先清联动字段再覆盖：旧快照没有这些字段时
 * 不能残留当前稿的 syncState/sourceScript*（合作者 Version 细节保留）。 */
export function assignRestoredDoc(doc: Doc, revision: Doc) {
  Object.assign(
    doc,
    {
      syncState: undefined,
      sourceScriptId: "",
      sourceScriptHash: "",
      sourceShotHash: "",
    },
    revision,
  );
}
