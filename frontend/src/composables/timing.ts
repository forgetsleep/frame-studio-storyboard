// 以百分之一秒为刻度。滚动剪辑仅移动相邻镜头间的切点。
export function adjustDuration(
  left: number,
  right: number | undefined,
  delta: number,
) {
  const a = Math.round(left * 100),
    b = right == null ? null : Math.round(right * 100);
  const lo = Math.max(10 - a, b == null ? -Infinity : b - 360000);
  const hi = Math.min(360000 - a, b == null ? Infinity : b - 10);
  const shift = Math.min(hi, Math.max(lo, Math.round(delta * 100)));
  return {
    left: (a + shift) / 100,
    right: b == null ? undefined : (b - shift) / 100,
  };
}

type Line = { voice: string; dialogue: string; sub: string };
export function caption(s: Line) {
  return s.sub?.trim() || s.voice?.trim() || s.dialogue?.trim() || "";
}
export function readingTime(s: Line) {
  const text = s.voice?.trim() || s.dialogue?.trim() || caption(s);
  const units = text.match(/[a-z0-9]+|[^\s\p{P}]/giu) ?? [];
  return text
    ? Math.max(
        2,
        0.6 +
          units.reduce((n, u) => n + (/^[a-z0-9]/i.test(u) ? 0.4 : 0.25), 0),
      )
    : 3;
}
// 用整数百分秒分配，保留每镜最少 0.1 秒，误差不累积到片尾。
export function distribute(weights: number[], seconds: number) {
  let remaining = Math.round(seconds * 100);
  if (
    !weights.length ||
    !Number.isFinite(remaining) ||
    remaining < 10 * weights.length ||
    remaining > 360000 * weights.length
  )
    return [];
  const result = weights.map(() => 10);
  remaining -= weights.length * 10;
  let ids = weights.map((_, i) => i);
  while (remaining && ids.length) {
    const sum = ids.reduce((v, i) => v + weights[i], 0);
    const budget = remaining;
    const ranked = ids
      .map((i) => {
        const ideal = (budget * weights[i]) / sum;
        const add = Math.min(360000 - result[i], Math.floor(ideal));
        result[i] += add;
        remaining -= add;
        return { i, fraction: ideal - Math.floor(ideal) };
      })
      .sort((a, b) => b.fraction - a.fraction);
    for (const { i } of ranked)
      if (remaining && result[i] < 360000) {
        result[i]++;
        remaining--;
      }
    ids = ids.filter((i) => result[i] < 360000);
  }
  return result.map((v) => v / 100);
}
