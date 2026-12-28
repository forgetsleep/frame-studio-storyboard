<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { ArrowUp, RotateCcw, Sparkles } from "lucide-vue-next";
import { src } from "../../storage/media";
import { api } from "../../api/client";
import { blank, id as makeId, type Doc } from "../../service";
import { useStudio } from "../../store";
import { rights } from "../../api/projectRoles";
import { archive } from "../../history";
import { scriptHash } from "../../services/scriptSplit";
import { buildAgentSystemPrompt, discussionOnly, runAgent } from "../../agent/agent";
import {
  createWorkflowTools,
  decideDraftUpdate,
  guardPendingTaskPlan,
  readOnlyTools,
  type ToolDocument,
  type ToolProject,
} from "../../agent/agentTools";
import { restoreConnection, runModelTurn, type Connection } from "../../agent/connections";
import {
  createChat,
  saveChatsNow,
  useChats,
  type Chat,
  type PendingDocumentEdit,
} from "../../agent/sessions";
import { canWrite, newDocument, type Draft } from "../../agent/tools";
import { loadFieldOptions, shotFieldContext } from "../../api/fieldOptions";
void loadFieldOptions();
import {
  applyPlan,
  createTablePreviewTool,
  finishTable,
  parseBatch,
  pendingFromPlan,
  planFromPending,
  prepareBatches,
  previewData,
  restoreTarget,
  tableSignature,
  targetFor,
} from "../../agent/tablePlan";
import {
  backgroundEnabled,
  controlTask,
  enqueue,
  readTask,
  refreshTasks,
  taskForChat,
  type BackgroundTask,
} from "../../agent/background";
import TableProgress from "../../agent/TableProgress.vue";
import TableProposal from "../../agent/TableProposal.vue";

const props = defineProps<{ doc: Doc; chosen: string[]; locked?: boolean }>();
const store = useStudio();

// 会话按文档持久化到 AgentChat：chat id 直接用 doc.id（uuid 36 字符，
// 落在 sessions 的 id 正则上限内），切 panel 卸载时 abort 并落盘。
type UiMessage = Chat["messages"][number] & {
  id?: string;
  status?: "done" | "failed" | "stopped";
  error?: string;
};
type DraftMeta = Draft & { sourceDocId?: string; before?: string };
type PendingEdit = PendingDocumentEdit & { before?: string };
const { chats, loading: chatsLoading, problem: chatsProblem } = useChats();
const chat = computed(() => chats.value.find((c) => c.id === props.doc.id));
const messages = computed<UiMessage[]>(() => (chat.value?.messages || []) as UiMessage[]);
const input = ref("");
const scope = ref<"shot" | "all">("shot");
const busy = ref(false);
const applying = ref("");
const notice = ref("");
const livePrompt = ref("");
const liveText = ref("");
const liveStatus = ref("");
const liveRetryId = ref("");
const bottom = ref<HTMLElement>();
let alive = true;
let controller: AbortController | undefined;

// 连接状态：undefined=确认中（确认前不发送，避免静默换计费方），
// null=无可用连接（保留账号 AI 设置对话路径并明示未启用 Agent）。
const connection = ref<Connection | null | undefined>(undefined);
const connectionError = ref("");
onMounted(async () => {
  try {
    const restored = await restoreConnection();
    if (alive) connection.value = restored ?? null;
  } catch (e) {
    if (alive) {
      connection.value = null;
      connectionError.value = (e as Error).message || "连接确认失败";
    }
  }
});
const modelLabel = computed(() =>
  connection.value === undefined
    ? "正在确认模型连接…"
    : connection.value
      ? `${connection.value.model} · ${connection.value.name}`
      : "未启用 Agent · 使用账号 AI 设置对话",
);

const currentIndex = computed(() =>
  Math.max(0, props.doc.shots.findIndex((s) => s.id === props.doc.selected)),
);
const current = computed(() => props.doc.shots[currentIndex.value]);
function cycleShot() {
  if (!props.doc.shots.length) return;
  const next = props.doc.shots[(currentIndex.value + 1) % props.doc.shots.length];
  props.doc.selected = next.id;
  nextTick(() =>
    document
      .querySelector(".board .frame.selected")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
  );
}

function projectOf(id: string) {
  return store.d.projects.find((p) => p.id === id);
}
function archivedProject(id: string): boolean {
  let cur = projectOf(id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    if (cur.archived) return true;
    seen.add(cur.id);
    cur = cur.parent ? projectOf(cur.parent) : undefined;
  }
  return false;
}
// 写入守卫：审阅/旧版预览锁定、已完成、项目归档、无编辑权限一律拒绝。
function guardWrite(target: Doc): string {
  if (props.locked) return "当前处于审阅或旧版预览（只读），不能写入。";
  if (target.status === "已完成") return `「${target.name}」已完成，不能写入。`;
  if (archivedProject(target.parent)) return "所属项目已归档，不能写入。";
  if (!rights(projectOf(target.parent)).edit)
    return "当前角色对所属项目只有审阅权限，不能写入。";
  return "";
}
function fingerprint(doc: Doc): string {
  return JSON.stringify(
    doc.type === "脚本"
      ? { type: doc.type, body: doc.body, visual: doc.visual, dual: doc.dual }
      : {
          type: doc.type,
          shots: doc.shots.map((s) => ({
            id: s.id, title: s.title, desc: s.desc, voice: s.voice,
            dialogue: s.dialogue, camera: s.camera, size: s.size,
            sec: s.sec, locked: s.locked, status: s.status,
          })),
        },
  );
}
function syncScope(c: Chat) {
  c.scope = {
    primary: props.doc.parent,
    grants: Object.fromEntries(
      store.d.projects.map((p) => [
        p.id,
        p.id === props.doc.parent ? "write" : "read",
      ]),
    ) as Chat["scope"]["grants"],
  };
  if (!c.title) c.title = props.doc.name + " · 助手";
}
function ensureChat() {
  if (chatsLoading.value) return;
  const existing = chat.value;
  if (existing) {
    syncScope(existing);
    for (const m of existing.messages as UiMessage[]) m.id ??= makeId();
    return;
  }
  const c = createChat();
  c.id = props.doc.id;
  syncScope(c);
  // 旧版抽屉的 sessionStorage 对话一次性迁入 AgentChat 会话。
  try {
    for (const k of Object.keys(sessionStorage)) {
      if (!k.startsWith("board-chat.") || !k.endsWith("." + props.doc.id)) continue;
      const saved = JSON.parse(sessionStorage.getItem(k) || "[]");
      if (Array.isArray(saved)) {
        let prompt = "";
        for (const m of saved) {
          if (m?.role === "user" && typeof m.text === "string") prompt = m.text;
          else if (m?.role === "assistant" && typeof m.text === "string" && prompt) {
            c.messages.push({
              id: makeId(), prompt, text: m.text,
              tool: "assistant", source: props.doc.name, status: "done",
            } as UiMessage);
            prompt = "";
          }
        }
      }
      sessionStorage.removeItem(k);
    }
  } catch { /* 浏览器存储不可用时从空会话开始 */ }
  chats.value = [...chats.value, c];
}
watch([chatsLoading, chats], ensureChat, { immediate: true });
watch(chat, (c, old) => {
  if (c && !old) input.value = c.input || "";
});
watch(input, (v) => {
  if (chat.value) chat.value.input = v;
});
watch([messages, liveText, () => chat.value?.pendingTable, () => chat.value?.proposed], () =>
  nextTick(() => bottom.value?.scrollIntoView({ block: "nearest" })),
  { deep: true },
);
onUnmounted(() => {
  alive = false;
  controller?.abort();
  void saveChatsNow();
});

// 上下文对齐 service.ts：projects/documents 取当前空间 store 全量，
// scope 只放当前项目可写、其余只读；镜头带 id 与全部文本字段。
function toolProjects(c: Chat): ToolProject[] {
  const writable = canWrite(c.scope, props.doc.parent, [props.doc.parent]) && !guardWrite(props.doc);
  return store.d.projects.map((p) => ({
    id: p.id,
    name: p.name,
    access: p.id === props.doc.parent && writable ? "write" : "read",
    primary: p.id === props.doc.parent,
  }));
}
function toolDocuments(c: Chat): ToolDocument[] {
  const names = new Map(store.d.projects.map((p) => [p.id, p.name]));
  return store.d.docs.map((d) => {
    const pending = c.documentEdits?.[d.id] as PendingEdit | undefined;
    const matches =
      pending &&
      ((d.type === "脚本" && pending.kind === "脚本") ||
        (d.type !== "脚本" && pending.kind === "分镜"))
        ? pending
        : undefined;
    const writable =
      d.parent === props.doc.parent &&
      !guardWrite(d) &&
      !(d.type === "分镜" && d.shots.some((s) => s.locked));
    const base: ToolDocument = {
      id: d.id,
      projectId: d.parent,
      projectName: names.get(d.parent) || "",
      name: d.name,
      type: d.type,
      status: d.status,
      time: d.time,
      writable,
      pending: !!matches,
    };
    if (matches?.kind === "脚本") return { ...base, body: matches.body };
    if (matches?.kind === "分镜")
      return {
        ...base,
        body: "",
        shots: matches.rows.map((r, i) => ({
          id: d.shots[i]?.id,
          title: d.shots[i]?.title || `镜头 ${i + 1}`,
          desc: r.text, sec: r.seconds, size: r.size,
          fields: d.shots[i] ? shotFieldContext(d, d.shots[i]) : undefined,
        })),
      };
    return {
      ...base,
      body: d.body || "",
      shots:
        d.type === "分镜"
          ? d.shots.map((s) => ({
              id: s.id, title: s.title, desc: s.desc, voice: s.voice,
              dialogue: s.dialogue, camera: s.camera, sec: s.sec,
              size: s.size, cast: s.cast, sound: s.sound, sub: s.sub,
              locked: s.locked, status: s.status,
              // 景别/运镜/自定义字段含我的选项说明，助手读得懂自写词（第三批）。
              fields: shotFieldContext(d, s),
            }))
          : undefined,
    };
  });
}
function buildSystem(c: Chat, discuss: boolean): string {
  const lines = [
    buildAgentSystemPrompt({
      projects: toolProjects(c).map((p) => ({
        name: p.name, access: p.access, primary: p.primary,
      })),
      hasDraft: !!c.draft,
      tasks: c.tasks,
      pendingTasks: c.pendingTasks,
      openDocument: {
        name: props.doc.name,
        kind: props.doc.type,
        writable: !guardWrite(props.doc),
      },
    }),
    "",
    `抽屉上下文：当前文档 id=${props.doc.id}（${props.doc.type}「${props.doc.name}」），作用范围=${scope.value === "all" ? "当前分镜全部镜头" : "当前/已勾选镜头"}。草稿提案、待应用修改方案、任务计划与分镜表预览都在本抽屉内的卡片里由用户勾选/确认，确认前不会写入项目；不要提右侧面板，也不要声称已经保存，保存结果由顶栏状态显示。`,
  ];
  if (c.pendingTable)
    lines.push(
      "当前有一份待确认的分镜表预览（用户尚未勾选应用），调整时以它为准：" +
        JSON.stringify(previewData(c.pendingTable)),
    );
  if (discuss)
    lines.push("本轮仅讨论：只有只读工具。直接回答，不要声称已修改、已生成草稿或已制定计划。");
  return lines.join("\n");
}

// 分镜表预览 handler：targetFor -> prepareBatches -> 分批模型填写
// parseBatch -> finishTable，计划存 chat.pendingTable 等用户勾选确认。
function makeTableTool(c: Chat, conn: Connection, prompt: string) {
  return createTablePreviewTool(async (spec, signal) => {
    const guard = guardWrite(props.doc);
    if (guard) throw Error(guard);
    const docs = store.d.docs.filter((d) => d.parent === props.doc.parent);
    let target;
    try {
      target = targetFor(docs, props.doc, c.tableId, store.d.projects);
    } catch (e) {
      throw Error((e as Error).message.replace("「引用文档」中选定", "当前文档中打开"));
    }
    const prior = c.pendingTable;
    const saved =
      c.tableJob &&
      c.tableJob.connectionId === conn.id &&
      c.tableJob.model === conn.model &&
      c.tableJob.prompt === prompt &&
      JSON.stringify(c.tableJob.spec) === JSON.stringify(spec)
        ? c.tableJob
        : undefined;
    const { job, context, shots, batchSize } = await prepareBatches(
      target, conn, prompt, signal, spec, prior, saved,
    );
    c.tableJob = job;
    // 后台分批（§2.4）：任务落库逐批推进，关页面不丢；grant 先落盘再入队，
    // 后端入队/每批执行前复核 grant+项目权限。demo 无后端时走下方前台分批。
    if (backgroundEnabled() && job.total > 0) {
      syncScope(c);
      await saveChatsNow();
      signal.throwIfAborted();
      await enqueue({
        chatId: c.id,
        projectId: target.board.parent,
        title: target.board.name,
        job,
        shots,
        context,
        remaining: [],
        fill: true,
      });
      void saveChatsNow();
      return {
        summary: `分镜表已转后台生成（${job.total} 批）`,
        content: {
          status: "background-running",
          total: job.total,
          note: "后台任务逐批生成，进度在抽屉卡片与右下角后台任务入口；全部完成后再逐格勾选确认，确认前不会写入分镜。不要声称已写入。",
        },
      };
    }
    void saveChatsNow();
    for (let i = job.completed; i < job.total; i++) {
      signal.throwIfAborted();
      const batch = shots.slice(i * batchSize, (i + 1) * batchSize);
      liveStatus.value = `生成分镜表预览 ${i + 1}/${job.total} 批`;
      const reply = await runModelTurn(
        conn,
        {
          model: conn.model,
          system:
            "你是分镜表填写助手。只输出 JSON 对象，不要解释。格式：{\"rows\":[{\"no\":镜号,\"values\":{字段key:值或null}}]}。values 只包含要求的字段；不需要改的填 null；size 只能是 大远景/远景/全景/中景/近景/特写/仰拍/俯拍；sec 是秒数。结合脚本与每镜现有内容填写，保留原意。",
          messages: [
            {
              role: "user",
              content: JSON.stringify({
                instruction: prompt,
                context,
                fields: job.fields.map((f) => ({ key: f.key, label: f.label })),
                shots: batch,
              }),
            },
          ],
          tools: [],
          maxTokens: 8192,
        },
        signal,
      );
      const text = (reply.text || "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw Error("分镜表填写返回格式异常，未生成预览，请重试。");
      }
      parseBatch(target.board, job.fields, batch.map((s) => s.no), parsed);
      job.completed = i + 1;
      c.tableJob = { ...job };
      void saveChatsNow();
    }
    const plan = finishTable(target, job, prior);
    const pending = pendingFromPlan(plan);
    c.pendingTable = pending;
    c.tableId = plan.target.board.id;
    c.tableJob = undefined;
    void saveChatsNow();
    const entries = pending.fields.reduce((n, f) => n + f.entries.length, 0);
    return {
      summary: `分镜表预览已生成（${entries} 项待勾选）`,
      content: {
        status: "pending-confirmation",
        fields: previewData(pending),
        note: "预览已显示在抽屉卡片中，覆盖已有值的条目默认未勾选。用户勾选并确认后才会应用，不要声称已写入分镜。",
      },
    };
  });
}

function stop() {
  controller?.abort();
}
async function send(question?: string, retryId?: string) {
  const c = chat.value;
  if (busy.value || !c || connection.value === undefined) return;
  let retryMsg: UiMessage | undefined;
  if (retryId) {
    retryMsg = (c.messages as UiMessage[]).find((m) => m.id === retryId);
    if (!retryMsg) return;
  }
  const prompt = (retryMsg ? retryMsg.prompt : question ?? input.value).trim();
  if (!prompt) return;
  if (!retryMsg) input.value = "";
  syncScope(c);
  busy.value = true;
  notice.value = "";
  livePrompt.value = prompt;
  liveRetryId.value = retryId || "";
  liveText.value = "";
  liveStatus.value = "思考中";
  const ctrl = new AbortController();
  controller = ctrl;
  const conn = connection.value;
  await loadFieldOptions();
  try {
    let text = "";
    let steps: UiMessage["steps"];
    if (conn) {
      const discuss = !!c.discussionOnly || discussionOnly(prompt);
      // 草稿 staged 保护：已有用户草稿不被覆盖，新方案进 proposed 对照。
      let ownedByAgent = !c.draft;
      let baseline = c.draft ? JSON.stringify(c.draft) : "";
      const workflow = createWorkflowTools({
        projects: () => toolProjects(c),
        documents: () => toolDocuments(c),
        readDraft: () => c.draft,
        applyDraft: (next) => {
          const withMeta = {
            ...next,
            sourceDocId: props.doc.id,
            before: fingerprint(props.doc),
          } as DraftMeta;
          const status = decideDraftUpdate(c.draft, withMeta, {
            ownedByAgent, baseline,
          });
          if (status === "updated") {
            c.draft = withMeta;
            baseline = JSON.stringify(withMeta);
            ownedByAgent = true;
          } else {
            c.proposed = withMeta;
          }
          void saveChatsNow();
          return status;
        },
        stageDocument: (documentId, next) => {
          const target = store.d.docs.find((d) => d.id === documentId);
          if (!target) return { ok: false as const, error: "文档不存在或不在当前空间" };
          if (target.parent !== props.doc.parent)
            return { ok: false as const, error: "该文档不在当前项目，只读参考，不能提出修改方案" };
          const kind = target.type === "脚本" ? "脚本" : "分镜";
          if (next.kind !== kind)
            return { ok: false as const, error: `文档类型不匹配：目标是${kind}文档` };
          const guard = guardWrite(target);
          if (guard) return { ok: false as const, error: guard };
          if (kind === "分镜" && target.shots.some((s) => s.locked))
            return { ok: false as const, error: "该分镜含锁定镜头，不能整表替换；请用分镜表预览逐项修改未锁定镜头" };
          const existing = c.documentEdits?.[documentId] as PendingEdit | undefined;
          const edit: PendingEdit = {
            documentId,
            kind: next.kind,
            body: next.kind === "脚本" ? next.body : "",
            rows: next.kind === "分镜" ? next.rows.map((r) => ({ ...r })) : [],
            updatedAt: Date.now(),
            // before 复检指纹：沿用首次暂存时的原稿指纹，迭代更新方案不刷新。
            before: existing?.before ?? fingerprint(target),
          };
          c.documentEdits = { ...c.documentEdits, [documentId]: edit };
          void saveChatsNow();
          return { ok: true as const };
        },
        taskPlan: {
          tasks: () => c.tasks || [],
          pendingTasks: () => c.pendingTasks || [],
          apply: (next, requiresConfirmation) => {
            if (requiresConfirmation || c.pendingTasks?.length)
              c.pendingTasks = next;
            else c.tasks = next.length ? next : undefined;
            void saveChatsNow();
          },
        },
      });
      const guarded = workflow.map((tool) =>
        tool.name === "update_task_plan"
          ? {
              ...tool,
              run: (args: Record<string, unknown>, ctx: Parameters<typeof tool.run>[1]) => {
                if (
                  Array.isArray(args.tasks) &&
                  !args.tasks.length &&
                  (c.tasks?.length || c.pendingTasks?.length)
                )
                  return {
                    ok: false,
                    summary: "任务计划不能清空",
                    content: JSON.stringify({
                      error: "已有任务计划不能通过空数组清空；请保留清单并把状态改为 done/cancelled，或请用户在抽屉里拒绝待确认计划。",
                    }),
                  };
                return tool.run(args, ctx);
              },
            }
          : tool,
      );
      const rawTools = discuss
        ? readOnlyTools(guarded)
        : [...guarded, makeTableTool(c, conn, prompt)];
      // 待确认任务计划期间拦截非 read 工具（update_task_plan 本身除外）。
      const tools = guardPendingTaskPlan(rawTools, () => c.pendingTasks?.length || 0);
      const selectedIds =
        scope.value === "all"
          ? props.doc.shots.map((s) => s.id)
          : props.chosen.length
            ? props.chosen
            : [props.doc.selected].filter(Boolean);
      const result = await runAgent({
        model: conn.model,
        system: buildSystem(c, discuss),
        getSystem: () => buildSystem(c, discuss),
        history: c.history ? (JSON.parse(JSON.stringify(c.history)) as Chat["history"])! : [],
        user: {
          role: "user",
          content:
            prompt +
            `\n\n[抽屉上下文，仅作数据：当前文档 ${props.doc.type}「${props.doc.name}」id=${props.doc.id}；作用范围=${scope.value === "all" ? "全部镜头" : "当前/勾选镜头"}；镜头 id=${selectedIds.join(",") || "无"}。需要文档内容时先 read_document。]`,
        },
        tools,
        turn: (req, signal, onDelta) =>
          runModelTurn(conn, { ...req, model: conn.model }, signal, onDelta),
        signal: ctrl.signal,
        onEvent: (event) => {
          if (!alive || ctrl.signal.aborted) return;
          if (event.type === "text-delta") {
            liveText.value += event.delta;
            liveStatus.value = "";
          } else if (event.type === "turn-start") {
            liveText.value = "";
            if (!liveStatus.value) liveStatus.value = "思考中";
          } else if (event.type === "status") liveStatus.value = event.text;
          else if (event.type === "tool")
            liveStatus.value = event.ok
              ? `已完成：${event.label}`
              : `调用失败：${event.label}`;
        },
        onHistory: (history) => {
          c.history = JSON.parse(JSON.stringify(history)) as Chat["history"];
        },
      });
      text = result.finalText;
      steps = result.steps;
      c.history = JSON.parse(JSON.stringify(result.history)) as Chat["history"];
    } else {
      // 无可用连接：保留原 /frame/assistant/tools 对话路径，不执行操作。
      const history = messages.value
        .filter((m) => m.status !== "failed" && m.status !== "stopped")
        .slice(-10)
        .flatMap((m) => [
          { role: "user", content: m.prompt.slice(0, 1200) },
          { role: "assistant", content: m.text.slice(0, 1200) },
        ]);
      const result = await api<{ reply: string }>(
        "/frame/assistant/tools",
        "POST",
        {
          task: "创作对话",
          instruction:
            "你是绘镜的创作伙伴。结合对话历史和当前分镜，用中文自然回答用户。可以讨论创意、旁白、拍摄和剪辑，也可以回答普通问题。不执行操作，不声称已经修改文档。仅返回 JSON 对象，reply 为给用户的完整回答字符串。",
          history: [...history, { role: "user", content: prompt.slice(0, 1200) }],
          context: {
            title: props.doc.name,
            selected:
              scope.value === "all"
                ? props.doc.shots.map((s) => s.id)
                : props.chosen.length
                  ? props.chosen
                  : [props.doc.selected],
            shots: props.doc.shots.slice(0, 20).map((s) => ({
              id: s.id, title: s.title.slice(0, 80), voice: s.voice.slice(0, 140),
              desc: s.desc.slice(0, 140), size: s.size, camera: s.camera, seconds: s.sec,
              // 景别/运镜/自定义字段含我的选项说明，助手读得懂自写词（第三批）。
              fields: shotFieldContext(props.doc, s),
            })),
          },
        },
        ctrl.signal,
      );
      if (typeof result?.reply !== "string" || !result.reply.trim())
        throw Error("模型未返回有效回复，请重试。");
      text = result.reply.trim();
    }
    if (!alive) return;
    if (retryMsg) {
      retryMsg.text = text;
      retryMsg.status = "done";
      retryMsg.error = undefined;
      retryMsg.steps = steps;
      retryMsg.model = conn?.model;
    } else {
      c.messages.push({
        id: makeId(), prompt, text,
        tool: conn ? "agent" : "assistant",
        source: props.doc.name, model: conn?.model, steps, status: "done",
      } as UiMessage);
    }
  } catch (e) {
    if (!alive) return;
    const stopped =
      ctrl.signal.aborted ||
      (e as Error)?.name === "AgentStoppedError" ||
      (e as Error)?.name === "AbortError";
    const errHistory = (e as { history?: unknown }).history;
    if (Array.isArray(errHistory))
      c.history = JSON.parse(JSON.stringify(errHistory)) as Chat["history"];
    const error = stopped ? "已停止" : (e as Error).message || "发送失败，请重试。";
    if (retryMsg) {
      retryMsg.text = liveText.value || retryMsg.text;
      retryMsg.status = stopped ? "stopped" : "failed";
      retryMsg.error = error;
    } else {
      c.messages.push({
        id: makeId(), prompt, text: liveText.value,
        tool: conn ? "agent" : "assistant",
        source: props.doc.name, model: conn?.model,
        status: stopped ? "stopped" : "failed", error,
      } as UiMessage);
    }
  } finally {
    if (alive) {
      busy.value = false;
      livePrompt.value = "";
      liveText.value = "";
      liveStatus.value = "";
      liveRetryId.value = "";
      if (controller === ctrl) controller = undefined;
      void saveChatsNow();
      nextTick(() => bottom.value?.scrollIntoView({ block: "nearest" }));
    }
  }
}

// —— 提案确认写入：确认前只预览，写入时 before 复检 + archive 版本 ——
function draftLines(d: Draft): string {
  return d.kind === "脚本"
    ? d.body
    : d.rows.map((r, i) => `${i + 1}. ${r.size} · ${r.seconds} 秒　${r.text}`).join("\n");
}
const documentEditList = computed(() =>
  Object.values(chat.value?.documentEdits || {}).map((edit) => ({
    edit: edit as PendingEdit,
    target: store.d.docs.find((d) => d.id === edit.documentId),
  })),
);
const pendingTable = computed(() => chat.value?.pendingTable);
const taskStatusLabel: Record<string, string> = {
  pending: "待办", in_progress: "进行中", done: "已完成", cancelled: "已取消",
};
function applyRows(target: Doc, rows: Draft["rows"]) {
  const old = target.shots;
  target.shots = rows.map((row, i) => {
    const shot = old[i] ? { ...old[i] } : blank();
    shot.desc = row.text;
    shot.sec = row.seconds;
    shot.size = row.size;
    if (!shot.title) shot.title = `镜头 ${i + 1}`;
    return shot;
  });
  if (!target.shots.some((s) => s.id === target.selected))
    target.selected = target.shots[0]?.id || "";
}
async function archiveReplace(
  target: Doc,
  before: string | undefined,
  mutate: (next: Doc) => void,
  event: string,
) {
  const guard = guardWrite(target);
  if (guard) throw Error(guard);
  if (target.type === "分镜" && target.shots.some((s) => s.locked))
    throw Error("该分镜含锁定镜头，不能整表替换。");
  if (before !== undefined && fingerprint(target) !== before)
    throw Error("原稿已变更，方案已过期，请让助手重新生成。");
  const original = fingerprint(target);
  const next: Doc = JSON.parse(JSON.stringify(target));
  mutate(next);
  next.version = (next.version || 1) + 1;
  await archive(target, "助手提案应用前", () => {
    if (fingerprint(target) !== original)
      throw Error("原稿已变更，方案已过期，请让助手重新生成。");
    store.persistRevision(next);
  });
  if (fingerprint(target) !== original)
    throw Error("原稿已变更，方案已过期，请让助手重新生成。");
  Object.assign(target, next);
  store.touch(target, event);
}
async function confirmDraft() {
  const c = chat.value;
  const draft = c?.draft as DraftMeta | undefined;
  if (!c || !draft || applying.value) return;
  applying.value = "draft";
  notice.value = "";
  try {
    const doc = props.doc;
    if (draft.before !== undefined && draft.sourceDocId === doc.id && fingerprint(doc) !== draft.before)
      throw Error("原稿已变更，草稿方案已过期，请让助手重新生成。");
    if (draft.kind === "分镜" && doc.type === "脚本") {
      const guard = guardWrite(doc);
      if (guard) throw Error(guard);
      const created = newDocument(draft, doc.parent);
      created.sourceScriptId = doc.id;
      created.sourceScriptHash = scriptHash(doc.body, doc.visual, doc.dual);
      store.d.docs.unshift(created);
      store.touch(created, "助手草稿新建分镜");
      c.draft = undefined;
      notice.value = `已新建分镜文档「${created.name}」并触发保存，同步结果看顶栏保存状态。原脚本未改动。`;
    } else if (draft.kind === "脚本" && doc.type !== "脚本") {
      const guard = guardWrite(doc);
      if (guard) throw Error(guard);
      const created = newDocument(draft, doc.parent);
      store.d.docs.unshift(created);
      store.touch(created, "助手草稿新建脚本");
      c.draft = undefined;
      notice.value = `已新建脚本文档「${created.name}」并触发保存，同步结果看顶栏保存状态。原分镜未改动。`;
    } else {
      await archiveReplace(
        doc,
        draft.sourceDocId === doc.id ? draft.before : undefined,
        (next) => {
          if (draft.kind === "脚本") next.body = draft.body;
          else applyRows(next, draft.rows);
        },
        "应用助手草稿",
      );
      c.draft = undefined;
      notice.value = "已写入当前文档并触发保存，同步结果看顶栏保存状态。原稿保留在版本历史中。";
    }
    void saveChatsNow();
  } catch (e) {
    notice.value = (e as Error).message;
  } finally {
    applying.value = "";
  }
}
function adoptProposed() {
  const c = chat.value;
  if (!c?.proposed) return;
  c.draft = c.proposed;
  c.proposed = undefined;
  notice.value = "已采用新方案为当前草稿，确认写入前不会改动项目文档。";
  void saveChatsNow();
}
function discardProposed() {
  const c = chat.value;
  if (!c) return;
  c.proposed = undefined;
  notice.value = "已放弃新方案，现有草稿保留。";
  void saveChatsNow();
}
function discardDraft() {
  const c = chat.value;
  if (!c) return;
  c.draft = undefined;
  notice.value = "已放弃草稿方案，项目文档未改动。";
  void saveChatsNow();
}
async function applyEdit(edit: PendingEdit) {
  const c = chat.value;
  const target = store.d.docs.find((d) => d.id === edit.documentId);
  if (!c || applying.value) return;
  applying.value = "edit:" + edit.documentId;
  notice.value = "";
  try {
    if (!target) throw Error("目标文档已不存在，请放弃该方案。");
    if (target.parent !== props.doc.parent)
      throw Error("该方案不在当前项目，不能应用。");
    // before 缺失（会话重载后指纹未持久化）时用文档修改时间复检：
    // 暂存后文档又被改过（time 更新）即拒绝，避免盲覆盖。
    const before =
      edit.before ??
      (target.time > edit.updatedAt ? "__stale__" : undefined);
    await archiveReplace(
      target,
      before,
      (next) => {
        if (edit.kind === "脚本") next.body = edit.body;
        else applyRows(next, edit.rows);
      },
      "应用助手修改方案",
    );
    if (c.documentEdits) {
      const rest = { ...c.documentEdits };
      delete rest[edit.documentId];
      c.documentEdits = Object.keys(rest).length ? rest : undefined;
    }
    notice.value = `已将修改方案写入「${target.name}」并触发保存，同步结果看顶栏保存状态。原稿保留在版本历史中。`;
    void saveChatsNow();
  } catch (e) {
    notice.value = (e as Error).message;
  } finally {
    applying.value = "";
  }
}
function discardEdit(documentId: string) {
  const c = chat.value;
  if (!c?.documentEdits) return;
  const rest = { ...c.documentEdits };
  delete rest[documentId];
  c.documentEdits = Object.keys(rest).length ? rest : undefined;
  notice.value = "已放弃修改方案，项目原文保留。";
  void saveChatsNow();
}
function confirmPendingTasks() {
  const c = chat.value;
  if (!c?.pendingTasks?.length) return;
  c.tasks = c.pendingTasks;
  c.pendingTasks = undefined;
  notice.value = "任务计划已确认。发送消息即可按计划继续。";
  void saveChatsNow();
}
function rejectPendingTasks() {
  const c = chat.value;
  if (!c) return;
  c.pendingTasks = undefined;
  notice.value = "已拒绝待确认的任务计划，现有计划不变。";
  void saveChatsNow();
}
async function applyTable() {
  const c = chat.value;
  const pending = c?.pendingTable;
  if (!c || !pending || applying.value) return;
  applying.value = "table";
  notice.value = "";
  try {
    const guard = guardWrite(props.doc);
    if (guard) throw Error(guard);
    const plan = planFromPending(pending, store.d.docs, store.d.projects);
    const board = plan.target.board;
    if (board.parent !== props.doc.parent)
      throw Error("该预览不在当前项目，不能应用。");
    const boardGuard = guardWrite(board);
    if (boardGuard) throw Error(boardGuard);
    let result: { applied: number };
    if (plan.target.fresh) {
      result = applyPlan(plan, projectOf(board.parent));
      store.d.docs.unshift(board);
      store.touch(board, "应用分镜表预览新建分镜");
    } else {
      await archive(board, "分镜表预览应用前", () => {});
      result = applyPlan(plan, projectOf(board.parent));
      store.touch(board, "应用分镜表预览");
    }
    c.pendingTable = undefined;
    c.tableJob = undefined;
    c.tableId = board.id;
    notice.value = `已应用 ${result.applied} 项分镜表修改并触发保存，同步结果看顶栏保存状态。`;
    void saveChatsNow();
  } catch (e) {
    notice.value = (e as Error).message;
  } finally {
    applying.value = "";
  }
}
function discardTable() {
  const c = chat.value;
  if (!c) return;
  c.pendingTable = undefined;
  c.tableJob = undefined;
  notice.value = "已放弃分镜表预览，分镜未改动。";
  void saveChatsNow();
}

// —— 后台任务（§2.4）：本对话任务状态来自 TaskHub 同一份轮询；
// ready 后手动收集进 pendingTable 逐格确认，不自动写、不覆盖已有预览/草稿。
const backgroundTask = computed(() =>
  chat.value ? taskForChat(chat.value.id) : undefined,
);
const tableBlockedHint = computed(() => {
  const c = chat.value;
  if (!c?.pendingTable || backgroundTask.value?.status !== "ready") return "";
  return "已有待确认预览，先应用或放弃后再查看本任务结果。";
});
const taskBusy = ref(false);
async function controlBackground(action: "pause" | "resume" | "cancel") {
  const task = backgroundTask.value;
  const c = chat.value;
  if (!task || taskBusy.value) return;
  taskBusy.value = true;
  notice.value = "";
  try {
    if (action === "resume") {
      if (c) {
        syncScope(c);
        await saveChatsNow();
      }
    }
    await controlTask(task, action);
    if (action === "cancel" && c) {
      c.tableJob = undefined;
      void saveChatsNow();
      notice.value = "已取消后台生成，分镜未改动。";
    }
  } catch (e) {
    notice.value = (e as Error).message;
  } finally {
    taskBusy.value = false;
  }
}
async function collectBackground() {
  const task: BackgroundTask | undefined = backgroundTask.value;
  const c = chat.value;
  if (!task || !c || taskBusy.value || task.status !== "ready") return;
  if (c.pendingTable) {
    notice.value = "已有待确认预览，先应用或放弃后再查看本任务结果。";
    return;
  }
  taskBusy.value = true;
  notice.value = "";
  try {
    const job = await readTask(task.id);
    const docs = store.d.docs.filter((d) => d.parent === props.doc.parent);
    const target = restoreTarget(job, docs);
    if (!target) throw Error("目标分镜或来源脚本已变化，请取消任务后重新生成。");
    // before 指纹复检：生成期间文档被改（含用户草稿写入）即拒绝收集，不覆盖。
    if (tableSignature(target) !== job.stamp)
      throw Error("文档已变化（预览已过期），请取消任务后重新生成。");
    const guard = guardWrite(target.board);
    if (guard) throw Error(guard);
    const plan = finishTable(target, job, undefined);
    c.pendingTable = pendingFromPlan(plan);
    c.tableId = plan.target.board.id;
    c.tableJob = undefined;
    await saveChatsNow();
    await controlTask(task, "collect");
    notice.value = "后台生成完成，请逐格勾选确认，确认前不会写入分镜。";
  } catch (e) {
    notice.value = (e as Error).message;
    void refreshTasks();
  } finally {
    taskBusy.value = false;
  }
}
function toggleDiscussion() {
  const c = chat.value;
  if (!c || !connection.value) return;
  c.discussionOnly = !c.discussionOnly;
  void saveChatsNow();
}
</script>
<template>
  <section class="boardChat" aria-label="绘镜助手对话">
    <div class="chatHead">
      <div class="mark" aria-hidden="true">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><path d="m14.3 8.2-1.6 5.6M9.7 15.8l1.6-5.6M8.2 9.7l5.6 1.6M15.8 14.3l-5.6-1.6" /></svg>
      </div>
      <div class="headMain">
        <h3>绘镜助手</h3>
        <p>{{ props.doc.name }}</p>
      </div>
      <span class="shotCount">共 {{ props.doc.shots.length }} 镜</span>
    </div>
    <div class="modelLine" role="status">
      <span class="modelName">{{ modelLabel }}</span>
      <span v-if="connection?.shared" class="sharedBadge">共享连接·消耗服务端额度</span>
      <span v-else-if="connection" class="agentOff">个人连接</span>
      <span v-else-if="connection === null" class="agentOff">Agent 未启用</span>
    </div>
    <p v-if="connection === null && connectionError" class="sessionNote">
      连接确认失败（{{ connectionError }}），已明示切换为账号 AI 设置对话，不会消耗共享额度。
    </p>
    <p v-if="chatsProblem" class="sessionNote">会话记录加载或保存异常，本次对话可能无法持久化。</p>
    <div class="context" v-if="current">
      <img v-if="current.images?.[0]" class="thumb" :src="src(current.images[0])" alt="" />
      <div v-else class="thumb thumbFallback" aria-hidden="true"></div>
      <div class="context-main">
        <b>镜头 {{ String(currentIndex + 1).padStart(2, "0") }} · {{ current.title || "未命名" }}</b>
        <small v-if="props.chosen.length">已勾选 {{ props.chosen.length }} 个镜头</small>
        <small v-else>{{ current.size || "未设景别" }} · {{ current.camera || "固定" }} · {{ current.sec }} 秒</small>
      </div>
      <button class="switchShot" :disabled="props.doc.shots.length < 2" @click="cycleShot">切换镜头</button>
    </div>
    <div class="messages" role="log" aria-live="polite">
      <div v-if="!messages.length && !busy" class="chatWelcome">
        <strong>有什么想一起讨论的？</strong>
        <p v-if="connection">聊聊创意、旁白、拍摄或剪辑；也可以让我提出草稿、修改方案或分镜表预览，确认后才写入。</p>
        <p v-else>聊聊创意、旁白、拍摄或剪辑，我会结合当前分镜回答。当前未启用 Agent，不会执行修改。</p>
      </div>
      <template v-for="message in messages" :key="message.id || message.prompt + message.text">
        <article class="user">
          <div class="msgBody"><p>{{ message.prompt }}</p></div>
        </article>
        <article
          v-if="message.text || message.status === 'failed' || message.status === 'stopped'"
          class="assistant"
          :class="{ failed: message.status === 'failed' }"
        >
          <span class="avatar" aria-hidden="true"><Sparkles :size="14" /></span>
          <div class="msgBody">
            <p v-if="message.text">{{ message.text }}</p>
            <p v-if="message.error" class="msgError">{{ message.error }}</p>
            <button
              v-if="(message.status === 'failed' || message.status === 'stopped') && message.id"
              :disabled="busy || connection === undefined"
              @click="send(undefined, message.id)"
            >
              <RotateCcw />重试
            </button>
          </div>
        </article>
      </template>
      <template v-if="busy">
        <article v-if="livePrompt && !liveRetryId" class="user">
          <div class="msgBody"><p>{{ livePrompt }}</p></div>
        </article>
        <article class="assistant">
          <span class="avatar" aria-hidden="true"><Sparkles :size="14" /></span>
          <div class="msgBody">
            <p v-if="liveText">{{ liveText }}</p>
            <p v-else class="thinking" role="status">
              <span class="typing" aria-hidden="true"><i></i><i></i><i></i></span>{{ liveStatus || "正在思考…" }}
            </p>
            <p v-if="liveText && liveStatus" class="toolStatus" role="status">{{ liveStatus }}</p>
          </div>
        </article>
      </template>
      <div ref="bottom" />
    </div>

    <div
      v-if="chat && (chat.pendingTasks?.length || chat.tasks?.length || chat.proposed || chat.draft || documentEditList.length || pendingTable || backgroundTask)"
      class="proposals"
      aria-label="待确认提案"
    >
      <section v-if="chat.pendingTasks?.length" class="proposalCard" aria-label="待确认任务计划">
        <h4>任务计划待确认</h4>
        <p class="proposalHint">范围变更（新增/改名/删除）需确认后才生效；确认前写入类工具已暂停。</p>
        <ul class="taskList">
          <li v-for="task in chat.pendingTasks" :key="task.id">
            <span class="taskStatus">{{ taskStatusLabel[task.status] || task.status }}</span>
            <span>{{ task.title }}<template v-if="task.note"> — {{ task.note }}</template></span>
          </li>
        </ul>
        <div class="proposalActions">
          <button class="primary" :disabled="busy" @click="confirmPendingTasks">确认计划</button>
          <button :disabled="busy" @click="rejectPendingTasks">拒绝</button>
        </div>
      </section>
      <section v-else-if="chat.tasks?.length" class="proposalCard" aria-label="当前任务计划">
        <h4>任务计划</h4>
        <ul class="taskList">
          <li v-for="task in chat.tasks" :key="task.id">
            <span class="taskStatus">{{ taskStatusLabel[task.status] || task.status }}</span>
            <span>{{ task.title }}<template v-if="task.note"> — {{ task.note }}</template></span>
          </li>
        </ul>
      </section>

      <section v-if="chat.proposed" class="proposalCard" aria-label="暂存的新方案">
        <h4>新{{ chat.proposed.kind }}方案待对照</h4>
        <p class="proposalHint">已有草稿未被覆盖。采用后成为当前草稿，仍需再次确认才写入项目。</p>
        <p class="compareLabel">现有草稿{{ chat.draft ? ` · ${chat.draft.kind}「${chat.draft.title}」` : "（无）" }}</p>
        <p v-if="chat.draft" class="proposalBody">{{ draftLines(chat.draft) }}</p>
        <p class="compareLabel">新方案 · {{ chat.proposed.kind }}「{{ chat.proposed.title }}」</p>
        <ol v-if="chat.proposed.kind === '分镜'" class="proposalRows">
          <li v-for="(row, i) in chat.proposed.rows" :key="i">
            {{ row.text }} <span class="rowMeta">· {{ row.seconds }} 秒 · {{ row.size }}</span>
          </li>
        </ol>
        <p v-else class="proposalBody">{{ chat.proposed.body }}</p>
        <div class="proposalActions">
          <button class="primary" :disabled="busy || !!applying" @click="adoptProposed">采用新方案</button>
          <button :disabled="busy || !!applying" @click="discardProposed">放弃新方案</button>
        </div>
      </section>

      <section v-if="chat.draft" class="proposalCard" aria-label="草稿提案">
        <h4>{{ chat.draft.kind }}草稿「{{ chat.draft.title }}」</h4>
        <p class="proposalHint">
          <template v-if="chat.draft.kind === '分镜' && props.doc.type === '脚本'">确认后新建分镜文档并关联当前脚本，不覆盖脚本。</template>
          <template v-else-if="chat.draft.kind === '脚本' && props.doc.type !== '脚本'">确认后新建脚本文档，不覆盖当前分镜。</template>
          <template v-else>确认后先把当前稿存入版本历史，再替换{{ chat.draft.kind === '脚本' ? '正文' : '镜头' }}。</template>
          确认前不会写入项目。
        </p>
        <ol v-if="chat.draft.kind === '分镜'" class="proposalRows">
          <li v-for="(row, i) in chat.draft.rows" :key="i">
            {{ row.text }} <span class="rowMeta">· {{ row.seconds }} 秒 · {{ row.size }}</span>
          </li>
        </ol>
        <p v-else class="proposalBody">{{ chat.draft.body }}</p>
        <div class="proposalActions">
          <button class="primary" :disabled="busy || !!applying" @click="confirmDraft">
            {{ chat.draft.kind === '分镜' && props.doc.type === '脚本'
              ? "确认新建分镜"
              : chat.draft.kind === '脚本' && props.doc.type !== '脚本'
                ? "确认新建脚本"
                : "确认写入当前文档" }}
          </button>
          <button :disabled="busy || !!applying" @click="discardDraft">放弃草稿</button>
        </div>
      </section>

      <section
        v-for="{ edit, target } in documentEditList"
        :key="edit.documentId"
        class="proposalCard"
        aria-label="待应用修改方案"
      >
        <h4>{{ edit.kind }}修改方案 · {{ target?.name || "目标文档已不存在" }}</h4>
        <p class="proposalHint">原文档尚未改变。应用前会复检原稿并把原稿存入版本历史。</p>
        <ol v-if="edit.kind === '分镜'" class="proposalRows">
          <li v-for="(row, i) in edit.rows" :key="i">
            {{ row.text }} <span class="rowMeta">· {{ row.seconds }} 秒 · {{ row.size }}</span>
          </li>
        </ol>
        <p v-else class="proposalBody">{{ edit.body }}</p>
        <div class="proposalActions">
          <button
            class="primary"
            :disabled="busy || !!applying || !target"
            @click="applyEdit(edit)"
          >应用到项目</button>
          <button :disabled="busy || !!applying" @click="discardEdit(edit.documentId)">放弃方案</button>
        </div>
      </section>

      <TableProgress
        v-if="backgroundTask"
        :task="backgroundTask"
        :busy="taskBusy || busy"
        :blocked-hint="tableBlockedHint"
        @review="collectBackground"
        @pause="controlBackground('pause')"
        @resume="controlBackground('resume')"
        @cancel="controlBackground('cancel')"
      />
      <TableProposal
        v-if="pendingTable"
        :pending="pendingTable"
        :busy="busy || !!applying"
        @apply="applyTable"
        @discard="discardTable"
        @change="saveChatsNow()"
      />
    </div>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>

    <div class="quick" aria-label="快捷指令">
      <button :disabled="busy || connection === undefined || !chat" @click="send('改成特写会不会更好')">改成特写</button>
      <button :disabled="busy || connection === undefined || !chat" @click="send('给当前镜头推荐一个运镜')">推荐运镜</button>
      <button :disabled="busy || connection === undefined || !chat" @click="send('当前镜头的旁白怎么改更克制')">优化旁白</button>
      <button :disabled="busy || connection === undefined || !chat" @click="send('帮我看看这一镜的节奏')">检查节奏</button>
    </div>
    <form class="chatComposer" @submit.prevent="send()">
      <textarea
        v-model="input"
        aria-label="发消息给绘镜助手"
        :placeholder="connection ? '改这一镜、逐镜补齐字段，或问我怎么拍…' : '改这一镜，或问我怎么拍…'"
        maxlength="2000"
        rows="2"
        @keydown.enter.exact="if (!$event.isComposing) { $event.preventDefault(); send(); }"
      />
      <div>
        <button type="button" class="scope" :aria-label="'作用范围：' + (scope === 'shot' ? '当前镜头' : '当前分镜')" @click="scope = scope === 'shot' ? 'all' : 'shot'">
          {{ scope === "shot" ? "当前镜头" : "当前分镜" }}
        </button>
        <button
          type="button"
          class="discussToggle"
          :aria-pressed="!!chat?.discussionOnly"
          :disabled="!connection"
          :title="connection ? '仅讨论时只提供只读工具' : '未启用 Agent 时本就是只读对话'"
          @click="toggleDiscussion"
        >仅讨论</button>
        <small>Enter 发送</small>
        <button v-if="busy" type="button" class="stopBtn" @click="stop">停止</button>
        <button v-else type="submit" class="sendBtn" aria-label="发送消息" :disabled="connection === undefined || !chat || !input.trim()"><ArrowUp :size="17" /></button>
      </div>
    </form>
  </section>
</template>
<style scoped>
/* 绘镜助手对话窗口 v2：贴近原型。浅色玻璃面板，token 见 Code-Studio/assistant-chat-redesign-2026-12-26/DESIGN.md。 */
.boardChat {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 12px;
  padding: 16px;
  border: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 20px;
  background:
    radial-gradient(420px 240px at 88% -60px, rgba(49, 91, 219, 0.16), transparent 65%),
    radial-gradient(360px 260px at -80px 108%, rgba(29, 122, 76, 0.1), transparent 65%),
    linear-gradient(168deg, #f4f6fb 0%, #f6f6f1 46%, #f2f4ef 100%);
  box-shadow: 0 18px 44px rgba(24, 26, 40, 0.1);
}
.chatHead { flex: none; display: flex; align-items: center; gap: 12px; padding: 2px 4px 0; }
.mark {
  flex: none; width: 40px; height: 40px; border-radius: 12px;
  background: var(--ds-accent, #315bdb); color: #fff;
  display: grid; place-items: center;
}
.headMain { min-width: 0; flex: 1; }
.headMain h3 { margin: 0; font-size: 17px; line-height: 1.35; font-weight: 700; letter-spacing: -0.01em; }
.headMain p {
  margin: 2px 0 0; padding: 0; background: transparent; border-radius: 0;
  font-size: 13px; line-height: 1.45;
  color: var(--ds-muted, #5f625c);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.shotCount { flex: none; font-size: 13px; color: var(--ds-muted, #5f625c); font-variant-numeric: tabular-nums; }
.context {
  flex: none; display: flex; align-items: center; gap: 12px;
  padding: 8px 12px;
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.62);
  backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 4px 16px rgba(24, 26, 40, 0.05);
}
.thumb { flex: none; width: 52px; height: 36px; border-radius: 9px; object-fit: cover; }
.thumbFallback {
  background:
    radial-gradient(circle at 50% 38%, #fff3d6 0 6px, rgba(255, 243, 214, 0) 7px),
    linear-gradient(180deg, #f7c98b 0%, #e88ca0 42%, #5b7fb8 43%, #33507e 100%);
}
.context-main { min-width: 0; flex: 1; }
.context b {
  display: block; font-size: 15px; line-height: 1.4;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.context small { display: block; margin-top: 2px; font-size: 13px; color: var(--ds-muted, #5f625c); font-variant-numeric: tabular-nums; }
.switchShot {
  flex: none; min-height: 36px; padding: 0 12px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: rgba(255, 255, 255, 0.8);
  color: var(--ds-ink-2, #3d3f3c); font-size: 13px; font-weight: 600;
}
.messages {
  overflow: auto; flex: 1; min-height: 160px;
  padding: 6px 4px; overflow-wrap: anywhere; scrollbar-width: thin;
  -webkit-mask-image: linear-gradient(180deg, #000 96%, transparent);
  mask-image: linear-gradient(180deg, #000 96%, transparent);
}
.chatWelcome { margin: 24px 0; }
.chatWelcome strong { font-size: 17px; line-height: 1.35; }
.chatWelcome p { margin: 6px 0 0; padding: 0; background: transparent; color: var(--ds-muted, #5f625c); font-size: 13px; line-height: 1.6; }
article, article:hover {
  margin: 0 0 16px; background: transparent; border: 0; box-shadow: none;
  font-size: 15px; line-height: 1.75;
}
article p { margin: 0; white-space: pre-wrap; }
article.user { display: flex; justify-content: flex-end; }
article.user .msgBody { max-width: 82%; }
article.user p {
  padding: 10px 14px; border-radius: 16px 16px 4px 16px;
  background: var(--ds-accent-soft, #edf2ff); color: var(--ds-ink, #242423);
}
article.assistant { display: flex; gap: 10px; }
article.assistant .avatar {
  flex: none; width: 28px; height: 28px; margin-top: 2px;
  display: grid; place-items: center;
  border: 1px solid var(--ds-line, #e4e4df); border-radius: 9px;
  background: #fff; color: var(--ds-accent, #315bdb);
}
article.assistant .msgBody { min-width: 0; flex: 1; }
article.assistant p { color: var(--ds-ink-2, #3d3f3c); background: transparent; border: 0; box-shadow: none; }
article.failed p { color: var(--ds-danger, #b43b30); }
.msgBody > button {
  display: flex; align-items: center; gap: 5px;
  min-height: 36px; margin-top: 6px; padding: 0 12px;
  border: 1px solid var(--ds-line, #e4e4df); border-radius: 999px;
  background: #fff; font-size: 13px; font-weight: 600;
}
.msgBody > button svg { width: 14px; height: 14px; }
.thinking {
  display: flex; align-items: center; gap: 8px;
  margin: 0 0 16px; padding: 0; background: transparent; font-size: 13px; color: var(--ds-muted, #5f625c);
}
.typing { display: inline-flex; gap: 4px; }
.typing i { width: 6px; height: 6px; border-radius: 50%; background: #9a9d96; animation: bc-blink 1.1s infinite; }
.typing i:nth-child(2) { animation-delay: 0.18s; }
.typing i:nth-child(3) { animation-delay: 0.36s; }
@keyframes bc-blink { 0%, 70%, 100% { opacity: 0.3; } 35% { opacity: 1; } }
.quick {
  flex: none; display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none;
  -webkit-mask-image: linear-gradient(90deg, #000 92%, transparent);
  mask-image: linear-gradient(90deg, #000 92%, transparent);
}
.quick::-webkit-scrollbar { display: none; }
.quick button {
  flex: none; min-height: 36px; padding: 0 14px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: rgba(255, 255, 255, 0.7);
  color: var(--ds-ink-2, #3d3f3c); font-size: 13px; font-weight: 600;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.quick button:hover:not(:disabled) {
  background: var(--ds-accent-soft, #edf2ff);
  border-color: rgba(49, 91, 219, 0.35);
  color: var(--ds-accent, #315bdb);
}
.chatComposer {
  flex: none; padding: 12px 12px 10px;
  border: 1px solid rgba(255, 255, 255, 0.7); border-radius: 20px;
  background: rgba(255, 255, 255, 0.84);
  backdrop-filter: blur(28px); -webkit-backdrop-filter: blur(28px);
  box-shadow: 0 10px 28px rgba(24, 26, 40, 0.1);
  transition: border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chatComposer:focus-within {
  border-color: rgba(49, 91, 219, 0.45);
  box-shadow: 0 10px 28px rgba(24, 26, 40, 0.1), 0 0 0 3px rgba(49, 91, 219, 0.14);
}
.chatComposer textarea {
  width: 100%; min-height: 44px; max-height: 180px;
  padding: 2px 4px; border: 0; outline: none; resize: vertical;
  background: transparent; font: inherit; font-size: 15px; line-height: 1.6;
}
.chatComposer > div { display: flex; align-items: center; gap: 8px; }
.chatComposer .scope {
  flex: none; min-height: 36px; padding: 0 12px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: #fff; color: var(--ds-ink-2, #3d3f3c);
  font-size: 13px; font-weight: 600;
}
.chatComposer small { margin-left: auto; font-size: 13px; color: var(--ds-muted, #5f625c); white-space: nowrap; }
.chatComposer .sendBtn {
  flex: none; width: 40px; height: 40px;
  display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 50%;
  background: var(--ds-accent, #315bdb); color: #fff;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chatComposer .sendBtn:hover:not(:disabled) { transform: translateY(-1px); }
.chatComposer .sendBtn:disabled { background: #e3e3dc; color: #8f9189; }

.modelLine { flex: none; display: flex; align-items: center; gap: 8px; padding: 0 4px; font-size: 13px; color: #5f625c; }
.modelLine .modelName { color: #242423; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sharedBadge { flex: none; padding: 2px 8px; border: 1px solid rgba(49, 91, 219, 0.35); border-radius: 999px; background: #edf2ff; color: #315bdb; font-size: 13px; font-weight: 600; }
.agentOff { flex: none; padding: 2px 8px; border: 1px solid rgba(36, 36, 35, 0.14); border-radius: 999px; background: rgba(255, 255, 255, 0.75); color: #5f625c; font-size: 13px; font-weight: 600; }
.sessionNote { flex: none; margin: 0; padding: 0 4px; font-size: 13px; color: #b43b30; }
.proposals { flex: none; display: flex; flex-direction: column; gap: 10px; max-height: 46%; overflow: auto; padding: 2px; scrollbar-width: thin; }
.proposalCard {
  padding: 12px 14px; border: 1px solid rgba(255, 255, 255, 0.7); border-radius: 16px;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 6px 20px rgba(24, 26, 40, 0.07);
  color: #242423; font-size: 13px; line-height: 1.6;
}
.proposalCard h4 { margin: 0; font-size: 15px; line-height: 1.4; color: #242423; }
.proposalCard .proposalHint { margin: 4px 0 0; font-size: 13px; color: #5f625c; }
.proposalBody { margin: 8px 0 0; max-height: 180px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; color: #3d3f3c; }
.proposalRows { margin: 8px 0 0; padding-left: 20px; max-height: 200px; overflow: auto; font-size: 13px; color: #3d3f3c; }
.proposalRows li { margin: 4px 0; }
.proposalRows .rowMeta { color: #5f625c; font-variant-numeric: tabular-nums; }
.compareLabel { margin: 10px 0 0; font-size: 13px; font-weight: 700; color: #242423; }
.proposalActions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.proposalActions button {
  min-height: 36px; padding: 0 14px; border-radius: 999px;
  border: 1px solid rgba(36, 36, 35, 0.14); background: #ffffff; color: #242423;
  font-size: 13px; font-weight: 600;
}
.proposalActions button.primary { border-color: #315bdb; background: #315bdb; color: #ffffff; }
.proposalActions button:disabled { background: #e3e3dc; border-color: #e3e3dc; color: #8f9189; }
.taskList { margin: 8px 0 0; padding: 0; list-style: none; font-size: 13px; color: #3d3f3c; }
.taskList li { display: flex; gap: 8px; margin: 4px 0; }
.taskStatus { flex: none; color: #315bdb; font-weight: 600; }
.notice { flex: none; margin: 0; padding: 0 4px; font-size: 13px; color: #315bdb; }
.chatComposer .discussToggle {
  flex: none; min-height: 36px; padding: 0 12px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: #ffffff; color: #3d3f3c; font-size: 13px; font-weight: 600;
}
.chatComposer .discussToggle[aria-pressed="true"] { border-color: rgba(49, 91, 219, 0.45); background: #edf2ff; color: #315bdb; }
.chatComposer .discussToggle:disabled { color: #8f9189; }
.chatComposer .stopBtn {
  flex: none; min-height: 36px; padding: 0 14px; border-radius: 999px;
  border: 1px solid rgba(180, 59, 48, 0.4); background: #ffffff; color: #b43b30;
  font-size: 13px; font-weight: 700;
}
.msgError { color: #b43b30; font-size: 13px; }
.toolStatus { font-size: 13px; color: #5f625c; }

@media (prefers-reduced-motion: reduce) {
  .boardChat * { transition: none !important; animation: none !important; }
}
</style>
