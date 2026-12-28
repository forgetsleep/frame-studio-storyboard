import type { AgentTool, ToolOutcome } from "./agentTypes";
import type { Draft } from "./tools";
import {
  classifyTaskPlanChange,
  isBlockedByPendingPlan,
  parseTaskPlanInput,
  taskSummary,
  type ChatTask,
} from "./tasks";

export const STORYBOARD_SIZES = ["远景", "全景", "中景", "近景", "特写"] as const;

export type ToolProject = {
  id: string;
  name: string;
  access: "read" | "write";
  primary: boolean;
};
// Julian 镜头模型（service.ts blank()）：无 columns/cells；自定义字段经 fields 说明串带入（第三批）。
export type ToolShot = {
  id?: string;
  title?: string;
  desc?: string;
  voice?: string;
  dialogue?: string;
  camera?: string;
  sec: number;
  size?: string;
  cast?: string;
  sound?: string;
  sub?: string;
  locked?: boolean;
  status?: string;
  /** 景别/运镜/自定义字段拼装（含我的选项说明，第三批 shotFieldContext）。 */
  fields?: string;
};
export type ToolDocument = {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  type: string;
  body?: string;
  shots?: ToolShot[];
  status?: string;
  time?: number;
  writable?: boolean;
  pending?: boolean;
};
export type ToolAnnotation = {
  id?: string;
  quote: string;
  location?: string;
  note?: string;
};
// SearchGateway 未吸收：不提供 web_search 工具，也不假装联网。
export type DocumentEditDraft = {
  kind: "脚本" | "分镜";
  body: string;
  rows: Draft["rows"];
};
export type WorkflowToolContext = {
  projects(): ToolProject[];
  documents(): ToolDocument[];
  readDraft(): Draft | undefined;
  annotations?(): ToolAnnotation[];
  applyDraft(next: Draft): "updated" | "staged";
  stageDocument?(
    documentId: string,
    next: DocumentEditDraft,
  ): { ok: true } | { ok: false; error: string };
  /** 提供后 createWorkflowTools 会带上 update_task_plan 工具。 */
  taskPlan?: TaskPlanToolContext;
};

export type TaskPlanToolContext = {
  tasks(): ChatTask[];
  pendingTasks(): ChatTask[];
  /** 范围变更（新增/改名/删除）进 pendingTasks 等用户确认；仅进度更新直接生效。 */
  apply(next: ChatTask[], requiresConfirmation: boolean): void;
};

const ok = (summary: string, content: unknown): ToolOutcome => ({
  ok: true,
  summary,
  content: JSON.stringify(content),
});
const fail = (message: string): ToolOutcome => ({
  ok: false,
  summary: message,
  content: JSON.stringify({ error: message }),
});
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const clip = (value: string, max: number) =>
  value.length > max ? value.slice(0, max) + "…" : value;

export function formatDocumentText(doc: ToolDocument): string {
  const lines: string[] = [];
  lines.push(`类型：${doc.type}`);
  lines.push(`标题：${doc.name}`);
  if (doc.projectName) lines.push(`所属项目：${doc.projectName}`);
  if (doc.status) lines.push(`状态：${doc.status}`);
  if (doc.pending)
    lines.push("修改状态：有一份尚未应用的 AI 修改方案（以下为该方案的最新内容）");
  if (doc.type === "分镜" || (doc.shots && doc.shots.length)) {
    const shots = doc.shots || [];
    lines.push(`镜头数：${shots.length}`);
    shots.forEach((shot, index) => {
      lines.push(
        `镜头 ${index + 1}｜景别：${shot.size || "未设置"}｜时长：${shot.sec} 秒`,
      );
      const picture = shot.desc || shot.title || "";
      if (picture) lines.push(`画面：${picture}`);
      if (shot.title) lines.push(`标题：${shot.title}`);
      if (shot.camera) lines.push(`运镜：${shot.camera}`);
      if (shot.fields) lines.push(`字段：${shot.fields}`);
      if (shot.voice) lines.push(`旁白：${shot.voice}`);
      if (shot.dialogue) lines.push(`台词：${shot.dialogue}`);
      if (shot.cast) lines.push(`角色：${shot.cast}`);
      if (shot.sound) lines.push(`音效：${shot.sound}`);
      if (shot.sub) lines.push(`屏幕文字：${shot.sub}`);
      if (shot.locked) lines.push("锁定：是");
    });
  } else {
    lines.push("正文：");
    lines.push(doc.body || "（空）");
  }
  return lines.join("\n");
}

function previewOf(doc: ToolDocument): string {
  if (doc.type === "分镜" || doc.shots?.length) {
    const shot = doc.shots?.[0];
    return clip((shot?.desc || shot?.title || "").replace(/\s+/g, " ").trim(), 80);
  }
  return clip((doc.body || "").replace(/\s+/g, " ").trim(), 80);
}

function clampInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(number)));
}

function parseShotRows(
  rawShots: unknown,
): { rows: Draft["rows"] } | { error: string } {
  if (!Array.isArray(rawShots) || !rawShots.length || rawShots.length > 200)
    return { error: "shots 必须是 1-200 项的数组" };
  const rows: Draft["rows"] = [];
  for (let i = 0; i < rawShots.length; i++) {
    const raw = rawShots[i];
    if (!raw || typeof raw !== "object")
      return { error: `shots[${i}] 必须是对象` };
    const shot = raw as Record<string, unknown>;
    const text = str(shot.text).trim();
    const seconds = Number(shot.seconds);
    const size = str(shot.size);
    if (!text) return { error: `shots[${i}].text 不能为空` };
    if (text.length > 4000) return { error: `shots[${i}].text 过长` };
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 3600)
      return { error: `shots[${i}].seconds 必须是 0-3600 之间的秒数` };
    if (!STORYBOARD_SIZES.includes(size as (typeof STORYBOARD_SIZES)[number]))
      return { error: `shots[${i}].size 只能是 ${STORYBOARD_SIZES.join("、")}` };
    rows.push({ text, seconds, size });
  }
  return { rows };
}

/**
 * Decide whether an agent draft write may replace the conversation draft.
 * An existing user draft (or one edited during the turn) is never overwritten:
 * the new content becomes a proposal for the user to compare and adopt.
 */
export function decideDraftUpdate(
  current: Draft | undefined,
  next: Draft,
  options: { ownedByAgent: boolean; baseline?: string },
): "updated" | "staged" {
  if (!current) return "updated";
  if (
    options.ownedByAgent &&
    options.baseline !== undefined &&
    JSON.stringify(current) === options.baseline
  )
    return "updated";
  return "staged";
}

export function createWorkflowTools(ctx: WorkflowToolContext): AgentTool[] {
  const findDocument = (id: string) =>
    ctx.documents().find((doc) => doc.id === id);
  const projects = () => ctx.projects();
  const ensureProjectScope = (projectId: string) =>
    projects().some((project) => project.id === projectId);

  return [
    {
      name: "list_projects",
      label: "查看项目列表",
      access: "read",
      description:
        "列出当前对话工作范围内已授权的项目以及每个项目的权限（read=仅参考，write=可写：可生成草稿与已有文档的修改方案，primary 表示默认主项目）。当用户询问有哪些项目、或需要确认可访问范围时先调用。",
      inputSchema: { type: "object", properties: {} },
      run() {
        const list = projects();
        return ok(
          list.length ? `${list.length} 个授权项目` : "尚未授权任何项目",
          {
            projects: list,
            note: list.length
              ? "read 仅可参考；write 可用于生成草稿，也可用 update_script_document / update_storyboard_document 生成已有文档的修改方案；只有用户点击保存或应用到项目后才会写入项目文档。"
              : "当前对话还没有授权任何项目。请提示用户先在「工作范围」中选择项目；你仍可以直接创作脚本或分镜草稿。当前版本未提供联网搜索，不要声称已联网。",
          },
        );
      },
    },
    {
      name: "list_documents",
      label: "列出项目文档",
      access: "read",
      description:
        "列出授权范围内项目的脚本和分镜文档摘要（不包含正文全文）。可传入 projectId 过滤单个授权项目，或传 type 只列「脚本」或「分镜」。需要看内容时再调用 read_document。",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string", description: "可选，限定某个已授权项目 ID" },
          type: {
            type: "string",
            enum: ["脚本", "分镜"],
            description: "可选，文档类型",
          },
        },
      },
      run(args) {
        const projectId = str(args.projectId).trim();
        if (projectId && !ensureProjectScope(projectId))
          return fail("该项目不存在或不在当前对话的授权工作范围内");
        const type = str(args.type).trim();
        if (type && type !== "脚本" && type !== "分镜")
          return fail("type 只能填写「脚本」或「分镜」");
        const filtered = ctx
          .documents()
          .filter(
            (doc) =>
              (!projectId || doc.projectId === projectId) &&
              (!type || doc.type === type),
          );
        const documents = filtered.slice(0, 100).map((doc) => ({
          id: doc.id,
          projectId: doc.projectId,
          projectName: doc.projectName,
          name: doc.name,
          type: doc.type,
          status: doc.status,
          writable: !!doc.writable,
          pending: !!doc.pending,
          shotCount: doc.shots?.length || 0,
          preview: previewOf(doc),
        }));
        return ok(
          documents.length
            ? `找到 ${documents.length} 份文档`
            : "没有匹配的文档",
          {
            documents,
            total: filtered.length,
            truncated: filtered.length > 100,
            note: documents.length
              ? "要读取内容请使用 read_document，并传入对应文档 id。writable=true 的文档才能用 update_*_document 提出修改方案；pending=true 表示已有一份待应用方案。"
              : "可提示用户调整工作范围或检查筛选条件。",
          },
        );
      },
    },
    {
      name: "read_document",
      label: "读取文档内容",
      access: "read",
      description:
        "读取授权范围内一份脚本或分镜文档的可读文字与镜头信息。若文档存在尚未应用的 AI 修改方案，会返回该方案的最新内容并标注 pending=true，方便在其基础上继续调整。长文档会分页截断返回：默认最多 8000 字符，可通过 offset 继续读取后续内容，maxChars 范围 500-12000。只读，不包含图片、评论和素材。",
      inputSchema: {
        type: "object",
        properties: {
          documentId: { type: "string", description: "来自 list_documents 的文档 id" },
          offset: {
            type: "integer",
            description: "可选，从第几个字符开始（默认 0）",
          },
          maxChars: {
            type: "integer",
            description: "可选，本次最多返回的字符数（500-12000，默认 8000）",
          },
        },
        required: ["documentId"],
      },
      run(args) {
        const documentId = str(args.documentId).trim();
        if (!documentId) return fail("缺少 documentId 参数");
        const doc = findDocument(documentId);
        if (!doc) return fail("文档不存在或不在当前对话的授权工作范围内");
        const full = Array.from(formatDocumentText(doc));
        const offset = clampInt(args.offset, 0, 0, 10_000_000);
        const maxChars = clampInt(args.maxChars, 8000, 500, 12000);
        const slice = full.slice(offset, offset + maxChars).join("");
        const truncated = offset + maxChars < full.length;
        return ok(
          `读取「${doc.name}」${slice.length} 字${truncated ? "（还有后续）" : ""}`,
          {
            id: doc.id,
            name: doc.name,
            projectId: doc.projectId,
            projectName: doc.projectName,
            type: doc.type,
            writable: !!doc.writable,
            pending: !!doc.pending,
            offset,
            totalChars: full.length,
            truncated,
            nextOffset: truncated ? offset + maxChars : null,
            content: slice,
            note: truncated
              ? `内容未结束，可继续调用 read_document 并传 offset=${offset + maxChars}。`
              : doc.pending
                ? "当前内容来自尚未应用到项目的修改方案；如用户继续要求调整，可基于它再次调用 update_*_document 更新方案。"
                : undefined,
          },
        );
      },
    },
    {
      name: "search_documents",
      label: "搜索项目文档",
      access: "read",
      description:
        "在授权范围内的所有脚本和分镜中按关键词搜索，返回最相关的片段与位置。适合用户问「哪里提到过……」或不知道在哪个文档时使用。只读。",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "要搜索的关键词（1-100 字）" },
          projectId: { type: "string", description: "可选，限定某个已授权项目 ID" },
        },
        required: ["query"],
      },
      run(args) {
        const query = str(args.query).trim();
        if (!query || query.length > 100)
          return fail("query 必须是 1-100 字的非空字符串");
        const projectId = str(args.projectId).trim();
        if (projectId && !ensureProjectScope(projectId))
          return fail("该项目不存在或不在当前对话的授权工作范围内");
        const needle = query.toLowerCase();
        const matches: {
          documentId: string;
          name: string;
          projectName: string;
          type: string;
          snippet: string;
          position: number;
        }[] = [];
        for (const doc of ctx.documents()) {
          if (projectId && doc.projectId !== projectId) continue;
          const text = formatDocumentText(doc);
          const index = text.toLowerCase().indexOf(needle);
          if (index < 0) continue;
          const start = Math.max(0, index - 50);
          const snippet = clip(
            text.slice(start, index + query.length + 70).replace(/\s+/g, " "),
            160,
          );
          matches.push({
            documentId: doc.id,
            name: doc.name,
            projectName: doc.projectName,
            type: doc.type,
            snippet,
            position: index,
          });
          if (matches.length >= 10) break;
        }
        return ok(
          matches.length ? `找到 ${matches.length} 处匹配` : "没有找到匹配内容",
          {
            query,
            matches,
            truncated: matches.length >= 10,
            note: matches.length
              ? "需要上下文时用 read_document 读取对应文档。"
              : "可以换一个关键词，或先确认项目是否在授权范围内。",
          },
        );
      },
    },
    {
      name: "read_draft",
      label: "读取当前草稿",
      access: "read",
      description:
        "读取当前对话中正在编辑的脚本或分镜草稿（包括用户手动修改后的最新内容），同时返回用户在侧栏标记的片段（annotations，可能来自草稿或用户当前打开的文档）。在修改、精简或转分镜前先调用。只读。",
      inputSchema: { type: "object", properties: {} },
      run() {
        const draft = ctx.readDraft();
        const annotations = (ctx.annotations?.() || []).map((item) => ({
          quote: item.quote,
          location: item.location || "",
          note: item.note || "",
        }));
        return ok(
          draft ? `当前草稿：${draft.kind}「${draft.title}」` : "当前没有草稿",
          {
            draft: draft ?? null,
            annotations,
            note: draft
              ? annotations.length
                ? "草稿带有用户标记（annotations，可能也包含侧栏打开文档的标记），请优先结合用户本轮提问处理这些片段，保留用户的手工改动。"
                : "写入前请基于这份最新草稿修改，保留用户的手工改动。"
              : annotations.length
                ? "当前没有草稿，但有用户标记（annotations，可能针对侧栏打开的文档），请结合用户本轮提问处理这些片段。"
                : "当前没有草稿，可以直接调用 write_script_draft 或 write_storyboard_draft 创建。",
          },
        );
      },
    },
    {
      name: "write_script_draft",
      label: "写入脚本草稿",
      access: "draft",
      description:
        "把脚本写入当前对话的草稿面板（不是直接写入项目，也不会覆盖已保存文档）。会提交完整脚本正文，替换式写入；如果当前已有用户草稿，则只暂存为新方案等待用户采用，原稿不会改变。正文按镜头或段落换行，方便后续拆分镜。",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "草稿标题，1-90 字" },
          body: { type: "string", description: "完整脚本正文，按镜头或段落换行" },
        },
        required: ["title", "body"],
      },
      run(args) {
        const title = str(args.title).trim();
        const body = str(args.body).trim();
        if (!title || title.length > 90)
          return fail("title 必须是 1-90 字的非空字符串");
        if (!body) return fail("body 不能为空");
        if (body.length > 200_000) return fail("脚本正文过长（超过 200000 字符）");
        const next: Draft = { title, kind: "脚本", body, rows: [] };
        const status = ctx.applyDraft(next);
        return ok(
          status === "updated"
            ? `已写入脚本草稿「${title}」`
            : `新脚本方案「${title}」已暂存`,
          {
            status,
            kind: "脚本",
            title,
            note:
              status === "updated"
                ? "已写入当前对话草稿，用户可以在草稿面板继续手动修改；只有用户点击保存才会写入项目。"
                : "原稿没有被覆盖（已有用户草稿或用户正在修改）。新方案已暂存为待确认方案，请在回复中提示用户对照并决定是否采用。",
          },
        );
      },
    },
    {
      name: "write_storyboard_draft",
      label: "写入分镜草稿",
      access: "draft",
      description:
        "把完整分镜写入当前对话的草稿面板（不是直接写入项目）。shots 是完整镜头数组，每项包含 text（画面描述）、seconds（时长秒，>0 且 <=3600）、size（只能是 远景/全景/中景/近景/特写）。如果当前已有用户草稿，则只暂存为新方案，原稿不会改变。",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "草稿标题，1-90 字" },
          shots: {
            type: "array",
            description: "完整镜头列表，1-200 镜",
            items: {
              type: "object",
              properties: {
                text: { type: "string", description: "画面描述" },
                seconds: { type: "number", description: "时长（秒）" },
                size: {
                  type: "string",
                  enum: ["远景", "全景", "中景", "近景", "特写"],
                },
              },
              required: ["text", "seconds", "size"],
            },
          },
        },
        required: ["title", "shots"],
      },
      run(args) {
        const title = str(args.title).trim();
        if (!title || title.length > 90)
          return fail("title 必须是 1-90 字的非空字符串");
        const parsed = parseShotRows(args.shots);
        if ("error" in parsed) return fail(parsed.error);
        const rows = parsed.rows;
        const next: Draft = { title, kind: "分镜", body: "", rows };
        const status = ctx.applyDraft(next);
        return ok(
          status === "updated"
            ? `已写入分镜草稿「${title}」共 ${rows.length} 镜`
            : `新分镜方案「${title}」已暂存`,
          {
            status,
            kind: "分镜",
            title,
            shots: rows.length,
            note:
              status === "updated"
                ? "已写入当前对话草稿，用户可以在草稿面板继续手动修改；只有用户点击保存才会写入项目。"
                : "原稿没有被覆盖（已有用户草稿或用户正在修改）。新方案已暂存为待确认方案，请在回复中提示用户对照并决定是否采用。",
          },
        );
      },
    },
    {
      name: "update_script_document",
      label: "提出脚本修改方案",
      access: "write",
      description:
        "修改一份已授权且 writable=true 的已有脚本文档：传入 documentId 和修改后的完整脚本正文，生成待应用的修改方案（不会立即覆盖原文档）。适用于用户要求调整、续写、精简已保存的项目脚本。请先 read_document 读取最新内容（若 pending=true 则以该方案内容为基础继续调整），保留用户的手工修改和标记之外的内容。方案需要用户在右侧「文档」面板点击「应用到项目」才会生效；不要声称已经保存。",
      inputSchema: {
        type: "object",
        properties: {
          documentId: { type: "string", description: "来自 list_documents 的文档 id" },
          body: { type: "string", description: "修改后的完整脚本正文，按镜头或段落换行" },
        },
        required: ["documentId", "body"],
      },
      run(args) {
        const documentId = str(args.documentId).trim();
        if (!documentId) return fail("缺少 documentId 参数");
        const doc = findDocument(documentId);
        if (!doc) return fail("文档不存在或不在当前对话的授权工作范围内");
        if (doc.type !== "脚本")
          return fail("只能修改脚本类型的文档；分镜文档请使用 update_storyboard_document");
        if (!doc.writable)
          return fail("该文档所在项目在当前对话中仅参考或不可写，不能提出修改方案");
        const body = str(args.body).trim();
        if (!body) return fail("body 不能为空");
        if (body.length > 200_000) return fail("脚本正文过长（超过 200000 字符）");
        if (!ctx.stageDocument)
          return fail("当前环境不支持修改项目文档，请如实告知用户");
        const staged = ctx.stageDocument(documentId, {
          kind: "脚本",
          body,
          rows: [],
        });
        if (!staged.ok) return fail(staged.error);
        return ok(`已生成「${doc.name}」的脚本修改方案（待应用）`, {
          status: "staged",
          documentId,
          kind: "脚本",
          title: doc.name,
          note: "修改方案已暂存，原项目文档尚未改变。请提示用户在右侧「文档」面板预览并点击「应用到项目」；用户继续要求调整时，可再次调用本工具更新方案，或先 read_document 查看最新内容。",
        });
      },
    },
    {
      name: "update_storyboard_document",
      label: "提出分镜修改方案",
      access: "write",
      description:
        "修改一份已授权且 writable=true 的已有分镜文档：传入 documentId 和修改后的完整 shots 数组，生成待应用的修改方案（不会立即覆盖原文档）。每个镜头包含 text（画面描述）、seconds（时长秒，>0 且 <=3600）、size（只能是 远景/全景/中景/近景/特写）。适用于用户要求调整已有分镜的镜头、节奏或景别。请先 read_document 读取最新内容（若 pending=true 则以该方案内容为基础继续调整），保留用户的手工修改。方案需要用户在右侧「文档」面板点击「应用到项目」才会生效；不要声称已经保存。",
      inputSchema: {
        type: "object",
        properties: {
          documentId: { type: "string", description: "来自 list_documents 的文档 id" },
          shots: {
            type: "array",
            description: "修改后的完整镜头列表，1-200 镜",
            items: {
              type: "object",
              properties: {
                text: { type: "string", description: "画面描述" },
                seconds: { type: "number", description: "时长（秒）" },
                size: {
                  type: "string",
                  enum: ["远景", "全景", "中景", "近景", "特写"],
                },
              },
              required: ["text", "seconds", "size"],
            },
          },
        },
        required: ["documentId", "shots"],
      },
      run(args) {
        const documentId = str(args.documentId).trim();
        if (!documentId) return fail("缺少 documentId 参数");
        const doc = findDocument(documentId);
        if (!doc) return fail("文档不存在或不在当前对话的授权工作范围内");
        if (doc.type !== "分镜")
          return fail("只能修改分镜类型的文档；脚本文档请使用 update_script_document");
        if (!doc.writable)
          return fail("该文档所在项目在当前对话中仅参考或不可写，不能提出修改方案");
        const parsed = parseShotRows(args.shots);
        if ("error" in parsed) return fail(parsed.error);
        if (!ctx.stageDocument)
          return fail("当前环境不支持修改项目文档，请如实告知用户");
        const staged = ctx.stageDocument(documentId, {
          kind: "分镜",
          body: "",
          rows: parsed.rows,
        });
        if (!staged.ok) return fail(staged.error);
        return ok(`已生成「${doc.name}」的分镜修改方案（待应用，共 ${parsed.rows.length} 镜）`, {
          status: "staged",
          documentId,
          kind: "分镜",
          title: doc.name,
          shots: parsed.rows.length,
          note: "修改方案已暂存，原项目文档尚未改变。请提示用户在右侧「文档」面板预览并点击「应用到项目」；用户继续要求调整时，可再次调用本工具更新方案，或先 read_document 查看最新内容。",
        });
      },
    },
    ...(ctx.taskPlan ? [createTaskPlanTool(ctx.taskPlan)] : []),
  ];
}

/** 只读工具子集（讨论模式 / 只读场景用）。 */
export function readOnlyTools(tools: AgentTool[]): AgentTool[] {
  return tools.filter((tool) => tool.access === "read");
}

/**
 * update_task_plan 工具：模型提交完整清单；新增/改名/删除属于范围变更，
 * 先进 pendingTasks 等用户确认（apply 的 requiresConfirmation=true），
 * 已确认计划的进度/备注更新直接生效。
 */
export function createTaskPlanTool(ctx: TaskPlanToolContext): AgentTool {
  return {
    name: "update_task_plan",
    label: "更新任务计划",
    access: "draft",
    description:
      "维护当前对话的任务清单：传入完整 tasks 数组（每项 title 必填，status 为 pending/in_progress/done/cancelled，note 可选，已有任务带上 id）。同一时间只保留一个 in_progress。新增任务、修改标题或删除任务会先进入待确认状态，用户确认前不要执行写入类工具；已确认计划的进度/备注更新会自动生效。简单的一问一答不必制定任务。",
    inputSchema: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              status: {
                type: "string",
                enum: ["pending", "in_progress", "done", "cancelled"],
              },
              note: { type: "string" },
            },
            required: ["title"],
          },
        },
      },
      required: ["tasks"],
    },
    run(args) {
      const active = ctx.tasks();
      const parsed = parseTaskPlanInput(args.tasks, active);
      if (!parsed.ok) return fail(parsed.error);
      const change = classifyTaskPlanChange(active, parsed.tasks);
      ctx.apply(parsed.tasks, change.requiresConfirmation);
      const counts = taskSummary(parsed.tasks);
      return ok(
        change.requiresConfirmation
          ? "任务计划已提交，等待用户确认"
          : "任务计划已更新",
        {
          status: change.requiresConfirmation ? "pending-confirmation" : "applied",
          added: change.added,
          changed: change.changed,
          removed: change.removed,
          counts,
          note: change.requiresConfirmation
            ? "范围变更已进入待确认状态。在用户确认之前，不要执行写入类工具，也不要声称任务已经开始；请向用户说明计划并等待确认。"
            : "任务计划已生效，可继续推进并在状态变化时再次调用本工具更新完整清单。",
        },
      );
    },
  };
}

/**
 * 待确认任务计划守卫：pending 非空时拦截写入类工具（update_task_plan 除外，
 * 它是调整计划本身的通道），返回明确失败而不是假装执行。
 */
export function guardPendingTaskPlan(
  tools: AgentTool[],
  pendingCount: () => number,
): AgentTool[] {
  return tools.map((tool) => ({
    ...tool,
    run(args, toolCtx) {
      if (isBlockedByPendingPlan(pendingCount(), tool))
        return fail(
          "任务计划尚待用户确认，暂不能执行写入。请先向用户说明计划并等待确认，或用 update_task_plan 调整计划。",
        );
      return tool.run(args, toolCtx);
    },
  }));
}
