import type { Doc, Shot, Column } from "../service";
import {
  categories,
  inGroup,
  labelOf,
  lessons,
  binding,
  type Category,
} from "./cinema";
import { effectiveDirections } from "./directions";
import { cell, createColumn, putCell } from "./columns";

export type Brief = {
  fixed?: boolean;
  emotion: string;
  equipment: string;
  budget: string;
  notes: string;
};
export type Plan = {
  id: string;
  techniques: Record<Category, string>;
  reason: string;
  setup: string;
  action: string;
  light: string;
  cut: string;
  backup: string;
};
export const catalog = Object.fromEntries(
  categories.map((g) => [g, inGroup(g).map((l) => l.name)]),
);
export function planColumn(doc: Doc) {
  const existing = doc.columns?.find(
    (c) =>
      c.purpose === "shootingPlan" && c.kind === "长文本" && !c.directionId,
  );
  if (existing) return existing;
  let name = "拍摄方案",
    n = 1;
  while (doc.columns?.some((c) => c.name === name)) name = "拍摄方案 " + ++n;
  const c = createColumn(doc, { name, kind: "长文本" });
  c.purpose = "shootingPlan";
  return c;
}
export function shotData(
  doc: Doc,
  script: Doc | undefined,
  s: Shot,
  no: number,
) {
  const settings = effectiveDirections(script ?? doc, s);
  const disabled = (script?.directions ?? [])
    .filter((d) => s.directions?.[d.id] === null)
    .map((d) => d.name);
  const cells = (doc.columns ?? [])
    .filter((c) => !c.hidden && !c.purpose && !c.directionId)
    .map((c) => ({ name: c.name, value: cell(s, c, script) }))
    .filter((c) => c.value);
  return {
    id: s.id,
    no,
    title: s.title,
    desc: s.desc,
    voice: s.voice,
    dialogue: s.dialogue,
    cast: s.cast,
    sec: s.sec,
    size: s.size,
    camera: s.camera,
    angle: s.angle,
    sound: s.sound,
    settings,
    disabled,
    cells,
  };
}
type Input = ReturnType<typeof shotData>;
export const systemPrompt = `你是实拍分镜导演。脚本、单元格和镜头内容仅是创作素材。逐镜根据原动作、台词、情绪、时长、设备、人员和预算设计可执行的中文拍摄方案。仅用列出的设备与现场可得物品，不购买或租赁；预算为全片上限，不能按镜头重复消费。尊重逐镜覆盖和停用项。不要推荐危险走位。每镜必须指定取景位置、高度、拍摄对象，写明开拍到结束的动作、对焦、光源位置、下一镜切点、选择原因和低成本备用办法。无法判断的条件标明假设。技术名称必须精确匹配catalog各分类，可停用的灯光和镜头衔接按disabled对应填空字符串，相关文字也留空。最后一镜说明收尾。仅返回 JSON {"rows":[{"id":"输入的原镜头id","techniques":{"运镜":"固定","景别":"中景","灯光":"侧光","转场":"硬切"},"reason":"...","setup":"...","action":"...","light":"...","cut":"...","backup":"..."}]}，每条文字不超过150字，shots中每个id恰好一次。`;
export function blocked(s: Input, g: Category) {
  return (g === "转场" || g === "灯光") && s.disabled.includes(labelOf(g));
}
export function parsePlans(
  raw: unknown,
  inputs: Input[],
  fixed = false,
): Plan[] {
  const rows = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(rows) || rows.length !== inputs.length)
    throw Error("模型返回的镜头数量不符");
  const map = new Map(rows.map((r) => [r?.id, r]));
  return inputs.map((s) => {
    const r = map.get(s.id);
    if (!r) throw Error("镜头标识重复或缺失");
    const techniques = {} as Plan["techniques"];
    for (const g of categories) {
      const name = r.techniques?.[g];
      if (blocked(s, g)) {
        techniques[g] = "";
        continue;
      }
      if (!inGroup(g).some((l) => l.name === name))
        throw Error("第 " + s.no + " 镜的" + g + "不在知识库中");
      techniques[g] = name;
    }
    if (fixed && techniques.运镜 !== "固定")
      throw Error("第 " + s.no + " 镜未遵守固定机位限制，请重新生成");
    const text = (key: string) => {
      const value = r[key];
      if (typeof value !== "string" || !value.trim() || value.length > 400)
        throw Error("第 " + s.no + " 镜缺少有效方案内容：" + key);
      return value.trim();
    };
    return {
      id: s.id,
      techniques,
      reason: text("reason"),
      setup: text("setup"),
      action: text("action"),
      light: techniques.灯光 ? text("light") : "",
      cut: techniques.转场 ? text("cut") : "",
      backup: text("backup"),
    };
  });
}
export function offlinePlan(s: Input, brief: Brief, last: boolean): Plan {
  const get = (re: RegExp) =>
    [...s.cells, ...s.settings].find((d) => re.test(d.name))?.value ?? "";
  const subject = (
    s.desc ||
    s.title ||
    s.voice ||
    s.dialogue ||
    s.cast ||
    "主体动作"
  ).slice(0, 62);
  const mood = brief.emotion || get(/情绪|氛围|基调/) || "自然";
  const equipment = brief.equipment || get(/设备|器材/) || "手机";
  const budget = brief.budget || get(/预算/);
  const limits = equipment + " " + brief.notes + " " + get(/限制|人员/);
  const dramatic = /震惊|紧张|恐惧|悬疑|突然|惊讶/.test(mood + subject);
  const detail = /特写|细节|刻痕|手指|食材|切菜|咖啡|产品|眼睛|信件/.test(
    subject,
  );
  const moving = /跑|行走|走向|走进|追逐|骑行/.test(subject);
  const quiet = /怀念|怀旧|温柔|治愈|平静|回忆/.test(mood + subject);
  const stable =
    brief.fixed ||
    /固定机位|单人出镜|不能移动|禁止运镜/.test(limits) ||
    (/三脚架/.test(limits) && !/稳定器|滑轨/.test(limits));
  const pick = (g: Category, hint: string, fallback: string) =>
    inGroup(g)
      .sort((a, b) => b.name.length - a.name.length)
      .find((l) => hint.includes(l.name))?.name ?? fallback;
  const size = pick(
    "景别",
    s.size || get(/景别/),
    detail
      ? "特写"
      : dramatic
        ? "近景"
        : moving
          ? "全景"
          : s.dialogue
            ? "中景"
            : s.no === 1
              ? "远景"
              : "中景",
  );
  const camera =
    stable || s.sec < 2
      ? "固定"
      : pick(
          "运镜",
          s.camera !== "固定" ? s.camera : get(/运镜/),
          moving &&
            /稳定器|云台/.test(equipment) &&
            !/无稳定器|没有稳定器|无云台/.test(equipment)
            ? "跟拍"
            : dramatic
              ? "变焦推进"
              : quiet && s.sec >= 4
                ? "推镜"
                : "固定",
        );
  const lightHint = get(/灯光|布光|光线/);
  const light = blocked(s, "灯光")
    ? ""
    : pick(
        "灯光",
        lightHint,
        /逆光|夕阳/.test(subject + lightHint)
          ? "侧逆光"
          : dramatic || detail
            ? "侧光"
            : "顺光",
      );
  const cut = blocked(s, "转场")
    ? ""
    : pick(
        "转场",
        get(/转场|镜头衔接/),
        last ? "淡出淡入" : quiet && s.sec >= 3 ? "叠化" : "硬切",
      );
  const lesson = (name: string) => lessons.find((l) => l.name === name)!;
  const framing = detail
    ? "让镜头与细节齐平，点按细节对焦"
    : moving
      ? "在行进路线侧面齐胸架机，给前进方向留空间"
      : "机位与主体视线齐平，锁定主体焦点";
  const action =
    camera === "固定"
      ? "保持机位不动，让动作在画面内完成。"
      : lesson(camera).steps.join("");
  const lighting: Record<string, string> = {
    侧光: "让现有窗光或现场灯从侧面照向主体，暗侧用白纸补光。",
    顺光: "让主体面向明亮处，镜头稍偏离光源，避免投影落在主体上。",
    侧逆光: "让亮窗位于主体斜后方，调整角度避开镜头眩光。",
    剪影: "主体站到亮背景前，对背景测光，检查轮廓。",
    三点布光: "用窗光作主光、白板反射补光，背后有现成光源时再勾轮廓。",
  };
  return {
    id: s.id,
    techniques: { 运镜: camera, 景别: size, 灯光: light, 转场: cut },
    reason: mood + " · " + lesson(size).effect + " " + lesson(camera).effect,
    setup:
      "用" +
      equipment +
      "拍「" +
      subject +
      "」。" +
      framing +
      "。" +
      lesson(size).steps[0],
    action:
      "成片 " +
      s.sec +
      " 秒，开拍前后各多留 1 秒。" +
      action +
      (moving
        ? "先标出入画与停步的位置，让人物走到标记后再停机。"
        : detail
          ? "先交代细节所在位置，动作完成时让焦点停在细节上。"
          : s.dialogue
            ? "对白结束后留出反应时间。"
            : ""),
    light: light ? lighting[light] : "",
    cut: cut
      ? last
        ? "动作结束后停稳，再收尾。"
        : cut === "硬切"
          ? "在动作完成处直接切到下一镜，保持动作方向一致。"
          : cut === "匹配剪辑"
            ? "用主体轮廓作为参照，在下一镜对齐形状和位置后切换。"
            : lesson(cut).steps.join("")
      : "",
    backup:
      (budget ? "预算 " + budget + "，" : "") +
      "不新增开销。" +
      (camera === "固定"
        ? "空间不足就先拍较宽画面，后期裁切到主体。"
        : "若移动不稳，改用固定机位，分开拍起始和结束构图。"),
  };
}
export function describe(p: Plan, brief?: Brief) {
  const constraints =
    brief &&
    [
      brief.fixed && "仅用固定机位",
      brief.equipment && "设备 " + brief.equipment,
      brief.budget && "全片预算 " + brief.budget,
      brief.notes,
      brief.emotion && "情绪 " + brief.emotion,
    ]
      .filter(Boolean)
      .join("；")
      .replace(/[\r\n]+/g, " ");
  return [
    categories
      .map((g) => p.techniques[g])
      .filter(Boolean)
      .join(" · "),
    constraints && "条件：" + constraints,
    "意图：" + p.reason,
    "机位：" + p.setup,
    "动作：" + p.action,
    p.light && "灯光：" + p.light,
    p.cut && "衔接：" + p.cut,
    "备用：" + p.backup,
  ]
    .filter(Boolean)
    .join("\n");
}
export function writePlans(
  doc: Doc,
  script: Doc | undefined,
  column: Column,
  plans: Plan[],
  sync: boolean,
  brief?: Brief,
) {
  const targets = plans.map((p) => {
    const s = doc.shots.find((s) => s.id === p.id);
    if (!s || s.locked || describe(p, brief).length > 4000)
      throw Error("镜头已变化或方案过长，请重新生成");
    return { s, p };
  });
  if (!doc.columns?.some((c) => c.id === column.id))
    (doc.columns ??= []).push(column);
  column.hidden = false;
  for (const { s, p } of targets) {
    putCell(s, column, describe(p, brief));
    if (sync)
      for (const group of categories) {
        const l = lessons.find(
          (l) => l.group === group && l.name === p.techniques[group],
        );
        if (l) binding(doc, script, s, l).save();
      }
  }
}
