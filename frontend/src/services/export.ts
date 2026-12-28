import { zipSync, strToU8 } from "fflate";
import { download } from "../storage/media";
import { type Doc, type Shot, fields } from "../service";
import { encode, loadImage } from "../components/editor/drawing";
import { cell } from "./columns";
export function csv(doc: Doc, script?:Doc) {
  const columns = doc.columns ?? [];
  const quote = (v: string | number) =>
    '"' +
    String(v)
      .replace(/^[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  return (
    "\ufeff" +
    [
      ["镜号", ...doc.order.map((k) => fields[k]), "运镜", "提示词", ...columns.map(c=>c.name)],
      ...doc.shots.map((s, i) => [
        i + 1,
        ...doc.order.map((k) => s[k]),
        s.camera,
        s.prompt,
        ...columns.map(c=>cell(s,c,script)),
      ]),
    ]
      .map((row) => row.map(quote).join(","))
      .join("\r\n")
  );
}
async function frame(s: Shot) {
  const canvas = document.createElement("canvas"),
    c = canvas.getContext("2d")!;
  const img = s.images[s.rev] ? await loadImage(s.images[s.rev]) : null;
  canvas.width = img?.width || 1280;
  canvas.height = img?.height || 720;
  if (img) c.drawImage(img, 0, 0, canvas.width, canvas.height);
  else {
    c.fillStyle = "#eee";
    c.fillRect(0, 0, 1280, 720);
    c.fillStyle = "#444";
    c.font = "40px sans-serif";
    c.fillText(s.title || "尚无画面", 60, 360);
  }
  return canvas;
}
export async function pictures(doc: Doc, all: boolean) {
  const files: Record<string, Uint8Array> = {};
  for (const [i, s] of doc.shots.entries()) {
    if (!all && s.id !== doc.selected) continue;
    const b = await encode(await frame(s)),
      name = String(i + 1).padStart(3, "0") + ".png";
    if (!all) return download(b, name);
    files[name] = new Uint8Array(await b.arrayBuffer());
  }
  download(new Blob([zipSync(files, { level: 0 }).slice()]), doc.name + ".zip");
}
// 将浏览器已排版的中文页面作为 JPEG 嵌入 PDF，避免依赖阅读器的中文字体。
export function pdf(pages: Uint8Array[]) {
  const chunks: Uint8Array[] = [],
    offsets = [0];
  let length = 0;
  function write(value: string | Uint8Array) {
    const bytes = typeof value === "string" ? strToU8(value) : value;
    chunks.push(bytes);
    length += bytes.length;
  }
  function object(body: string, data?: Uint8Array) {
    offsets.push(length);
    write(
      offsets.length -
        1 +
        " 0 obj\n<< " +
        body +
        (data ? " /Length " + data.length : "") +
        " >>\n",
    );
    if (data) {
      write("stream\n");
      write(data);
      write("\nendstream\n");
    }
    write("endobj\n");
  }
  write("%PDF-1.4\n");
  object("/Type /Catalog /Pages 2 0 R");
  object(
    "/Type /Pages /Count " +
      pages.length +
      " /Kids [" +
      pages.map((_, i) => 3 + i * 3 + " 0 R").join(" ") +
      "]",
  );
  pages.forEach((page, i) => {
    const n = i * 3 + 3;
    object(
      "/Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Picture " +
        (n + 1) +
        " 0 R >> >> /Contents " +
        (n + 2) +
        " 0 R",
    );
    object(
      "/Type /XObject /Subtype /Image /Width 1190 /Height 1684 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",
      page,
    );
    object("", strToU8("q 595 0 0 842 0 0 cm /Picture Do Q"));
  });
  const start = length;
  write("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  for (const off of offsets.slice(1))
    write(String(off).padStart(10, "0") + " 00000 n \n");
  write(
    "trailer\n<< /Size " +
      offsets.length +
      " /Root 1 0 R >>\nstartxref\n" +
      start +
      "\n%%EOF",
  );
  return new Blob(
    chunks.map((b) => b.slice()),
    { type: "application/pdf" },
  );
}
export async function storyboard(doc: Doc, name: string) {
  const pages: Uint8Array[] = [],
    canvas = document.createElement("canvas");
  canvas.width = 1190;
  canvas.height = 1684;
  const c = canvas.getContext("2d")!;
  function page() {
    c.fillStyle = "white";
    c.fillRect(0, 0, 1190, 1684);
    c.fillStyle = "#202128";
    c.font = "bold 34px sans-serif";
    c.fillText(name + " / " + doc.name, 68, 86, 900);
    c.fillText("v" + doc.version, 1010, 86);
    c.font = "24px sans-serif";
    c.fillText("分镜脚本    /    " + (pages.length + 1), 68, 1624);
  }
  function flush() {
    pages.push(
      Uint8Array.from(
        atob(canvas.toDataURL("image/jpeg", 0.94).split(",")[1]),
        (ch) => ch.charCodeAt(0),
      ),
    );
  }
  let y = 145;
  page();
  for (const [i, s] of doc.shots.entries()) {
    const image = await frame(s),
      scale = Math.min(460 / image.width, 259 / image.height);
    c.font = "25px sans-serif";
    const lines: string[] = [];
    for (const part of (
      "画面　" +
      (s.desc || s.title) +
      "\n台词　" +
      s.voice
    ).split("\n")) {
      let line = "";
      for (const ch of part) {
        if (c.measureText(line + ch).width > 540) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
      lines.push(line);
    }
    do {
      if (y + 310 > 1570) {
        flush();
        page();
        y = 145;
      }
      c.fillStyle = "#efefec";
      c.fillRect(68, y, 1050, 2);
      c.drawImage(image, 68, y + 24, image.width * scale, image.height * scale);
      c.fillStyle = "#242423";
      c.font = "bold 26px sans-serif";
      c.fillText(
        "镜头 " + (i + 1) + "    " + s.size + "    " + s.sec + " 秒",
        565,
        y + 52,
        530,
      );
      c.font = "25px sans-serif";
      lines
        .splice(0, 6)
        .forEach((line, j) => c.fillText(line, 565, y + 95 + 36 * j));
      y += 346;
    } while (lines.length);
  }
  flush();
  download(pdf(pages), doc.name + ".pdf");
}
