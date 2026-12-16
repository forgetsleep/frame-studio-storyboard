import { read } from "../../storage/media";
export const layer = (kind: string, x: number, y: number) => ({
  kind,
  x,
  y,
  w: 1,
  h: 1,
  angle: 0,
  scale: 1,
  flipX: 1,
  flipY: 1,
  color: "#ef623e",
  line: 6,
  text: "",
  key: "",
  points: [] as number[][],
  crop: [0, 0, 0, 0],
});
export type Layer = ReturnType<typeof layer>;
export type Scene = { width: number; height: number; layers: Layer[] };
export async function loadImage(key: string) {
  const file = await read(key);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (file.type.includes("svg")) {
      const svg = new DOMParser().parseFromString(
        await file.text(),
        "image/svg+xml",
      ).documentElement;
      const box = svg
        .getAttribute("viewBox")
        ?.trim()
        .split(/[,\s]+/)
        .map(Number);
      if (box?.length === 4 && box[2] > 0 && box[3] > 0) {
        const scale = Math.min(1, 4096 / Math.max(box[2], box[3]));
        img.width = Math.round(box[2] * scale);
        img.height = Math.round(box[3] * scale);
      }
    }
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function fit(l: Layer, img: HTMLImageElement, s: Scene) {
  const ratio = Math.min(s.width / img.width, s.height / img.height);
  Object.assign(l, {
    w: img.width * ratio,
    h: img.height * ratio,
    x: s.width / 2,
    y: s.height / 2,
    angle: 0,
    scale: 1,
    crop: [0, 0, 0, 0],
  });
}
export function hit(l: Layer, x: number, y: number) {
  // 逆变换到对象局部坐标，旋转、翻转后仍可选中。
  const a = (l.angle * Math.PI) / 180,
    dx = x - l.x,
    dy = y - l.y;
  const u = ((dx * Math.cos(a) + dy * Math.sin(a)) * l.flipX) / l.scale;
  const v = ((-dx * Math.sin(a) + dy * Math.cos(a)) * l.flipY) / l.scale;
  return (
    Math.abs(u) < Math.abs(l.w) / 2 + 8 && Math.abs(v) < Math.abs(l.h) / 2 + 8
  );
}
export function render(
  canvas: HTMLCanvasElement,
  s: Scene,
  images: Map<string, HTMLImageElement>,
  selected?: Layer,
) {
  const c = canvas.getContext("2d")!;
  canvas.width = s.width;
  canvas.height = s.height;
  c.fillStyle = "white";
  c.fillRect(0, 0, s.width, s.height);
  for (const l of s.layers) {
    c.save();
    c.translate(l.x, l.y);
    c.rotate((l.angle * Math.PI) / 180);
    c.scale(l.scale * l.flipX, l.scale * l.flipY);
    const { w, h } = l,
      x = -w / 2,
      y = -h / 2;
    c.strokeStyle = c.fillStyle = l.color;
    c.lineWidth = l.line;
    c.lineJoin = c.lineCap = "round";
    c.beginPath();
    if (l.key) {
      const img = images.get(l.key);
      const [left, top, right, bottom] = l.crop.map((n) => n / 100);
      c.save();
      c.rect(
        x + w * left,
        y + h * top,
        w * (1 - left - right),
        h * (1 - top - bottom),
      );
      c.clip();
      if (img) c.drawImage(img, x, y, w, h);
      c.restore();
      c.beginPath();
    } else if (l.kind === "文字") {
      c.font = "bold " + h + "px sans-serif";
      c.textBaseline = "middle";
      c.textAlign = "center";
      c.fillText(l.text, 0, 0);
    } else if (l.kind === "矩形") c.rect(x, y, w, h);
    else if (l.kind === "圆形")
      c.ellipse(0, 0, Math.abs(w / 2), Math.abs(h / 2), 0, 0, 2 * Math.PI);
    else if (l.kind === "箭头") {
      c.moveTo(x, y);
      c.lineTo(-x, -y);
      for (const sign of [-1, 1]) {
        const a = Math.atan2(h, w) + sign * 0.55;
        c.moveTo(-x, -y);
        c.lineTo(-x - 4 * l.line * Math.cos(a), -y - 4 * l.line * Math.sin(a));
      }
    } else for (const [u, v] of l.points) c.lineTo(u, v);
    c.stroke();
    if (l === selected) {
      c.setLineDash([8, 6]);
      c.lineWidth = 2 / l.scale;
      c.strokeStyle = "#376cec";
      c.strokeRect(x, y, w, h);
    }
    c.restore();
  }
}
export function encode(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(Error("无法合成画面")))),
  );
}
