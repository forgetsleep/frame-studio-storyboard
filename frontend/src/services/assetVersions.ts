import type { EntitySnapshot, ProjectEntity } from "../service";
export function snapshotOf(c: EntitySnapshot): EntitySnapshot {
  const { id, kind, name, description, revision, fields, references } = c;
  return {
    id,
    kind,
    name,
    description,
    revision,
    fields: fields.map((f) => ({ ...f })),
    references: [...references],
  };
}
export function revise(old: ProjectEntity, next: ProjectEntity) {
  if (old.id !== next.id || old.kind !== next.kind)
    throw Error("资产标识不匹配");
  next.history = [
    { ...snapshotOf(old), archivedAt: Date.now() },
    ...(old.history ?? []),
  ];
  next.revision = old.revision + 1;
}
export function differences(a: EntitySnapshot, b: EntitySnapshot) {
  const field = (c: EntitySnapshot, key: string) => {
    const f = c.fields.find((x) => x.name === key);
    return f ? f.value + (f.visual ? " · 绘图" : " · 备注") : "—";
  };
  return [
    ["名称", a.name, b.name],
    ["描述", a.description, b.description],
    ...Array.from(
      new Set([...a.fields, ...b.fields].map((f) => f.name)),
      (k) => [k, field(a, k), field(b, k)],
    ),
  ].filter(([, x, y]) => x !== y);
}
