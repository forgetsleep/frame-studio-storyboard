import { build } from "esbuild";
import assert from "node:assert/strict";
import { zipSync, unzipSync } from "fflate";
// 测试替身仅提供临时文件表和快照表，导出与恢复使用生产实现。
const files = new Map(),
  history = new Map();
globalThis.localStorage = {
  getItem: () => null,
  setItem: (k, v) => JSON.parse(v),
};
globalThis.indexedDB = {
  open(name) {
    const table = name === "frame-media" ? files : history;
    const req = {
      result: {
        close() {},
        transaction() {
          const store = {
            get(key) {
              let r = { result: table.get(key) };
              queueMicrotask(() => r.onsuccess());
              return r;
            },
            put(v, k) {
              table.set(k, v);
              queueMicrotask(() => tx.oncomplete());
            },
            add(v) {
              let r = {};
              table.set(v.data.id + v.data.version, v);
              queueMicrotask(() => {
                r.onsuccess();
                tx.oncomplete();
              });
              return r;
            },
            index() {
              return {
                getAll(k) {
                  queueMicrotask(() => tx.oncomplete());
                  return {
                    result: [...table.values()].filter((h) => h.data.id === k),
                  };
                },
              };
            },
          };
          const tx = { objectStore: () => store };
          return tx;
        },
      },
    };
    queueMicrotask(() => req.onsuccess());
    return req;
  },
};
const out = await build({
  stdin: {
    contents: [
      "service",
      "history",
      "services/export",
      "services/backup",
      "services/suggestions",
      "services/scriptSplit",
      "storage/media",
      "components/editor/drawing",
    ]
      .map((s) => "export * from './src/" + s + "'")
      .join(";"),
    resolveDir: process.cwd(),
  },
  define: { "import.meta.env": JSON.stringify({ VITE_DATA_MODE: "demo" }) },
  platform: "node",
  write: false,
  bundle: true,
  format: "cjs",
});
const m = {};
const { createRequire } = await import("node:module");
new Function("module", "require", out.outputFiles[0].text)(
  m,
  createRequire(import.meta.url),
);
const {
  initial,
  candidates,
  put,
  read,
  metadata,
  collect,
  bundle,
  restore,
  unpack,
  archive,
  versions,
  pdf,
  csv,
  hit,
  layer,
  splitScript,
  scriptHash,
} = m.exports;
// 9C 脚本拆镜：双栏配对跳空行、目标时长精确合计、指纹随正文变化。
const split = splitScript("第一句旁白\n\n第二句更长一些的旁白内容", "海边日出\n\n列车进站", true, 30);
assert.equal(split.length, 2);
assert.equal(split[0].desc, "海边日出");
assert.equal(split[1].voice, "第二句更长一些的旁白内容");
assert.equal(Math.round(split.reduce((n, s) => n + s.sec, 0) * 100), 3000);
assert.ok(split[1].sec > split[0].sec);
assert.equal(splitScript("", "", false).length, 0);
assert.equal(splitScript("只有旁白", "", false)[0].title, "只有旁白");
assert.notEqual(scriptHash("a", "", false), scriptHash("b", "", false));
assert.equal(scriptHash("a", "", false), scriptHash("a", "", false));
console.log("PASS script split preview allocation and hash");
const state = initial(),
  board = state.docs[1];
const tempo = candidates(board, [], 8, "压缩到17秒", 0);
assert.equal(
  Math.round(tempo.reduce((a, c) => a + Number(c.after), 0) * 100),
  1700,
);
assert.equal(
  candidates(board, [board.selected], 5, "航拍远景", 0)[0].after,
  "远景",
);
assert.equal(candidates(state.docs[0], [], 2, "", 0).length, 11);
assert.equal(board.shots[0].size, "大远景");
const l = Object.assign(layer("矩形", 0, 0), { w: 100, h: 10, angle: 90 });
assert(hit(l, 0, 40));
assert(!hit(l, 40, 0));
board.shots[0].title = '测试,"换行\n"';
assert(csv(board).includes('测试,""换行\n""'));
const data = await pdf([new Uint8Array([1, 2]), new Uint8Array([2])]).text();
assert(data.includes("/Count 2"));
assert(
  data.slice(+data.split("startxref\n")[1].split("\n")[0]).startsWith("xref"),
);
const original = await put(new Blob(["original"], { type: "image/png" })),
  preview = await put(new Blob(["preview"], { type: "image/png" })),
  audio = await put(new Blob(["music"], { type: "audio/wav" }));
state.catalog[original] = metadata("主角", "image/png");
state.assets.push(original);
state.scenes[preview] = await put(
  new Blob([
    JSON.stringify({
      width: 1280,
      height: 720,
      layers: [{ ...layer("图片", 0, 0), key: original }],
    }),
  ]),
);
state.sources[preview] = [original];
for (const s of board.shots) s.images = [preview];
board.tracks = [
  {
    key: audio,
    start: 0,
    trim: 0,
    end: 2,
    duration: 2,
    volume: 80,
    fadeIn: 0,
    fadeOut: 0,
    peaks: [20, 80],
  },
];
await archive(board, "导入前测试", () => {});
board.version++;
const bytes = new Uint8Array(
  await (await bundle(await collect(state, "coast"))).arrayBuffer(),
);
const unpacked = unzipSync(bytes);
delete unpacked["files/0"];
assert.throws(() => unpack(zipSync(unpacked)), /缺少素材/);
const imported = await restore(bytes, state);
assert.notEqual(imported, "coast");
const doc = state.docs.find((d) => d.parent === imported && d.type === "分镜");
assert.notEqual(doc.id, "summer");
assert.equal((await versions(doc.id))[0].note, "导入前测试");
assert.equal(await (await read(doc.tracks[0].key)).text(), "music");
const img = doc.shots[0].images[0];
assert.notEqual(img, preview);
assert.equal(await (await read(img)).text(), "preview");
const scene = JSON.parse(await (await read(state.scenes[img])).text());
assert.equal(await (await read(scene.layers[0].key)).text(), "original");
assert.equal(state.docs.length, 4);
assert.equal(state.docs.at(-1).id, "summer");
console.log(
  "PASS suggestions, tempo, hit testing, CSV, PDF xref, incomplete package rejection, project backup + import with tracks, history and editable layers",
);

const timingBundle = await build({
  entryPoints: ["src/composables/timing.ts"],
  bundle: true,
  format: "esm",
  write: false,
});
const pace = await import(
  "data:text/javascript;base64," +
    Buffer.from(timingBundle.outputFiles[0].contents).toString("base64")
);
assert.deepEqual(pace.distribute([1, 1, 1], 10), [3.34, 3.33, 3.33]);
assert.deepEqual(pace.distribute([1, 1], 0.19), []);
assert.deepEqual(pace.distribute([1, 999], 4000), [400, 3600]);
assert.equal(
  pace.caption({ sub: " ", voice: "旁白", dialogue: "对白" }),
  "旁白",
);
assert.equal(
  pace.caption({ sub: "字幕", voice: "旁白", dialogue: "对白" }),
  "字幕",
);
const weighted = pace.distribute(
  ["出发", "从窗户望出去，海岸线逐渐变得清晰。"].map((voice) =>
    pace.readingTime({ voice }),
  ),
  9.17,
);
assert(weighted[1] > weighted[0]);
assert.equal(Math.round((weighted[0] + weighted[1]) * 100), 917);
console.log("PASS automatic timing and captions");
const lines = [
  { voice: "第一句。第二句！", sec: 3 },
  { sub: "", voice: "", sec: 1 },
  { voice: "结束", sec: 3 },
];
assert.equal(pace.subtitleAt(lines[0], 1.5), "第二句！");
assert.match(pace.srt(lines), /00:00:04,000 --> 00:00:07,000\r\n结束/);
const recording = {
  duration: 10,
  trim: 1,
  end: 9,
  start: 0.5,
  peaks: Array.from({ length: 100 }, (_, i) => (i >= 52 && i < 56 ? 0 : 80)),
};
assert.deepEqual(pace.alignVoice([lines[2], lines[2]], recording), {
  values: [4.9, 3.6],
  hits: 1,
});
assert.equal(pace.alignVoice(lines, { ...recording, peaks: [] }).hits, 0);
console.log("PASS voice pauses, trim, subtitle splits, SRT");

await import("./narration-unit.mjs");
