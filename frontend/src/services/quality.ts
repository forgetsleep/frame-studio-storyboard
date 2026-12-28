import {
  fields,
  id,
  type Doc,
  type Shot,
  type QualityRule as Rule,
  type ReviewConfig,
} from "../service";
import { cell, normalize, putCell } from "./columns";
import { shotData } from "./director";
import { inGroup } from "./cinema";
type Kind = Rule["kind"];
export const builtins: Kind[] = [
  "剧情连续性",
  "角色一致性",
  "镜头合理性",
  "拍摄可行性",
  "台词时长",
];
export const custom: Kind[] = [
  "必填",
  "最大值",
  "最小值",
  "禁止包含",
  "前后相同",
  "语义检查",
];
export const genres = [
  "通用",
  "剧情短片",
  "产品广告",
  "美食教程",
  "旅行记录",
  "自定义",
];
export function rule(
  kind: Kind,
  label: string = kind,
  field = "",
  value = "",
): Rule {
  return {
    id: id(),
    kind,
    label,
    field,
    value,
    enabled: true,
    level: kind === "必填" || kind === "拍摄可行性" ? "警告" : "建议",
  };
}
export function preset(genre: string): ReviewConfig {
  const rules = builtins.map((k) => rule(k));
  if (!["通用", "剧情短片"].includes(genre)) rules[1].enabled = false;
  const extra: Record<string, string> = {
    剧情短片: "检查情绪转折是否有前因，人物知道的信息是否早于事件发生。",
    产品广告:
      "核对产品名称、外观、卖点与演示画面是否一致，不添加素材中没有的功效。",
    美食教程: "核对食材、加工状态和烹饪先后顺序，留意漏步骤和成品突然出现。",
    旅行记录: "检查地点、时间和路线变化是否缺少交代，允许有提示的蒙太奇。",
  };
  if (extra[genre])
    rules.push(rule("语义检查", genre + "专项", "", extra[genre]));
  return { genre, constraints: "", rules };
}
export function fieldList(doc: Doc) {
  return [
    ...Object.entries(fields).map(([key, name]) => ({
      key,
      name,
      type: key === "sec" ? "数字" : "文本",
    })),
    ...(doc.columns ?? []).map((c) => ({
      key: "col:" + c.id,
      name: c.name,
      type: c.kind,
    })),
  ];
}
export function readValue(
  s: Shot,
  doc: Doc,
  script: Doc | undefined,
  key: string,
) {
  if (Object.hasOwn(fields, key))
    return String(s[key as keyof typeof fields] ?? "");
  const c = doc.columns?.find((c) => "col:" + c.id === key);
  if (!c) return;
  if (
    c.directionId &&
    (!script?.directions?.some((d) => d.id === c.directionId) ||
      s.directions?.[c.directionId] === null)
  )
    return;
  return cell(s, c, script);
}
export function validateRule(r: Rule, doc: Doc) {
  if (!r.label.trim() || r.label.length > 60)
    throw Error("请填写 60 字以内的规则名称");
  if (!custom.includes(r.kind)) return;
  if (r.kind !== "语义检查") {
    const f = fieldList(doc).find((f) => f.key === r.field);
    if (!f) throw Error(r.label + "：字段已移除，请重新选择或停用");
    if (
      ["最大值", "最小值"].includes(r.kind) &&
      (f.type !== "数字" || !r.value.trim() || !Number.isFinite(+r.value))
    )
      throw Error("上下限需选择数字字段并填写有效数值");
  }
  if (["禁止包含", "语义检查"].includes(r.kind) && !r.value.trim())
    throw Error("请填写检查条件");
}
export type Issue = {
  shot: string;
  related?: string;
  rule: string;
  level: Rule["level"];
  evidence: string;
  suggestion: string;
  source: "本地" | "AI";
  patch?: { key: string; before: string; after: string };
};
export function patchFor(
  doc: Doc,
  script: Doc | undefined,
  s: Shot,
  key: string,
  value: unknown,
) {
  const before = readValue(s, doc, script, key);
  if (
    before === undefined ||
    s.locked ||
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 1000 ||
    before === value
  )
    return;
  if (
    key === "sec" &&
    (!Number.isFinite(+value) || +value < 0.1 || +value > 3600)
  )
    return;
  const c = doc.columns?.find((c) => "col:" + c.id === key);
  if (c) {
    try {
      normalize(c, value);
    } catch {
      return;
    }
  }
  return { key, before, after: value };
}
export function applyPatch(doc: Doc, script: Doc | undefined, i: Issue) {
  const s = doc.shots.find((s) => s.id === i.shot),
    p = i.patch;
  if (!s || !p || patchFor(doc, script, s, p.key, p.after)?.before !== p.before)
    throw Error("镜头已变化或被锁定，请重新检查");
  const c = doc.columns?.find((c) => "col:" + c.id === p.key);
  if (c) putCell(s, c, p.after);
  else if (p.key === "sec") s.sec = +p.after;
  else s[p.key as Exclude<keyof typeof fields, "sec">] = p.after;
}
export function localCheck(
  doc: Doc,
  script: Doc | undefined,
  config: ReviewConfig,
  ids: Set<string>,
) {
  const issues: Issue[] = [],
    notes = new Set<string>();
  const lines = (script?.body ?? "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const names = fieldList(doc);
  const plan = doc.columns?.find((c) => c.purpose === "shootingPlan");
  for (const r of config.rules.filter((x) => x.enabled)) {
    validateRule(r, doc);
    if (r.kind === "语义检查") {
      notes.add(r.label + "：需使用模型");
      continue;
    }
    let assessed = 0;
    const actors = new Map<string, { s: Shot; v: string }>();
    let previousLine = -1,
      previousShot: Shot | undefined;
    for (const [idx, s] of doc.shots.entries()) {
      const prev = doc.shots[idx - 1];
      const report = (
        evidence: string,
        suggestion: string,
        related?: Shot,
        key = "",
        after = "",
      ) => {
        if (ids.has(s.id))
          issues.push({
            shot: s.id,
            rule: r.id,
            level: r.level,
            source: "本地",
            evidence,
            suggestion,
            related: related?.id,
            patch: key ? patchFor(doc, script, s, key, after) : undefined,
          });
      };
      const relevant = ids.has(s.id);
      if (r.kind === "剧情连续性") {
        const text = s.voice.trim();
        const n = text ? lines.indexOf(text) : -1;
        if (n < 0 || lines.lastIndexOf(text) !== n) continue;
        if (previousLine >= 0 && relevant) {
          assessed++;
          if (n < previousLine)
            report(
              "旁白从脚本第 " +
                (previousLine + 1) +
                " 段回到第 " +
                (n + 1) +
                " 段。",
              "若非倒叙，请按脚本顺序调整镜头；有意回忆时加上时间提示。",
              previousShot,
            );
        }
        previousLine = n;
        previousShot = s;
      } else if (r.kind === "角色一致性") {
        const actor =
          s.cast.trim() ||
          names
            .filter((f) => /^(角色名|人物|出镜人物|演员)$/.test(f.name))
            .map((f) => readValue(s, doc, script, f.key)?.trim())
            .find(Boolean);
        if (!actor) continue;
        for (const f of names.filter((f) =>
          /服装|衣着|造型|发型|发色/.test(f.name),
        )) {
          const v = readValue(s, doc, script, f.key)?.trim();
          if (!v) continue;
          const k = actor + "|" + f.key,
            last = actors.get(k);
          if (last && relevant) {
            assessed++;
            if (v !== last.v)
              report(
                actor +
                  "的" +
                  f.name +
                  "由「" +
                  last.v +
                  "」变为「" +
                  v +
                  "」。",
                "若为同一时段，沿用上一造型；否则注明换装或时间跨度。",
                last.s,
                f.key,
                last.v,
              );
          }
          actors.set(k, { s, v });
        }
      } else if (!relevant) continue;
      else if (r.kind === "台词时长") {
        const count = [s.dialogue, s.voice].map(
          (t) => (t.match(/[\u3400-\u9fff]/g) ?? []).length,
        );
        const need = Math.ceil((Math.max(...count) / 4) * 10) / 10;
        if (!need) continue;
        assessed++;
        if (need > s.sec)
          report(
            "按每秒 4 个汉字粗估，较长一段需 " +
              need +
              " 秒，当前 " +
              s.sec +
              " 秒。",
            "试读确认，缩短台词或把镜头延长到约 " + need + " 秒。",
            undefined,
            "sec",
            String(need),
          );
      } else if (r.kind === "镜头合理性") {
        if (!s.camera && !s.size) continue;
        assessed++;
        if (
          s.sec < 2 &&
          ["环绕", "希区柯克变焦", "焦点转移"].includes(s.camera)
        )
          report(
            s.sec + " 秒内执行" + s.camera + "可能过快。",
            "先试拍，保留起止构图；可改用固定机位突出动作。",
            undefined,
            "camera",
            "固定",
          );
        const header = plan ? cell(s, plan).split("\n")[0].split(" · ") : [];
        for (const key of ["camera", "size"] as const) {
          const rec = inGroup(key === "camera" ? "运镜" : "景别").find((l) =>
            header.includes(l.name),
          );
          if (rec && s[key] && rec.name !== s[key])
            report(
              fields[key] +
                "为「" +
                s[key] +
                "」，导演方案为「" +
                rec.name +
                "」。",
              "确认采用哪个版本，按导演方案可改为" + rec.name + "。",
              undefined,
              key,
              rec.name,
            );
        }
      } else if (r.kind === "拍摄可行性") {
        const data = shotData(doc, script, s, idx + 1);
        const conditions = [
          config.constraints,
          ...[...data.settings, ...data.cells]
            .filter((f) => /器材|设备|限制|人员|预算/.test(f.name))
            .map((f) => f.value),
          plan
            ? cell(s, plan)
                .split("\n")
                .find((t) => t.startsWith("条件："))
            : "",
        ].join(" ");
        const text = [
          s.desc,
          s.camera,
          plan
            ? cell(s, plan)
                .split("\n")
                .filter((t) => /^(机位|动作)：/.test(t))
                .join("")
            : "",
        ].join(" ");
        if (
          !/固定机位|禁止运镜|不能移动|仅手机|只有手机|仅用手机|无无人机|不允许航拍|禁止航拍/.test(
            conditions,
          )
        )
          continue;
        assessed++;
        if (
          /固定机位|禁止运镜|不能移动/.test(conditions) &&
          ["推镜", "拉镜", "移镜", "跟拍", "环绕", "希区柯克变焦"].includes(
            s.camera,
          )
        )
          report(
            "要求固定机位，当前运镜为" + s.camera + "。",
            "架稳相机，让主体在画面内移动，或使用两段固定构图剪接。",
            undefined,
            "camera",
            "固定",
          );
        if (
          /仅手机|只有手机|仅用手机|无无人机|不允许航拍|禁止航拍/.test(
            conditions,
          ) &&
          /航拍|无人机/.test(
            text.replace(/(?:不使用|不用|无需|禁止)(?:无人机|航拍)/g, ""),
          )
        )
          report(
            "设备限制与航拍要求可能冲突。",
            "改用地面固定广角交代环境，补充近景细节，更新导演方案。",
          );
      } else {
        const v = readValue(s, doc, script, r.field);
        if (v === undefined) continue;
        const name = names.find((f) => f.key === r.field)!.name;
        if (r.kind !== "必填" && !v.trim()) continue;
        if (r.kind === "前后相同") {
          if (!prev) continue;
          const old = readValue(prev, doc, script, r.field);
          if (!old?.trim()) continue;
          assessed++;
          if (v !== old)
            report(
              name + "从「" + old + "」变为「" + v + "」。",
              "核对变化原因，或沿用前镜值。",
              prev,
              r.field,
              old,
            );
        } else {
          assessed++;
          if (r.kind === "必填" && !v.trim())
            report(name + "为空。", "补充" + name + "，如不适用可关闭此规则。");
          if (r.kind === "禁止包含" && v.includes(r.value.trim()))
            report(
              name + "包含「" + r.value + "」。",
              "调整" + name + "，去掉或替换受限内容。",
            );
          if (
            (r.kind === "最大值" && +v > +r.value) ||
            (r.kind === "最小值" && +v < +r.value)
          )
            report(
              name + "为 " + v + "，规则" + r.kind + "为 " + r.value + "。",
              "核实后将" + name + "调整到允许范围。",
              undefined,
              r.field,
              String(+r.value),
            );
        }
      }
    }
    if (!assessed) notes.add(r.label + "：缺少可比较的资料或不适用");
  }
  return { issues, notes: [...notes] };
}
