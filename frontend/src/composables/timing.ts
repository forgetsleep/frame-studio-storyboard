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

export function narration(s: Line) {
  return s.voice?.trim() || s.dialogue?.trim() || caption(s);
}
type FrameLine = Line & { sec: number; narration?: { duration:number } };
export function cues(s: FrameLine) {
  const text = caption(s);
  if (!text) return [];
  const phrases =
    text
      .match(/[^。！？!?\n]+[。！？!?]*|[。！？!?]+/gu)
      ?.map((t) => t.trim())
      .filter(Boolean) || [];
  const lines =
    phrases.length > 1 && s.sec >= phrases.length * 0.65 ? phrases : [text];
  const durations = distribute(
    lines.map((l) => Math.max(1, Array.from(l).length)),
    s.narration ? Math.max(0,Math.min(s.narration.duration,s.sec-0.1)) : s.sec,
  );
  let tick = s.narration ? 10 : 0;
  return lines.map((line, i) => {
    const start = tick;
    tick += Math.round(durations[i] * 100);
    return { line, start, end: tick };
  });
}
export function subtitleAt(s: FrameLine, offset: number) {
  const rows = cues(s);
  return (
    rows.find((r) => r.end > Math.floor(offset * 100 + 1e-6))?.line ??
    rows.at(-1)?.line ??
    ""
  );
}
function srtTime(t: number) {
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return (
    pad(t / 360000) +
    ":" +
    pad((t / 6000) % 60) +
    ":" +
    pad((t / 100) % 60) +
    "," +
    pad(t % 100) +
    "0"
  );
}
export function srt(shots: FrameLine[]) {
  let offset = 0,
    n = 0;
  return shots
    .map((s) => {
      const block = cues(s)
        .map((c) =>
          [
            ++n,
            srtTime(offset + c.start) + " --> " + srtTime(offset + c.end),
            c.line,
            "",
            "",
          ].join("\r\n"),
        )
        .join("");
      offset += Math.round(s.sec * 100);
      return block;
    })
    .join("");
}

// 用裁切后的波形定位静音中点，找不到合适停顿时保留朗读估算。
export function alignVoice(
  shots: FrameLine[],
  t: {
    peaks: number[];
    duration: number;
    start: number;
    trim: number;
    end: number;
  },
) {
  const base = distribute(shots.map(readingTime), t.end - t.trim);
  if (!base.length) return { values: [], hits: 0 };
  const peaks = t.peaks,
    level = Math.max(...peaks) * 0.09;
  const pauses: number[] = [];
  for (let i = 0; i < peaks.length; ) {
    if (peaks[i] > level) {
      i++;
      continue;
    }
    const first = i;
    while (i < peaks.length && peaks[i] <= level) i++;
    const from = (first * t.duration) / peaks.length,
      to = (i * t.duration) / peaks.length;
    if (from > t.trim && to < t.end && to - from >= 0.12)
      pauses.push(Math.round(((from + to) / 2 - t.trim) * 100));
  }
  let edge = 0,
    prev = 0,
    hits = 0;
  const values = base.map((v, i) => {
    edge += Math.round(v * 100);
    let chosen = edge;
    if (i < base.length - 1) {
      const range = Math.min(180, Math.min(v, base[i + 1]) * 40);
      let best = Infinity;
      for (const p of pauses) {
        const distance = Math.abs(p - edge);
        if (distance <= range && distance < best && p - prev >= 10) {
          best = distance;
          chosen = p;
        }
      }
      if (best < Infinity) hits++;
    }
    const seconds =
      (chosen - prev + (i === 0 ? Math.round(t.start * 100) : 0)) / 100;
    prev = chosen;
    return seconds;
  });
  return {
    values: values.some((v) => v < 0.1 || v > 3600) ? [] : values,
    hits,
  };
}
