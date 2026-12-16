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
