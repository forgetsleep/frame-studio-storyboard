import { api, demo } from "../api/client";
import { importDraft, workspaceId } from "../api/workspace";

import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { id, fields, type Doc, type initial, type project } from "../service";
import { put, read, metadata, type Asset } from "../storage/media";
import { versions, type Snapshot, archive } from "../history";
type State = ReturnType<typeof initial>;
type Package = {
  format: number;
  projects: ReturnType<typeof project>[];
  docs: Doc[];
  catalog: Record<string, Asset>;
  scenes: Record<string, string>;
  sources: Record<string, string[]>;
  history: Snapshot[];
};
export async function collect(d: State, parent: string) {
  const projects = d.projects.filter((p) => p.id === parent);
  for (const p of projects)
    projects.push(
      ...d.projects.filter((x) => x.parent === p.id && !projects.includes(x)),
    );
  const selected = d.docs.filter((a) =>
    projects.some((p) => p.id === a.parent),
  );
  // 独立评论可能由其他人刚刚提交，打包时按当前账号重新读取。
  const docs = demo
    ? selected
    : await Promise.all(
        selected.map(async (a) => {
          if (a.type !== "分镜") return a;
          const data = await api<{
            comments: (import("../service").Feedback & { shotId: string })[];
          }>("/frame/reviews/" + workspaceId() + "/" + a.id);
          const comments = (id: string) =>
            data.comments.filter((n) => n.shotId === id);
          return {
            ...a,
            comments: comments(""),
            shots: a.shots.map((s) => ({ ...s, comments: comments(s.id) })),
          };
        }),
      );
  const history = (await Promise.all(docs.map((a) => versions(a.id)))).flat();
  const pack: Package = {
    format: 1,
    projects,
    docs,
    catalog: {},
    scenes: {},
    sources: {},
    history,
  };
  function include(k: string) {
    if (!k || Object.hasOwn(pack.catalog, k)) return;
    pack.catalog[k] = d.catalog[k] || metadata("分镜素材");
    if (d.scenes[k]) {
      pack.scenes[k] = d.scenes[k];
      pack.sources[k] = d.sources[k] || [];
      pack.sources[k].forEach(include);
    }
    pack.catalog[k].refs.forEach(include);
  }
  for (const a of [...docs, ...history.map((v) => v.data)]) {
    for (const s of a.shots) {
      s.attachments?.forEach((x) => include(x.key));
      if(s.narration)include(s.narration.key);
      s.narrationTakes?.forEach(take => include(take.key));
      s.images.forEach(include);
      include(s.reference);
      Object.values(s.mentions || {}).forEach(include);
      d.assets
        .filter((k) => s.prompt.includes("@" + d.catalog[k].name))
        .forEach(include);
    }
    a.tracks?.forEach((t) => include(t.key));
  }
  return pack;
}
// 包内以短编号代替 URL。仅重写文件字段，避免误改正文中的同名字符串。
function remap(pack: Package, key: (k: string) => string) {
  for (const a of [...pack.docs, ...pack.history.map((h) => h.data)]) {
    a.shots.forEach((s) => {
      s.imageHistory?.forEach((info, i) => {
        if (info.assetId) info.assetId = key(s.images[i]);
        if (info.canvas) info.canvas = key(info.canvas);
        if (info.reference) info.reference = key(info.reference);
      });
      s.attachments?.forEach((x) => (x.key = key(x.key)));
      s.images = s.images.map(key);
      s.mentions = Object.fromEntries(
        Object.entries(s.mentions || {}).map(([name, k]) => [name, key(k)]),
      );
      if (s.reference) s.reference = key(s.reference);
      if (s.narration) s.narration.key = key(s.narration.key);
      s.narrationTakes?.forEach(take => { take.key = key(take.key); });
    });
    a.tracks?.forEach((t) => (t.key = key(t.key)));
  }
  for (const asset of Object.values(pack.catalog))
    asset.refs = asset.refs.map(key);
  pack.catalog = Object.fromEntries(
    Object.entries(pack.catalog).map(([k, v]) => [key(k), v]),
  );
  pack.sources = Object.fromEntries(
    Object.entries(pack.sources).map(([k, v]) => [key(k), v.map(key)]),
  );
  pack.scenes = Object.fromEntries(
    Object.entries(pack.scenes).map(([k, v]) => [key(k), key(v)]),
  );
}
function scene(bytes: Uint8Array, key: (k: string) => string) {
  const data = JSON.parse(strFromU8(bytes));
  if (
    ![data.width, data.height].every(
      (n) => Number.isInteger(n) && n >= 64 && n <= 4096,
    ) ||
    !Array.isArray(data.layers)
  )
    throw Error("画布无效");
  for (const l of data.layers) {
    if (
      ![l.x, l.y, l.w, l.h, l.angle, l.scale, l.line].every(Number.isFinite) ||
      !Array.isArray(l.crop) ||
      l.crop.length !== 4 ||
      !Array.isArray(l.points)
    )
      throw Error("图层无效");
  }
  for (const layer of data.layers) if (layer.key) layer.key = key(layer.key);
  data.schemaVersion ??= 1;
  return strToU8(JSON.stringify(data));
}
export async function bundle(input: Package) {
  const pack: Package = JSON.parse(JSON.stringify(input));
  const files: Record<string, Uint8Array> = {};
  const keys = [
    ...new Set([...Object.keys(pack.catalog), ...Object.values(pack.scenes)]),
  ];
  const key = (k: string) => "files/" + keys.indexOf(k);
  for (const k of keys) {
    const blob = await read(k),
      bytes = new Uint8Array(await blob.arrayBuffer());
    if (pack.catalog[k]) pack.catalog[k].type = blob.type;
    files[key(k)] = pack.catalog[k] ? bytes : scene(bytes, key);
  }
  remap(pack, key);
  files["project.json"] = strToU8(JSON.stringify(pack));
  return new Blob([zipSync(files, { level: 1 }).slice()]);
}
export function unpack(bytes: Uint8Array) {
  let size = 0;
  const files = unzipSync(bytes, {
    filter: (e) => {
      size += e.originalSize;
      if (size > 512 * 1024 * 1024) throw Error("备份过大");
      return /^(project\.json|files\/\d+)$/.test(e.name);
    },
  });
  const pack: Package = JSON.parse(strFromU8(files["project.json"]));
  if (
    pack.format !== 1 ||
    !pack.projects.length ||
    !Array.isArray(pack.docs) ||
    !Array.isArray(pack.history)
  )
    throw Error("无效备份");
  const seen = new Set<string>();
  for (const [i, p] of pack.projects.entries()) {
    if (
      seen.has(p.id) ||
      !p.id ||
      typeof p.name !== "string" ||
      (i && !seen.has(p.parent))
    )
      throw Error("项目层级无效");
    seen.add(p.id);
  }
  if (new Set(pack.docs.map((d) => d.id)).size !== pack.docs.length)
    throw Error("文档编号重复");
  for (const item of Object.values(pack.catalog)) {
    if (
      typeof item.name !== "string" ||
      typeof item.tags !== "string" ||
      !Array.isArray(item.refs) ||
      !item.details ||
      typeof item.details !== "object"
    )
      throw Error("素材信息无效");
  }
  for (const doc of [...pack.docs, ...pack.history.map((v) => v.data)]) {
    if (
      !seen.has(doc.parent) ||
      !["分镜", "脚本"].includes(doc.type) ||
      !Array.isArray(doc.shots) ||
      (doc.type === "分镜" && !doc.shots.length) ||
      !Array.isArray(doc.order) ||
      !doc.order.every((k) => Object.hasOwn(fields, k)) ||
      !Number.isInteger(doc.version) ||
      doc.version < 1 ||
      !Array.isArray(doc.hidden) ||
      !Array.isArray(doc.comments) ||
      typeof doc.body !== "string" ||
      typeof doc.name !== "string"
    )
      throw Error("文档无效");
    if (doc.tracks !== undefined && !Array.isArray(doc.tracks))
      throw Error("音轨无效");
    for (const t of doc.tracks || []) {
      if (
        !Array.isArray(t.peaks) ||
        t.peaks.length > 4096 ||
        !t.peaks.every(Number.isFinite) ||
        ![
          t.trim,
          t.end,
          t.volume,
          t.duration,
          t.start,
          t.fadeIn,
          t.fadeOut,
        ].every(Number.isFinite) ||
        t.trim < 0 ||
        t.end <= t.trim ||
        t.end > t.duration ||
        t.volume < 0 ||
        t.volume > 100 ||
        t.start < 0 ||
        t.fadeIn < 0 ||
        t.fadeOut < 0
      )
        throw Error("音轨参数无效");
    }
    for (const s of doc.shots) {
      if (s.narrationTakes !== undefined && !Array.isArray(s.narrationTakes))
        throw Error("镜头录音列表无效");
      for (const take of [...(s.narrationTakes || []), ...(s.narration ? [s.narration] : [])]) {
        if (!take || typeof take.key !== "string" || !take.key || !Number.isFinite(take.duration) ||
            take.duration <= 0 || take.duration > 125 || typeof take.text !== "string")
          throw Error("镜头旁白无效");
      }
      if (
        !Array.isArray(s.images) ||
        !Array.isArray(s.comments) ||
        !Number.isFinite(s.sec) ||
        !(s.sec > 0) ||
        !Number.isInteger(s.rev) ||
        s.rev < 0 ||
        s.rev >= Math.max(1, s.images.length) ||
        typeof s.id !== "string" ||
        typeof s.prompt !== "string"
      )
        throw Error("镜头无效");
    }
  }
  for (const k of [...Object.keys(pack.catalog), ...Object.values(pack.scenes)])
    if (!/^files\/\d+$/.test(k) || !files[k]) throw Error("备份缺少素材");
  // 写入前完整遍历文件引用和图层，损坏的备份不能污染当前项目。
  const validate = (k: string) => {
    if (!Object.hasOwn(files, k) || k === "project.json")
      throw Error("备份缺少素材");
    return k;
  };
  remap(pack, validate);
  for (const k of Object.values(pack.scenes)) scene(files[k], validate);
  return { files, pack };
}
export async function restore(bytes: Uint8Array, d: State) {
  const { files, pack } = unpack(bytes),
    keys = new Map<string, string>();
  function key(k: string) {
    const next = keys.get(k);
    if (!next) throw Error("无效引用");
    return next;
  }
  for (const [k, a] of Object.entries(pack.catalog)) {
    if (
      !/^(image|video|audio)\//.test(a.type) &&
      ![
        "text/plain",
        "application/zip",
        "application/x-zip-compressed",
        "application/pdf",
      ].includes(a.type)
    )
      throw Error("素材类型无效");
    keys.set(k, await put(new Blob([files[k].slice()], { type: a.type })));
  }
  for (const k of Object.values(pack.scenes))
    keys.set(
      k,
      await put(
        new Blob([scene(files[k], key).slice()], { type: "application/json" }),
      ),
    );
  remap(pack, key);
  const projects = new Map(pack.projects.map((p) => [p.id, id()]));
  const docs = new Map(pack.docs.map((a) => [a.id, id()]));
  for (const [i, p] of pack.projects.entries()) {
    p.creatorId = p.leaderId = "";
    p.participantIds = [];
    p.id = projects.get(p.id)!;
    p.parent = i ? projects.get(p.parent)! : "";
    if (!i) {
      p.name += "（导入）";
      p.archived = false;
    }
  }
  // 同一文档的当前稿与本地历史共享新镜头 ID，避免重复导入覆盖旧镜头。
  const ids = new Map<string, string>();
  for (const a of [...pack.docs, ...pack.history.map((v) => v.data)]) {
    for (const c of [...a.comments, ...a.shots.flatMap((s) => s.comments)])
      if (typeof c !== "string") delete c.authorId;
    for (const shot of a.shots) {
      const key = a.id + "/" + shot.id;
      if (!ids.has(key)) ids.set(key, id());
      if (a.selected === shot.id) a.selected = ids.get(key)!;
      shot.id = ids.get(key)!;
    }
    if (!docs.has(a.id)) throw Error("无效文档");
    a.id = docs.get(a.id)!;
    a.parent = projects.get(a.parent)!;
  }
  const next = {
    ...d,
    projects: [...pack.projects, ...d.projects],
    docs: [...pack.docs, ...d.docs],
    catalog: { ...d.catalog, ...pack.catalog },
    assets: [...Object.keys(pack.catalog), ...d.assets],
    scenes: { ...d.scenes, ...pack.scenes },
    sources: { ...d.sources, ...pack.sources },
    folders: [
      ...new Set([
        ...d.folders,
        ...Object.values(pack.catalog)
          .map((a) => a.folder)
          .filter(Boolean),
      ]),
    ],
  };
  if (demo) {
    for (const v of pack.history)
      await archive(v.data, v.note, () => {}, v.at, v.name);
    localStorage.setItem("huijing2", JSON.stringify(next));
  } else await importDraft(d, next, pack.history);
  Object.assign(d, next);
  return pack.projects[0].id;
}
