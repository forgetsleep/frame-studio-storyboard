import { blank, documentOf, type Doc } from "../service";

// 只保留 Draft/Scope 类型与转换函数（2026-12-28 选择性整合第二批）：
// 不移植合作者的 mockRuntime / 本地模板工具，生成一律走真实模型网关，
// 保存/应用一律是用户在界面上的确认动作，草稿快照不直接写项目。
export type Grant = "read" | "write";
export type Scope = { primary: string; grants: Record<string, Grant> };
export type Kind = "脚本" | "分镜";
export type DraftRow = { text: string; seconds: number; size: string };
export type Draft = {
  title: string;
  kind: Kind;
  body: string;
  rows: DraftRow[];
};

export function toDraft(doc: Doc): Draft {
  return {
    title: doc.name,
    kind: doc.type === "脚本" ? "脚本" : "分镜",
    body: doc.body || "",
    rows: doc.shots.map((s) => ({
      text: s.desc || s.title || s.voice || "",
      seconds: s.sec,
      size: s.size || "中景",
    })),
  };
}

export function newDocument(d: Draft, parent: string) {
  const board = d.kind === "分镜";
  const doc = documentOf(
    d.title.trim(),
    parent,
    d.kind,
    board
      ? d.rows.map((s, i) => ({
          ...blank(),
          title: `镜头 ${i + 1}`,
          desc: s.text,
          sec: s.seconds,
          size: s.size,
        }))
      : [],
  );
  doc.body = board ? "" : d.body;
  return doc;
}

export function canWrite(scope: Scope, id: string, allowed: string[]) {
  return scope.grants[id] === "write" && allowed.includes(id);
}
