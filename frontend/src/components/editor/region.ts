import { loadImage, encode } from "./drawing";
export async function patchImage(key: string, result: Blob, area: number[]) {
  const original = await loadImage(key);
  const patch = await createImageBitmap(result);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = original.naturalWidth;
    canvas.height = original.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(original, 0, 0);
    const [l, t, r, b] = area.map((v) => v / 100);
    ctx.beginPath();
    ctx.rect(
      Math.round(l * canvas.width),
      Math.round(t * canvas.height),
      Math.round((1 - l - r) * canvas.width),
      Math.round((1 - t - b) * canvas.height),
    );
    ctx.clip();
    ctx.drawImage(patch, 0, 0, canvas.width, canvas.height);
    return await encode(canvas);
  } finally {
    patch.close();
  }
}

export async function tonePreview(key: string, style: string, area: number[]) {
  const image = await loadImage(key);
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const c = canvas.getContext("2d")!;
  c.drawImage(image, 0, 0, canvas.width, canvas.height);
  const [l, t, r, b] = (area.length ? area : [0, 0, 0, 0]).map((v) => v / 100);
  c.beginPath();
  c.rect(
    l * canvas.width,
    t * canvas.height,
    (1 - l - r) * canvas.width,
    (1 - t - b) * canvas.height,
  );
  c.clip();
  const filters: Record<string, string> = {
    黑白素描: "grayscale(1) contrast(1.6)",
    水彩: "saturate(.7) brightness(1.17) contrast(.87)",
    写实摄影: "contrast(1.13) saturate(.95)",
    电影感: "contrast(1.25) saturate(.73) sepia(.19)",
    动漫插画: "saturate(1.65) contrast(1.12)",
    "3D渲染": "contrast(1.3) brightness(1.09)",
    铅笔分镜: "grayscale(1) contrast(.85) brightness(1.24)",
  };
  c.filter = filters[style] || filters["电影感"];
  c.drawImage(image, 0, 0, canvas.width, canvas.height);
  return encode(canvas);
}
