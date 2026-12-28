import { blank, documentOf, type Column, type Doc } from "../service";
import {
  cell,
  createColumn,
  kinds,
  normalize,
  putCell,
} from "../services/columns";
import { baseline, scriptLines } from "../services/scriptSync";
import { effectiveDirections, sourceScript } from "../services/directions";
import { linkMentioned, type Project } from "../services/entities";
import { type Connection } from "./connections";

export function tableIntent(text: string, previous = "") {
  const follow =
    /^(请|那就|好的|好[，,]?|就)?(按刚才|照上面|按上面|采用上面|按这个|按你|按此|按刚刚|按之前|用刚才)/.test(
      text,
    );
  const topic =
    /分镜表|镜头表|表格|自定义列|字段|批量填|逐镜填|批量补|填表|(?:填写|填充|补齐|补全).{0,20}列|这[一几些]?列|新增.{0,12}列|添加.{0,12}列|加[一两二三]列/;
  if (!topic.test(text) && !(follow && topic.test(previous))) return "other";
  if (
    /只(?:是|想)?(?:聊|讨论|咨询|分析|解释|给|问|建议|说|读)|先聊|先别|先不|别动|不想|仅讨论|想了解|如果|是否需要|可以吗|吗$|暂不执行|不要(?:执行|生成|修改|改动|操作|动)|不需要(?:执行|生成|改)|不用(?:执行|生成|改)|有必要|合适吗|为什么|怎么|如何|有哪些|有什么|是否|能否|可不可以|建议用|推荐|觉得|[？?]$/.test(
      text,
    )
  )
    return "discuss";
  return /设计|新增|自定义|创建|建[个一张表列]|生成|增设|增加|添加|加[一两二三]列|填|补全|补齐|执行|制作|做[成个一张]|整理成|转成|建立|给出.*预览/.test(
    text,
  )
    ? "preview"
    : "discuss";
}
export function targetFor(docs: Doc[], ref?: Doc, previous?: string) {
  const chosen = ref ?? docs.find((d) => d.id === previous);
  const boards = docs.filter((d) => d.type === "分镜");
  if (chosen?.type === "分镜")
    return { board: chosen, script: sourceScript(chosen, docs), fresh: false };
  const script =
    chosen ?? (boards.length === 0 && docs.length === 1 ? docs[0] : undefined);
  const matches = script
    ? boards.filter(
        (b) => b.parent === script.parent && b.sourceScriptId === script.id,
      )
    : boards;
  if (matches.length === 1)
    return {
      board: matches[0],
      script: sourceScript(matches[0], docs),
      fresh: false,
    };
  if (!script || matches.length)
    throw Error(
      "请在「引用文档」中选定一份分镜或没有关联分镜的脚本，再发送请求。",
    );
  const board = documentOf(
    script.name.slice(0, 235) + " · 分镜",
    script.parent,
    "分镜",
    scriptLines(script).map(({ voice, desc }) => ({ ...blank(), voice, desc })),
  );
  board.sourceScriptId = script.id;
  board.syncState = baseline(script, board);
  return { board, script, fresh: true };
}
type Target = ReturnType<typeof targetFor>;
export function tableSignature(t: Target) {
  return JSON.stringify([t.script, t.board]);
}
type Entry = {
  no: number;
  id: string;
  label: string;
  before: string;
  value: string;
  checked: boolean;
};
type Field = {
  column: Column;
  added: boolean;
  checked: boolean;
  entries: Entry[];
};
export type Plan = {
  target: Target;
  signature: string;
  fields: Field[];
  locked: number;
};

export type PendingTable = Pick<Plan, "fields" | "locked"> & {
  boardId: string;
  scriptId?: string;
  freshBoard?: Doc;
  stamp: string;
};
export async function stampTarget(target: Target) {
  const data = JSON.stringify([target.script, target.board], (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(data),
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
    return;
  return { board, script, fresh: !!p.freshBoard };
}
export function previewData(p?: PendingTable) {
  return p?.fields.map((f) => ({
    name: f.column.name,
    kind: f.column.kind,
    options: f.column.options,
    checked: f.checked,
    values: f.entries.map((e) => [e.no, e.value, e.checked]),
  }));
}
export const tableTool = {
  name: "preview_storyboard_table",
  description:
    "仅当用户明确要求设计、生成、填写分镜自定义字段或调整待确认方案时调用。根据最近对话理解省略。仅返回用户要求的自定义列，未提到的保留。内置镜号、画面、脚本等由系统提供，绝不放入 fields 或 remaining。按需求确定总列数，fields 给出前4列的完整定义，其余所有列名按顺序放入 remaining，系统会自动继续设计。单选必须有 options。填写或局部修改值时 fill=true。remove 仅用于从待确认方案撤回列。",
  inputSchema: {
    type: "object",
    properties: {
      fields: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            kind: { type: "string", enum: kinds },
            options: { type: "array", items: { type: "string" } },
          },
          required: ["name", "kind"],
        },
      },
      remaining: { type: "array", items: { type: "string" } },
      remove: { type: "array", items: { type: "string" } },
      fill: { type: "boolean" },
    },
    required: ["fields", "fill", "remaining"],
  },
};
export const columnBatchSize = 4;
export function parseFields(t: Target, raw: unknown) {
  const fields: Field[] = [];
  const list = (raw as { fields?: unknown })?.fields;
  if (!Array.isArray(list) || !list.length)
    throw Error("未获得有效字段，请重试。");
  const { board } = t;
  for (const f of list) {
    const name = typeof f?.name === "string" ? f.name.trim() : "";
    if (!name || fields.some((x) => x.column.name === name))
      throw Error("建议的字段为空或重复");
    const found = board.columns?.find((x) => x.name === name);
    if (found && (found.hidden || found.directionId || found.purpose))
      throw Error(name + " 是隐藏列或专用列，请在镜头表中调整。");
    const column =
      found ?? createColumn(board, { name, kind: f.kind, options: f.options });
    fields.push({ column, added: !found, checked: true, entries: [] });
  }
  return fields;
}
export function parseBatch(
  board: Doc,
  fields: Field[],
  numbers: number[],
  raw: unknown,
  partial = false,
) {
  const rows = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(rows) || (!partial && rows.length !== numbers.length))
    throw Error("模型返回的镜头数量不符，未应用任何修改");
  const pending = new Set(numbers);
  for (const r of rows) {
    if (
      !Number.isInteger(r?.no) ||
      !pending.delete(r.no) ||
      !Array.isArray(r.values) ||
      r.values.length !== fields.length
    )
      throw Error("镜号或列数不匹配，请重新生成");
    const s = board.shots[r.no - 1];
    if (!s || s.locked) throw Error("镜头已变化，请重试");
    fields.forEach((field, i) => {
      const before = cell(s, field.column);
      if (r.values[i] === null) return;
      const value = normalize(field.column, r.values[i]);
      if (!value.trim() || value === before) return;
      field.entries.push({
        id: s.id,
        no: r.no,
        label: (s.title || s.desc || s.voice).slice(0, 46),
        before,
        value,
        checked: !before,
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
  // “只设计两列，并逐镜填写” limits the columns, not the operation.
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
export async function prepareBatches(
  t: Target,
  connection: Connection,
  prompt: string,
  signal: AbortSignal,
  spec: Record<string, unknown>,
  prior: PendingTable | undefined,
  saved?: TableJob,
) {
  const { board, script } = t;
  const signature = tableSignature(t);
  const stamp = await stampTarget(t);
  if (saved && stamp !== saved.stamp)
    throw Error("脚本或分镜已变化，请取消生成后重新设计。");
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
            voice: s.voice,
            desc: s.desc,
            dialogue: s.dialogue,
            sec: s.sec,
            camera: s.camera,
            size: s.size,
            settings: effectiveDirections(script ?? board, s),
            cells: board.columns
              ?.filter((c) => !c.hidden && !c.directionId)
              .map((c) => [c.name, cell(s, c)]),
          },
        ],
  );
  if (!shots.length) throw Error("所有镜头都已锁定。");
  const context = {
    prompt,
    pending: previewData(prior),
    script: script?.body.slice(0, 6000),
    visual: script?.dual ? script.visual.slice(0, 4000) : undefined,
    settings: effectiveDirections(script ?? board),
  };
  const old = prior?.fields ?? [];
  const remove: string[] = Array.isArray(spec.remove) ? spec.remove : [];
  const first = Array.isArray(spec.fields)
    ? spec.fields.filter((f) => f?.name?.trim?.() !== "镜号")
    : [];
  const fields: Field[] = saved
    ? JSON.parse(JSON.stringify(saved.fields))
    : old.length && remove.length && !first.length
      ? []
      : parseFields(t, { fields: first });
  const remaining = Array.isArray(spec.remaining)
    ? spec.remaining.filter((n) => n !== "镜号")
    : (spec.remaining ?? []);
  if (
    !Array.isArray(remaining) ||
    remaining.some((n) => typeof n !== "string" || !n.trim())
  )
    throw Error("后续字段名称无效");
  const names = [
    ...first.map((f) => f.name.trim()),
    ...remaining.map((n) => n.trim()),
  ];
  if (new Set(names).size !== names.length)
    throw Error("分批字段重复，原方案未变。");
  const instruction = prompt.split("\n上轮讨论供参考：")[0];
  const fill = wantsTableFill(instruction, spec.fill === true);
  const designBatches = 1 + Math.ceil(remaining.length / columnBatchSize);
  const rowBatches = Math.ceil(shots.length / shotBatchSize);
  const total =
    designBatches +
    (fill ? Math.ceil(names.length / columnBatchSize) * rowBatches : 0);
  let completed = saved?.completed ?? 0;
  if (
    saved &&
    (saved.total !== total ||
      completed < 1 ||
      completed > total ||
      fields.length !==
        Math.min(
          first.length + (completed - 1) * columnBatchSize,
          names.length,
        ) ||
      fields.some((f, i) => f.column.name !== names[i]))
  )
    throw Error("批次信息已失效，请取消后重新生成。");
  if (tableSignature(t) !== signature) throw Error("文档已变化，请重新生成。");
  const job: TableJob = {
    model: connection.model,
    connectionId: connection.id,
    prompt,
    spec,
    boardId: board.id,
    scriptId: script?.id,
    freshBoard: t.fresh ? board : undefined,
    stamp,
    fields,
    locked: board.shots.length - shots.length,
    completed: completed || 1,
    total,
    columnCount: names.length,
    shotCount: shots.length,
  };
  return {
    job,
    context,
    shots,
    fill,
    remaining,
    existing: board.columns ?? [],
    projectId: board.parent,
    title: board.name,
  };
}
function parseFieldsForReview(t: Target, fields: Field[]) {
  const result: Field[] = [];
  for (const f of fields) {
    if (result.some((other) => other.column.name === f.column.name))
      throw Error("字段重复");
    const [checked] = parseFields(t, { fields: [f.column] });
    const seen = new Set<number>();
    for (const e of f.entries) {
      const shot = t.board.shots[e.no - 1];
      if (
        !shot ||
        shot.locked ||
        shot.id !== e.id ||
        seen.has(e.no) ||
        e.before !== cell(shot, checked.column)
      )
        throw Error("镜头已变化，请重新生成");
      seen.add(e.no);
      e.value = normalize(checked.column, e.value);
      e.checked = !e.before;
    }
    result.push(checked);
  }
  return result;
}
export function finishTable(
  t: Target,
  job: TableJob,
  prior?: PendingTable,
): Plan {
  if (job.completed !== job.total) throw Error("分镜表尚未完成");
  const signature = tableSignature(t);
  const fields: Field[] = JSON.parse(JSON.stringify(job.fields));
  const old = prior?.fields ?? [];
  const remove = Array.isArray(job.spec.remove) ? job.spec.remove : [];
  const validated = parseFieldsForReview(t, fields);
  for (const [i, f] of fields.entries()) {
    const prev = old.find((x) => x.column.name === f.column.name);
    f.added = validated[i].added;
    f.column = validated[i].column;
    if (prev) {
      f.checked = prev.checked;
      if (prev.column.kind === f.column.kind) f.column.id = prev.column.id;
    }
  }
  if (
    prior &&
    !remove.length &&
    fields.every(
      (f) =>
        !f.entries.length &&
        old.some(
          (o) =>
            o.column.name === f.column.name && o.column.kind === f.column.kind,
        ),
    )
  )
    throw Error("未获得有效调整，原方案已保留。请说明要改的列和镜号。");
  for (const prev of old) {
    const f = fields.find((x) => x.column.name === prev.column.name);
    if (!f) {
      if (!remove.includes(prev.column.name)) fields.push(prev);
      continue;
    }
    if (prev.column.kind !== f.column.kind) continue;
    for (const entry of prev.entries) {
      const replacement = f.entries.find((e) => e.id === entry.id);
      if (replacement) replacement.checked = entry.checked;
      else if (
        f.column.kind !== "单选" ||
        f.column.options?.includes(entry.value)
      )
        f.entries.push(entry);
    }
  }
  // Editing a later field must not change which column "第二列" refers to.
  const order = new Map(old.map((f, i) => [f.column.name, i]));
  fields.sort(
    (a, b) =>
      (order.get(a.column.name) ?? old.length) -
      (order.get(b.column.name) ?? old.length),
  );
  for (const f of fields) f.entries.sort((a, b) => a.no - b.no);
  if (!fields.some((f) => f.added || f.entries.length))
    throw Error("这些列已存在且没有新的填写内容。请明确要填写的字段和镜头。");
  return {
    target: t,
    signature,
    fields,
    locked: job.locked,
  };
}
export function applyPlan(plan: Plan, project: Project) {
  const { board, fresh } = plan.target;
  if (
    project.id !== board.parent ||
    tableSignature(plan.target) !== plan.signature ||
    board.status === "已完成"
  )
    throw Error("文档已变化，请取消后重新生成");
  const edits = plan.fields
    .filter((f) => f.checked)
    .map((f) => ({
      column: f.column,
      added: f.added,
      entries: f.entries
        .filter((e) => e.checked)
        .map((e) => {
          const shot = board.shots[e.no - 1];
          if (shot?.id !== e.id || shot.locked) throw Error("镜头已变化");
          const v = normalize(f.column, e.value);
          if (!v.trim()) throw Error("请填写有效值或取消勾选");
          return { shot, v };
        }),
    }));
  if (!edits.some((f) => f.added || f.entries.length))
    throw Error("请勾选需要应用的修改");
  for (const f of edits) {
    if (f.added) (board.columns ??= []).push(f.column);
    for (const { shot, v } of f.entries) putCell(shot, f.column, v);
  }
  if (fresh) for (const s of board.shots) linkMentioned(project, s);
}
