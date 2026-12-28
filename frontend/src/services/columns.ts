import { fields, id, type Column, type Doc, type Shot } from "../service";

export const kinds: Column["kind"][] = [
  "文本",
  "长文本",
  "数字",
  "单选",
  "日期",
  "勾选",
];
export function createColumn(doc: Doc, raw: unknown, script?: Doc): Column {
  const r = raw as Partial<Column>;
  const name = typeof r?.name === "string" ? r.name.trim() : "";
  if (!name || name.length > 40 || !r.kind || !kinds.includes(r.kind))
    throw Error("请填写 1–40 字的字段名并选择有效类型");
  if (
    [
      ...Object.values(fields),
      "镜号",
      "画面",
      "提示词",
      ...(doc.columns ?? []).map((c) => c.name),
    ].includes(name)
  )
    throw Error("字段名已存在：" + name);
  const col: Column = { id: id(), name, kind: r.kind };
  if (r.directionId) {
    if (
      !script?.directions?.some((d) => d.id === r.directionId) ||
      doc.columns?.some((c) => c.directionId === r.directionId)
    )
      throw Error("脚本设定不存在或已关联");
    col.directionId = r.directionId;
    col.kind = "长文本";
  } else if (r.kind === "单选") {
    const opts = Array.isArray(r.options) ? r.options : [];
    col.options = [
      ...new Set(
        opts
          .filter((t) => typeof t === "string")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ];
    if (
      col.options.length < 2 ||
      col.options.length > 40 ||
      col.options.some((t) => t.length > 60)
    )
      throw Error("单选需要 2–40 个不同选项，每项不超过 60 字");
  }
  return col;
}
export function normalize(c: Column, raw: unknown) {
  const v =
    typeof raw === "boolean" && c.kind === "勾选"
      ? raw
        ? "是"
        : "否"
      : typeof raw === "number" && c.kind === "数字"
        ? String(raw)
        : raw;
  if (typeof v !== "string" || v.length > 4000)
    throw Error("字段值应为 4000 字以内的文本");
  if (v === "") return v;
  if (
    c.kind === "数字" &&
    (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v) ||
      !Number.isFinite(+v))
  )
    throw Error("请输入有效数字");
  if (
    c.kind === "日期" &&
    (!/^\d{4}-\d\d-\d\d$/.test(v) ||
      !Number.isFinite(Date.parse(v)) ||
      new Date(v).toISOString().slice(0, 10) !== v)
  )
    throw Error("日期格式应为 YYYY-MM-DD");
  if (c.kind === "单选" && !c.options?.includes(v))
    throw Error("请使用已有选项");
  if (c.kind === "勾选" && !["是", "否"].includes(v))
    throw Error("勾选仅接受是或否");
  return v;
}
export function cell(s: Shot, c: Column, script?: Doc) {
  if (!c.directionId) return s.cells?.[c.id] ?? "";
  const f = script?.directions?.find((f) => f.id === c.directionId);
  if (!f) return "";
  const local = s.directions?.[f.id];
  return local === undefined ? f.value : (local ?? "");
}
export function putCell(s: Shot, c: Column, v: string | null | undefined) {
  if (c.directionId) {
    const values = { ...s.directions };
    if (v === undefined) delete values[c.directionId];
    else values[c.directionId] = v;
    s.directions = values;
  } else {
    const values = { ...s.cells };
    if (v) values[c.id] = v;
    else delete values[c.id];
    s.cells = values;
  }
}
export function parseRows(raw: unknown, c: Column, shots: Shot[]) {
  const rows = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(rows) || rows.length !== shots.length)
    throw Error("返回的镜头数量不符，请重试");
  const result = new Map<string, string>();
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || result.has(row.id))
      throw Error("镜头标识缺失或重复");
    const v = normalize(c, row.value);
    if (!v.trim()) throw Error("模型返回空值，请重试");
    result.set(row.id, v);
  }
  return shots.map((s) => {
    const value = result.get(s.id);
    if (value === undefined) throw Error("镜头标识不匹配");
    return value;
  });
}
