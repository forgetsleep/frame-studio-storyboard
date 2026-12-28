import { blank, documentOf, type Doc } from "../service";

export type Grant = "read" | "write";
export type Scope = { primary: string; grants: Record<string, Grant> };
export type Kind = "脚本" | "分镜";
export type Draft = {
  title: string;
  kind: Kind;
  body: string;
  rows: { text: string; seconds: number; size: string }[];
};
export type ToolInput = { prompt: string; source?: Draft };
export type ToolOutput = { text: string; draft?: Draft };
export interface ToolDefinition {
  name: string;
  label: string;
  access: "draft" | "read" | "write";
}
export interface RuntimeAdapter {
  readonly capabilities: readonly ToolDefinition[];
  run(name: string, input: ToolInput, signal: AbortSignal): Promise<ToolOutput>;
}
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
const tools: Record<
  string,
  { label: string; execute: (i: ToolInput) => ToolOutput }
> = {
  "idea.suggest": {
    label: "讨论灵感",
    execute: ({ prompt }) => ({
      text: /景别|特写|过肩/.test(prompt)
        ? "远景交代环境，中景交代动作，特写强调细节。拍对话时，把一人的肩膀放在前景，焦点留给对面的人，就是过肩镜头。"
        : "试试三个开场：\n① 声音先入画，再揭示声源。\n② 从一件随身物品切入，结尾回到同一件物品。\n③ 跟拍人物背影，直到最后一刻再露脸。\n\n选一个方向，把具体场景写进输入框，点「写脚本」。",
    }),
  },
  "script.draft": {
    label: "写脚本",
    execute: ({ prompt, source }) => {
      const lines =
        source?.kind === "分镜"
          ? source.rows.map((s) => s.text).join("\n")
          : source?.body;
      const body = lines?.trim()
        ? `${lines}\n\n${prompt}`
        : `${prompt}\n远景，留三秒环境声，让观众看清地点。\n镜头靠近，跟随主角手上的动作。\n切到主角的表情，在回答前停顿一秒。\n回到开场的画面，声音渐远。`;
      return {
        text: lines
          ? "保留了原文，并把你的补充放在最后。可直接编辑草稿。"
          : "已用本地模板搭好一份脚本提纲。每行一个画面，可以直接改写。",
        draft: {
          title: source?.title || prompt.slice(0, 18),
          kind: "脚本",
          body,
          rows: [],
        },
      };
    },
  },
  "board.draft": {
    label: "拆分镜",
    execute: ({ prompt, source }) => {
      const text =
        source?.kind === "分镜"
          ? source.rows.map((s) => s.text).join("\n")
          : source?.body || prompt;
      const lines = text
        .split(/\n+|(?<=[。！？])/u)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith("#"));
      if (!lines.length) throw Error("请先提供脚本正文。");
      const rows = lines.map((s, i) => ({
        text: s,
        seconds: 3,
        size: ["远景", "中景", "特写", "全景"][i % 4],
      }));
      return {
        text: `按段落与句号拆成了 ${rows.length} 镜。景别与时长是示例值，可逐镜调整。`,
        draft: {
          title: source?.title || prompt.slice(0, 18),
          kind: "分镜",
          body: "",
          rows,
        },
      };
    },
  },
  "draft.tighten": {
    label: "精简草稿",
    execute: ({ source }) => {
      if (!source) throw Error("请先创建草稿或引用文档。");
      const draft = structuredClone(source);
      if (draft.kind === "脚本")
        draft.body = draft.body
          .split("\n")
          .map((s) => s.replace(/(其实|然后|非常|有一点|慢慢地)/g, "").trim())
          .filter(Boolean)
          .join("\n");
      else draft.rows.forEach((s) => (s.seconds = Math.max(1, s.seconds - 1)));
      return {
        text:
          draft.kind === "脚本"
            ? "已试着删去常见赘词和空行，请对照原稿。"
            : "每镜缩短一秒，最短保留一秒。请核对节奏。",
        draft,
      };
    },
  },
};
// Only plain draft snapshots cross the runtime boundary. Saving is a separate user action.
export const mockRuntime: RuntimeAdapter = {
  capabilities: Object.entries(tools).map(([name, t]) => ({
    name,
    label: t.label,
    access: "draft",
  })),
  async run(name, input, signal) {
    if (!Object.hasOwn(tools, name)) throw Error("此工具未注册");
    await new Promise<void>((resolve) => setTimeout(resolve, 650));
    signal.throwIfAborted();
    return tools[name].execute(input);
  },
};
