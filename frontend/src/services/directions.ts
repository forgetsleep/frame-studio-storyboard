import { id, type Direction, type Doc, type Shot } from "../service";

export function sourceScript(board: Doc, docs: Doc[]) {
  return docs.find(
    (d) =>
      d.id === board.sourceScriptId &&
      d.type === "脚本" &&
      d.parent === board.parent,
  );
}

export function effectiveDirections(doc: Doc, shot?: Shot) {
  return (doc.directions ?? []).flatMap(({ id, name, value }) => {
    const local = shot?.directions?.[id];
    const text = local === undefined ? value : local;
    return text?.trim() ? [{ name, value: text.trim() }] : [];
  });
}

export function suggestions(raw: unknown, existing: Direction[]) {
  const items = (raw as { fields?: unknown })?.fields;
  if (!Array.isArray(items)) throw Error("未收到字段列表");
  const names = new Set(existing.map((f) => f.name.trim()));
  const result: Direction[] = [];
  for (const item of items) {
    if (typeof item?.name !== "string" || typeof item.value !== "string")
      continue;
    const name = item.name.trim(),
      value = item.value.trim();
    if (
      !name ||
      !value ||
      name.length > 40 ||
      value.length > 1000 ||
      names.has(name)
    )
      continue;
    names.add(name);
    result.push({ id: id(), name, value });
  }
  if (!result.length) throw Error("暂无可添加的新设定，请调整要求或手动添加。");
  return result;
}
