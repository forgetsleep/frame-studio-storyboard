import { blank, documentOf, type Doc } from "../service";
import { attachScriptBaseline } from "../services/scriptSync";
import type { Connection } from "./connections";
import type { AgentTool } from "./agentTypes";

// 分镜表预览计划（2026-12-28 选择性整合第二批，适配 Julian 模型）：
// 没有合作者的 columns/cells/自定义列/方向/实体模块，逐镜字段只有
// desc（动作）/ voice（旁白）/ size（景别）/ sec（时长）/ camera（运镜）。
// 语义保持预览确认：模型只产出计划条目，用户勾选后 applyPlan 才写镜头；
// 覆盖已有值的条目默认不勾选，locked / 已完成 / 归档一律拒绝，签名过期拒绝。

export type TableFieldKey = "desc" | "voice" | "size" | "sec" | "camera";

export const TABLE_FIELDS: {
  key: TableFieldKey;
  label: string;
  kind: "text" | "size" | "seconds";
}[] = [
  { key: "desc", label: "动作", kind: "text" },
  { key: "voice", label: "旁白", kind: "text" },
  { key: "size", label: "景别", kind: "size" },
  { key: "sec", label: "时长（秒）", kind: "seconds" },
  { key: "camera", label: "运镜", kind: "text" },
];

export const TABLE_SIZES = [
  "大远景",
  "远景",
  "全景",
  "中景",
  "近景",
  "特写",
  "仰拍",
  "俯拍",
] as const;

const fieldDef = (key: string) => TABLE_FIELDS.find((f) => f.key === key);

export function tableIntent(text: string, previous = "") {
  const follow =
    /^(请|那就|好的|好[，,]?|就)?(按刚才|照上面|按上面|采用上面|按这个|按你|按此|按刚刚|按之前|用刚才)/.test(
      text,
    );
  const topic =
    /分镜表|镜头表|逐镜(?:填|补|写|改)|批量(?:填|补|改)|填表|补齐.{0,12}(?:字段|旁白|动作|景别|运镜|时长)|(?:填写|填充|补全).{0,16}(?:字段|旁白|动作|景别|运镜|时长|分镜)/;
  if (!topic.test(text) && !(follow && topic.test(previous))) return "other";
  if (
    /只(?:是|想)?(?:聊|讨论|咨询|分析|解释|给|问|建议|说|读)|先聊|先别|先不|别动|不想|仅讨论|想了解|如果|是否需要|可以吗|吗$|暂不执行|不要(?:执行|生成|修改|改动|操作|动)|不需要(?:执行|生成|改)|不用(?:执行|生成|改)|有必要|合适吗|为什么|怎么|如何|有哪些|有什么|是否|能否|可不可以|建议用|推荐|觉得|[？?]$/.test(
      text,
    )
  )
    return "discuss";
  return /设计|生成|填|补全|补齐|执行|制作|做[成个一张]|整理成|转成|建立|给出.*预览|批量|逐镜/.test(
    text,
  )
    ? "preview"
    : "discuss";
}

function scriptLines(script: Doc): { voice: string; desc: string }[] {
  const voices = (script.body || "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const descs = script.dual
    ? (script.visual || "")
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const count = Math.max(voices.length, descs.length);
  return Array.from({ length: count }, (_, i) => ({
    voice: voices[i] || "",
    desc: descs[i] || "",
  }));
}

function sourceScript(board: Doc, docs: Doc[]): Doc | undefined {
  if (!board.sourceScriptId) return undefined;
  const script = docs.find((d) => d.id === board.sourceScriptId);
  return script && script.type === "脚本" && script.parent === board.parent
    ? script
    : undefined;
}

export type TableTarget = { board: Doc; script?: Doc; fresh: boolean };
type Target = TableTarget;

export function targetFor(
  docs: Doc[],
  ref?: Doc,
  previous?: string,
  projects?: { id: string; archived?: boolean }[],
): Target {
  const chosen = ref ?? docs.find((d) => d.id === previous);
  const boards = docs.filter((d) => d.type === "分镜");
  let target: Target;
  if (chosen?.type === "分镜") {
    target = { board: chosen, script: sourceScript(chosen, docs), fresh: false };
  } else {
    const script =
      chosen ?? (boards.length === 0 && docs.length === 1 ? docs[0] : undefined);
    const matches = script
      ? boards.filter(
          (b) => b.parent === script.parent && b.sourceScriptId === script.id,
        )
      : boards;
    if (matches.length === 1) {
      target = {
        board: matches[0],
        script: sourceScript(matches[0], docs),
        fresh: false,
      };
    } else {
      if (!script || script.type !== "脚本" || matches.length)
        throw Error(
          "请在「引用文档」中选定一份分镜或没有关联分镜的脚本，再发送请求。",
        );
      const board = documentOf(
        script.name.slice(0, 235) + " · 分镜",
        script.parent,
        "分镜",
        scriptLines(script).map(({ voice, desc }) => ({
          ...blank(),
          voice,
          desc,
        })),
      );
      attachScriptBaseline(script, board);
      target = { board, script, fresh: true };
    }
  }
  const project = projects?.find((p) => p.id === target.board.parent);
  if (project?.archived)
    throw Error("该项目已归档，不能生成分镜表修改预览。");
  if (target.board.status === "已完成")
    throw Error("该分镜已完成，不能生成分镜表修改预览。");
  return target;
}

/** 只签与计划相关的字段：镜头顺序/锁定/五字段 + 文档状态 + 来源脚本正文。 */
export function tableSignature(t: Target): string {
  return JSON.stringify([
    t.board.id,
    t.board.parent,
    t.board.status,
    t.fresh,
    t.board.shots.map((s) => [
      s.id,
      s.locked ? 1 : 0,
      s.desc,
      s.voice,
      s.size,
      s.sec,
      s.camera,
    ]),
    t.script ? [t.script.id, t.script.body, t.script.dual, t.script.visual] : null,
  ]);
}

export type TableEntry = {
  no: number;
  id: string;
  label: string;
  before: string;
  value: string;
  checked: boolean;
};
export type TableField = {
  key: TableFieldKey;
  label: string;
  checked: boolean;
  entries: TableEntry[];
};
export type Plan = {
  target: Target;
  signature: string;
  fields: TableField[];
  locked: number;
};

export type PendingTable = Pick<Plan, "fields" | "locked"> & {
  boardId: string;
  scriptId?: string;
  freshBoard?: Doc;
  stamp: string;
};

export async function stampTarget(target: Target): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(tableSignature(target)),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

export function restoreTarget(
  p: PendingTable,
  docs: Doc[],
): Target | undefined {
  const board = p.freshBoard ?? docs.find((d) => d.id === p.boardId);
  const script = docs.find((d) => d.id === p.scriptId);
  if (
    !board ||
    board.type !== "分镜" ||
    board.id !== p.boardId ||
    (p.scriptId &&
      (!script || script.type !== "脚本" || script.parent !== board.parent)) ||
    (p.freshBoard && (!script || docs.some((d) => d.id === board.id)))
  )
    return undefined;
  return { board, script, fresh: !!p.freshBoard };
}

export function previewData(p?: PendingTable) {
  return p?.fields.map((f) => ({
    key: f.key,
    name: f.label,
    checked: f.checked,
    values: f.entries.map((e) => [e.no, e.value, e.checked, e.before]),
  }));
}

export function pendingFromPlan(plan: Plan): PendingTable {
  return {
    boardId: plan.target.board.id,
    scriptId: plan.target.script?.id,
    freshBoard: plan.target.fresh ? plan.target.board : undefined,
    fields: JSON.parse(JSON.stringify(plan.fields)) as TableField[],
    locked: plan.locked,
    stamp: plan.signature,
  };
}

/** 从持久化的待确认计划恢复 Plan；签名与当前文档不一致即 stale，拒绝。 */
export function planFromPending(
  p: PendingTable,
  docs: Doc[],
  projects?: { id: string; archived?: boolean }[],
): Plan {
  const target = restoreTarget(p, docs);
  if (!target) throw Error("分镜或来源脚本已变化，请取消后重新生成。");
  if (tableSignature(target) !== p.stamp)
    throw Error("文档已变化（预览已过期），请取消后重新生成。");
  const project = projects?.find((item) => item.id === target.board.parent);
  if (project?.archived) throw Error("该项目已归档，不能应用分镜表预览。");
  return {
    target,
    signature: p.stamp,
    fields: JSON.parse(JSON.stringify(p.fields)) as TableField[],
    locked: p.locked,
  };
}

export const tableTool = {
  name: "preview_storyboard_table",
  description:
    "仅当用户明确要求逐镜填写/补齐/批量修改分镜字段，或调整待确认的分镜表预览方案时调用。根据最近对话理解省略。fields 只能选 desc（动作）、voice（旁白）、size（景别）、sec（时长秒）、camera（运镜），只给用户要求的字段，未提到的保留。fill=true 表示逐镜填写（系统会分批生成预览，用户勾选确认后才应用，覆盖已有值的条目默认不勾选）。remove 仅用于从待确认方案撤回字段。本工具只提议预览，不直接改稿。",
  inputSchema: {
    type: "object",
    properties: {
      fields: {
        type: "array",
        items: {
          type: "object",
          properties: {
            key: {
              type: "string",
              enum: ["desc", "voice", "size", "sec", "camera"],
            },
          },
          required: ["key"],
        },
      },
      remove: {
        type: "array",
        items: {
          type: "string",
          enum: ["desc", "voice", "size", "sec", "camera"],
        },
      },
      fill: { type: "boolean" },
    },
    required: ["fields", "fill"],
  },
};

export function parseFields(_t: Target, raw: unknown): TableField[] {
  const list = (raw as { fields?: unknown })?.fields;
  if (!Array.isArray(list) || !list.length)
    throw Error("未获得有效字段，请重试。");
  const fields: TableField[] = [];
  for (const item of list) {
    const key =
      typeof item === "string"
        ? item
        : typeof (item as { key?: unknown })?.key === "string"
          ? ((item as { key: string }).key as string)
          : "";
    const def = fieldDef(key);
    if (!def) throw Error(`不支持的分镜字段：${key || "（空）"}`);
    if (fields.some((f) => f.key === def.key))
      throw Error("建议的字段重复");
    fields.push({ key: def.key, label: def.label, checked: true, entries: [] });
  }
  return fields;
}

function currentValue(shot: Doc["shots"][number], key: TableFieldKey): string {
  return key === "sec" ? String(shot.sec) : String(shot[key] ?? "");
}

function normalizeValue(key: TableFieldKey, raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (key === "sec") {
    const seconds = Number(raw);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 3600)
      throw Error("时长必须是 0-3600 之间的秒数");
    return String(Math.round(seconds * 100) / 100);
  }
  const value = String(raw).trim();
  if (key === "size" && value && !TABLE_SIZES.includes(value as never))
    throw Error(`景别只能是 ${TABLE_SIZES.join("、")}`);
  if (value.length > 4000) throw Error("字段内容过长");
  return value;
}

/**
 * 解析一批模型返回的逐镜值。rows 每项 {no, values}，values 可为
 * 与 fields 对齐的数组，或 {desc:..., voice:...} 对象。null/空/与现值相同
 * 的条目不入计划；覆盖已有值的条目 checked 默认 false（用户勾选才覆盖）。
 */
export function parseBatch(
  board: Doc,
  fields: TableField[],
  numbers: number[],
  raw: unknown,
  partial = false,
): void {
  const rows = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(rows) || (!partial && rows.length !== numbers.length))
    throw Error("模型返回的镜头数量不符，未应用任何修改");
  const pending = new Set(numbers);
  for (const row of rows) {
    const r = row as { no?: unknown; values?: unknown };
    if (!Number.isInteger(r?.no) || !pending.delete(r.no as number))
      throw Error("镜号不匹配，请重新生成");
    const no = r.no as number;
    const shot = board.shots[no - 1];
    if (!shot) throw Error("镜头已变化，请重试");
    if (shot.locked) throw Error(`镜头 ${no} 已锁定，不能填写`);
    const values = r.values;
    if (
      !Array.isArray(values) &&
      (!values || typeof values !== "object")
    )
      throw Error("逐镜 values 格式不正确，请重新生成");
    if (Array.isArray(values) && values.length !== fields.length)
      throw Error("列数不匹配，请重新生成");
    fields.forEach((field, i) => {
      const rawValue = Array.isArray(values)
        ? values[i]
        : (values as Record<string, unknown>)[field.key];
      if (rawValue === null || rawValue === undefined) return;
      const value = normalizeValue(field.key, rawValue);
      const before = currentValue(shot, field.key);
      if (!value || value === before) return;
      field.entries.push({
        id: shot.id,
        no,
        label: (shot.title || shot.desc || shot.voice).slice(0, 46),
        before,
        value,
        checked: !before.trim(),
      });
    });
  }
}

export type TableJob = PendingTable & {
  model: string;
  connectionId: string;
  prompt: string;
  spec: Record<string, unknown>;
  completed: number;
  total: number;
  columnCount: number;
  shotCount: number;
  failure?: string;
};

const shotBatchSize = 10;

export function wantsTableFill(instruction: string, modelFill: boolean) {
  if (
    /(?:不|不要|不用|无需|先别|别|禁止|不必|暂缓)(?:再|进行|逐镜|批量|自动|给我|任何|实际|直接|立刻|马上|先|去|帮我|做)*?(?:填|补齐|补全)/.test(
      instruction,
    )
  )
    return false;
  if (/逐镜填|批量填|都填|补齐|补全|并填|全部填|每镜填/.test(instruction))
    return true;
  return (
    !/仅设计|只设计|只建列/.test(instruction) &&
    (modelFill || /填/.test(instruction))
  );
}

/**
 * 准备分批填写：返回 job（可持久化进 Chat.tableJob）与每批要发给模型的
 * shots/context。调用方按 shotBatchSize 切批、逐批 parseBatch 进 job.fields、
 * 每批完成后 job.completed++，全部完成再 finishTable。job 本身不改文档。
 */
export async function prepareBatches(
  t: Target,
  connection: Connection,
  prompt: string,
  signal: AbortSignal,
  spec: Record<string, unknown>,
  prior?: PendingTable,
  saved?: TableJob,
) {
  const { board, script } = t;
  const signature = tableSignature(t);
  signal.throwIfAborted();
  if (!board.shots.length) throw Error("脚本或分镜还没有可用的镜头。");
  const shots = board.shots.flatMap((s, i) =>
    s.locked
      ? []
      : [
          {
            no: i + 1,
            id: s.id,
            label: (s.title || s.desc || s.voice).slice(0, 46),
            title: s.title,
            desc: s.desc,
            voice: s.voice,
            dialogue: s.dialogue,
            size: s.size,
            sec: s.sec,
            camera: s.camera,
          },
        ],
  );
  if (!shots.length) throw Error("所有镜头都已锁定。");
  const context = {
    prompt,
    pending: previewData(prior),
    script: script?.body.slice(0, 6000),
    visual: script?.dual ? script.visual.slice(0, 4000) : undefined,
    fields: TABLE_FIELDS,
  };
  const remove: string[] = Array.isArray(spec.remove)
    ? (spec.remove as string[])
    : [];
  const first = Array.isArray(spec.fields) ? spec.fields : [];
  const fields: TableField[] = saved
    ? (JSON.parse(JSON.stringify(saved.fields)) as TableField[])
    : !first.length && remove.length && prior?.fields.length
      ? []
      : parseFields(t, { fields: first });
  const instruction = prompt.split("\n上轮讨论供参考：")[0];
  const fill = wantsTableFill(instruction, spec.fill === true);
  const total = fill ? Math.ceil(shots.length / shotBatchSize) : 0;
  const completed = saved?.completed ?? 0;
  if (saved && (saved.stamp !== signature || completed > total))
    throw Error("脚本或分镜已变化，请取消生成后重新设计。");
  if (tableSignature(t) !== signature) throw Error("文档已变化，请重新生成。");
  const job: TableJob = {
    model: connection.model,
    connectionId: connection.id,
    prompt,
    spec,
    boardId: board.id,
    scriptId: script?.id,
    freshBoard: t.fresh ? board : undefined,
    stamp: signature,
    fields,
    locked: board.shots.length - shots.length,
    completed,
    total,
    columnCount: fields.length,
    shotCount: shots.length,
  };
  return {
    job,
    context,
    shots,
    fill,
    remaining: [] as string[],
    batchSize: shotBatchSize,
    projectId: board.parent,
    title: board.name,
  };
}

function validateEntries(t: Target, fields: TableField[]): void {
  const seenFields = new Set<string>();
  for (const field of fields) {
    if (!fieldDef(field.key) || seenFields.has(field.key))
      throw Error("字段重复或不支持");
    seenFields.add(field.key);
    field.label = fieldDef(field.key)!.label;
    const seen = new Set<number>();
    for (const entry of field.entries) {
      const shot = t.board.shots[entry.no - 1];
      if (
        !shot ||
        shot.id !== entry.id ||
        seen.has(entry.no) ||
        entry.before !== currentValue(shot, field.key)
      )
        throw Error("镜头已变化，请重新生成");
      if (shot.locked) throw Error(`镜头 ${entry.no} 已锁定，不能填写`);
      seen.add(entry.no);
      entry.value = normalizeValue(field.key, entry.value);
      if (!entry.value || entry.value === entry.before)
        throw Error("预览条目无效，请重新生成");
    }
    field.entries.sort((a, b) => a.no - b.no);
  }
}

export function finishTable(
  t: Target,
  job: TableJob,
  prior?: PendingTable,
): Plan {
  if (job.completed < job.total) throw Error("分镜表尚未完成");
  if (job.stamp !== tableSignature(t))
    throw Error("文档已变化（预览已过期），请取消后重新生成。");
  const fields = JSON.parse(JSON.stringify(job.fields)) as TableField[];
  const remove = Array.isArray(job.spec.remove)
    ? (job.spec.remove as string[])
    : [];
  validateEntries(t, fields);
  const old = prior?.fields ?? [];
  // 沿用上一版预览里用户对同字段/同镜的勾选决定；未被本轮覆盖的旧字段保留，
  // 除非 spec.remove 明确撤回。
  for (const field of fields) {
    const prev = old.find((f) => f.key === field.key);
    if (!prev) continue;
    field.checked = prev.checked;
    for (const entry of field.entries) {
      const prevEntry = prev.entries.find((e) => e.id === entry.id);
      if (prevEntry && prevEntry.value === entry.value)
        entry.checked = prevEntry.checked;
    }
  }
  for (const prev of old) {
    if (fields.some((f) => f.key === prev.key)) continue;
    if (!remove.includes(prev.key)) fields.push(prev);
  }
  const order = new Map(TABLE_FIELDS.map((f, i) => [f.key, i]));
  fields.sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99));
  if (!fields.some((f) => f.entries.length))
    throw Error("没有新的填写内容。请明确要填写的字段和镜头。");
  return {
    target: t,
    signature: tableSignature(t),
    fields,
    locked: job.locked,
  };
}

/**
 * 应用预览计划：只写 checked 的字段里 checked 的条目。
 * stale（签名不一致）/ 已完成 / 项目归档或不匹配 / locked 镜头一律拒绝，
 * 且先全量校验再落笔，不会写一半。
 */
export function applyPlan(
  plan: Plan,
  project?: { id: string; archived?: boolean },
): { applied: number; fields: TableFieldKey[] } {
  const { board } = plan.target;
  if (tableSignature(plan.target) !== plan.signature)
    throw Error("文档已变化（预览已过期），请取消后重新生成。");
  if (board.status === "已完成")
    throw Error("该分镜已完成，不能应用分镜表预览。");
  if (project) {
    if (project.id !== board.parent)
      throw Error("项目不匹配，请取消后重新生成。");
    if (project.archived)
      throw Error("该项目已归档，不能应用分镜表预览。");
  }
  type Edit = {
    key: TableFieldKey;
    shot: Doc["shots"][number];
    value: string;
  };
  const edits: Edit[] = [];
  for (const field of plan.fields) {
    if (!field.checked) continue;
    for (const entry of field.entries) {
      if (!entry.checked) continue;
      const shot = board.shots[entry.no - 1];
      if (!shot || shot.id !== entry.id)
        throw Error("镜头已变化，请取消后重新生成。");
      if (shot.locked)
        throw Error(`镜头 ${entry.no} 已锁定，不能应用。`);
      if (currentValue(shot, field.key) !== entry.before)
        throw Error("文档已变化（预览已过期），请取消后重新生成。");
      const value = normalizeValue(field.key, entry.value);
      if (!value) throw Error("请填写有效值或取消勾选");
      edits.push({ key: field.key, shot, value });
    }
  }
  if (!edits.length) throw Error("请勾选需要应用的修改");
  for (const edit of edits) {
    if (edit.key === "sec") edit.shot.sec = Number(edit.value);
    else edit.shot[edit.key] = edit.value;
  }
  board.time = Date.now();
  return {
    applied: edits.length,
    fields: [...new Set(edits.map((e) => e.key))],
  };
}

/**
 * 把 tableTool schema 包成 AgentTool：handler 由 BoardChat 注入，负责
 * targetFor -> prepareBatches -> 分批模型填写 parseBatch -> finishTable，
 * 并把 Plan 存进 Chat.pendingTable（pendingFromPlan）等用户勾选确认。
 * handler 抛错即工具失败，不改文档。
 */
export function createTablePreviewTool(
  handler: (
    spec: Record<string, unknown>,
    signal: AbortSignal,
  ) => Promise<{ summary: string; content: unknown }>,
): AgentTool {
  return {
    name: tableTool.name,
    label: "生成分镜表预览",
    access: "draft",
    description: tableTool.description,
    inputSchema: tableTool.inputSchema as unknown as Record<string, unknown>,
    async run(args, ctx) {
      try {
        const result = await handler(args, ctx.signal);
        return {
          ok: true,
          summary: result.summary,
          content: JSON.stringify(result.content),
        };
      } catch (e) {
        if (ctx.signal.aborted) throw e;
        const message = (e as Error)?.message || "分镜表预览生成失败";
        return {
          ok: false,
          summary: message,
          content: JSON.stringify({ error: message }),
        };
      }
    },
  };
}
