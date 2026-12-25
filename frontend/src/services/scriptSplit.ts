import { distribute, readingTime } from "../composables/timing";

export type ScriptLine = { voice: string; desc: string };
export type SplitShot = ScriptLine & { title: string; sec: number };

/** 脚本正文指纹：用于判断已拆分镜是否落后于脚本（FNV-1a，非安全用途）。 */
export function scriptHash(body: string, visual: string, dual: boolean) {
  const text = (dual ? "1" : "0") + "\n" + visual + "\n" + body;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/** 按行拆镜：双栏按行配对，跳过双空行；单栏正文作旁白。 */
export function scriptLines(body: string, visual: string, dual: boolean): ScriptLine[] {
  const voice = body.split("\n");
  const desc = dual ? visual.split("\n") : [];
  return Array.from({ length: Math.max(voice.length, desc.length) }, (_, i) => ({
    voice: (voice[i] || "").trim(),
    desc: (desc[i] || "").trim(),
  })).filter((l) => l.voice || l.desc);
}

function titleOf(line: ScriptLine, index: number) {
  const source = line.desc || line.voice;
  const clean = source.replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, 18) : "镜头 " + (index + 1);
}

/**
 * 手动拆镜（本地规则，不调用 AI）：每行一镜，
 * 有目标时长时按旁白朗读量分配并精确合计，无目标时每镜按朗读量估时（至少 2 秒）。
 */
export function splitScript(
  body: string,
  visual: string,
  dual: boolean,
  targetSeconds?: number,
): SplitShot[] {
  const lines = scriptLines(body, visual, dual);
  const weights = lines.map((l) =>
    readingTime({ voice: l.voice, dialogue: "", sub: "" }),
  );
  const allocated =
    targetSeconds && targetSeconds >= lines.length * 0.1
      ? distribute(weights, targetSeconds)
      : [];
  return lines.map((l, i) => ({
    ...l,
    title: titleOf(l, i),
    sec: allocated[i] ?? Math.max(2, Math.round(weights[i] * 10) / 10),
  }));
}
