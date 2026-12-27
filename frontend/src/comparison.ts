import { fields, type Shot, type Doc } from "./service";
type Pair = { label: string; left: string; right: string };
export type Difference = {
  title: string;
  kind: string;
  values: Pair[];
  leftImage?: string;
  rightImage?: string;
};
const image = (s?: Shot) => s?.images[s.rev];
const labels = {
  ...fields,
  angle: "机位",
  prompt: "画面提示词",
  negative: "反向提示词",
  reference: "参考图",
  style: "画风",
  edit: "修改要求",
  custom: "自定义",
  locked: "锁定",
};
function pair(label: string, a: unknown, b: unknown): Pair[] {
  const format = (v: unknown) =>
    typeof v === "boolean" ? (v ? "是" : "否") : String(v ?? "");
  const left = format(a),
    right = format(b);
  return left === right ? [] : [{ label, left, right }];
}
export function compare(a: Doc, b: Doc): Difference[] {
  const result: Difference[] = [];
  const settings = [
    ...pair("名称", a.name, b.name),
    ...pair("状态", a.status, b.status),
  ];
  if (a.type === "脚本") {
    settings.push(
      ...pair("正文", a.body, b.body),
      ...pair("画面", a.visual, b.visual),
      ...pair("双栏", a.dual, b.dual),
    );
  } else {
    settings.push(
      ...pair("循环", a.timeline?.loop, b.timeline?.loop),
      ...pair("字幕", a.timeline?.captions, b.timeline?.captions),
      ...pair("缩放", a.timeline?.magnify, b.timeline?.magnify),
    );
    if (JSON.stringify(a.tracks ?? []) !== JSON.stringify(b.tracks ?? []))
      settings.push({
        label: "音轨",
        left: (a.tracks || []).map((t) => t.name).join("、"),
        right: "已变更 · " + (b.tracks || []).map((t) => t.name).join("、"),
      });
  }
  if (settings.length || a.type === "脚本")
    result.push({
      title: a.type === "脚本" ? "脚本" : "文档设置",
      kind: settings.length ? "修改" : "未变",
      values: settings,
    });
  if (a.type === "脚本") return result;
  const index = (d: Doc) => new Map(d.shots.map((s, i) => [s.id, { s, i }]));
  const before = index(a),
    after = index(b);
  const commonA = a.shots.filter((s) => after.has(s.id)),
    commonB = b.shots.filter((s) => before.has(s.id));
  const moved = new Set(
    commonB.filter((s, i) => s.id !== commonA[i].id).map((s) => s.id),
  );
  for (const id of new Set([...after.keys(), ...before.keys()])) {
    const old = before.get(id),
      now = after.get(id),
      x = old?.s,
      y = now?.s;
    const values = (Object.keys(labels) as (keyof typeof labels)[]).flatMap(
      (k) => pair(labels[k], x?.[k], y?.[k]),
    );
    if (image(x) !== image(y))
      values.unshift({
        label: "画面",
        left: image(x) ? "原画面" : "",
        right: image(y) ? "新画面" : "",
      });
    if (JSON.stringify(x?.narration) !== JSON.stringify(y?.narration)) {
      const recording = (s?: Shot) => s?.narration
        ? s.narration.duration.toFixed(2) + " 秒 · " + new Date(s.narration.recordedAt).toLocaleString()
        : "未录音";
      values.push({label:"旁白录音",left:recording(x),right:recording(y)});
    }
    const assets = (s?: Shot) =>
      s?.attachments?.map((i) => i.role + " · " + i.key).join("、");
    values.push(...pair("关联素材", assets(x), assets(y)));
    const kind = !old
      ? "新增"
      : !now
        ? "删除"
        : moved.has(id)
          ? values.length
            ? "移动并修改"
            : "移动"
          : values.length
            ? "修改"
            : "未变";
    const pos =
      old && now && old.i !== now.i
        ? old.i + 1 + " → " + (now.i + 1)
        : String((now ?? old)!.i + 1);
    result.push({
      title: "镜头 " + pos + " · " + (y?.title || x?.title || "未命名"),
      kind,
      values,
      leftImage: image(x),
      rightImage: image(y),
    });
  }
  return result;
}
