import type { AgentMessage, ToolSchema } from "./agentTypes";

/** DSH-style deterministic pruning budgets for oversized tool results. */
export const TOOL_RESULT_THRESHOLD = 8192;
export const TOOL_RESULT_HEAD = 4096;
export const TOOL_RESULT_TAIL = 1024;
export const TOOL_PRUNE_MARKER =
  "\n\n[... 工具结果中间部分已裁剪以节省上下文；如确需完整内容，请缩小范围重新读取 ...]\n\n";
export const CLEARED_TOOL_MARKER =
  "[较早的工具结果已清理以节省上下文。如仍需该信息，请重新调用对应工具。]";
export const SUMMARY_OPEN = "<compacted-summary>";
export const SUMMARY_CLOSE = "</compacted-summary>";
export const SUMMARY_MAX_TOKENS = 2048;
export const CHECKPOINT_PREAMBLE =
  "这是自动生成的上下文检查点，用于压缩更早的对话以释放上下文。请将其视为已确认的背景信息，直接从后续消息继续任务，不要复述、回应或提及此检查点。";

/** Codex / DSH style checkpoint prompt; delivered as the final user message. */
export const COMPACTION_INSTRUCTION = [
  "你正在执行上下文检查点压缩（CONTEXT CHECKPOINT COMPACTION）。请为即将接手任务的另一个模型撰写交接摘要。",
  "",
  "必须包含：",
  "- 当前进度与已经做出的关键决定",
  "- 重要上下文、约束与用户偏好（例如工作范围、只读/可写项目、当前草稿状态）",
  "- 尚未完成的事项与明确的下一步",
  "- 如果存在任务计划（update_task_plan 维护的任务清单），逐项保留任务标题、当前状态与关键备注，不要丢失进行中或待办任务",
  "- 继续工作所需的关键数据、示例或引用（如文档 ID、标题、镜头编号、模型 ID）",
  "",
  "要求：简洁、结构化、使用中文；只输出摘要正文，不要调用任何工具。",
  `- 如对话中已有 ${SUMMARY_OPEN} 块，请保留其中仍然成立的事实，并与新信息合并更新，不要照抄旧摘要。`,
].join("\n");

export function compactionInstruction(previous = ""): string {
  const prev = (previous || "").trim();
  if (!prev) return COMPACTION_INSTRUCTION;
  return (
    COMPACTION_INSTRUCTION +
    `\n\n以下是之前分段已生成的交接摘要。请保留其中仍然成立的事实，并与本段新信息合并更新：\n${SUMMARY_OPEN}\n${prev}\n${SUMMARY_CLOSE}`
  );
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let ascii = 0,
    other = 0;
  for (const ch of text) {
    const point = ch.codePointAt(0)!;
    if (point < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 3.5 + other * 1.15);
}

export function estimateMessageTokens(message: AgentMessage): number {
  let total = 6 + estimateTokens(message.content || "");
  if (message.role === "assistant" && message.toolCalls?.length) {
    for (const call of message.toolCalls)
      total +=
        8 +
        estimateTokens(call.name || "") +
        estimateTokens(JSON.stringify(call.arguments ?? {}));
  }
  if (message.toolCallId) total += 4;
  if (message.name) total += estimateTokens(message.name);
  return total;
}

export function estimateRequestTokens(
  system: string,
  messages: AgentMessage[],
  tools: ToolSchema[] = [],
): number {
  const base = estimateTokens(system || "") + 12;
  const schema = tools.length ? estimateTokens(JSON.stringify(tools)) + 16 : 0;
  return messages.reduce(
    (sum, message) => sum + estimateMessageTokens(message),
    base + schema,
  );
}

/** Conservative planning budgets; provider errors still trigger forced compaction. */
export function contextWindowFor(model: string): number {
  const m = (model || "").toLowerCase();
  if (/gemini/.test(m)) return 1_000_000;
  if (/deepseek-v4|deepseek-v3/.test(m)) return 512_000;
  if (/gpt-5|gpt-6|gpt-4\.1|gpt-4o/.test(m)) return 200_000;
  if (/claude/.test(m)) return 180_000;
  if (/kimi|moonshot|qwen|glm|grok|minimax|mimo|hy4|longcat|step-|nemotron|mistral/.test(m))
    return 128_000;
  return 64_000;
}

export type ContextBudget = {
  window: number;
  reserved: number;
  threshold: number;
  hard: number;
  retain: number;
};

export function budgetFor(
  model: string,
  maxOutput = 4096,
  override: Partial<ContextBudget> = {},
): ContextBudget {
  const window = contextWindowFor(model);
  const reserved = Math.max(512, maxOutput);
  const usable = Math.max(2048, window - reserved);
  const headroom = Math.min(16384, Math.max(0, Math.floor(usable * 0.08)));
  const threshold = Math.max(
    1024,
    Math.min(Math.floor(usable * 0.8), usable - headroom),
  );
  const hard = Math.max(threshold + 128, Math.floor(usable * 0.94));
  const retain = Math.max(256, Math.floor(usable * 0.16));
  return { window, reserved, threshold, hard, retain, ...override };
}

export function pruneToolResultContent(content: string): {
  content: string;
  pruned: boolean;
} {
  const text = content || "";
  const chars = Array.from(text);
  if (chars.length <= TOOL_RESULT_THRESHOLD)
    return { content: text, pruned: false };
  return {
    content:
      chars.slice(0, TOOL_RESULT_HEAD).join("") +
      TOOL_PRUNE_MARKER +
      chars.slice(chars.length - TOOL_RESULT_TAIL).join(""),
    pruned: true,
  };
}

/** Clear older tool results while preserving the latest ones and all tool-call IDs. */
export function microcompactToolResults(
  messages: AgentMessage[],
  keepRecent = 3,
): { messages: AgentMessage[]; cleared: number } {
  const out = [...messages];
  let seen = 0,
    cleared = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    const message = out[i];
    if (message.role !== "tool") continue;
    seen++;
    if (
      seen > keepRecent &&
      message.content !== CLEARED_TOOL_MARKER &&
      message.content !== ""
    ) {
      out[i] = { ...message, content: CLEARED_TOOL_MARKER };
      cleared++;
    }
  }
  return { messages: out, cleared };
}

/**
 * Whether a cut immediately before messages[index] keeps every assistant
 * tool call paired with its following tool results (DSH tool-pairing rule).
 */
export function balanceAtCuts(messages: AgentMessage[]): boolean[] {
  const balanced = new Array<boolean>(messages.length + 1).fill(false);
  balanced[0] = true;
  let open = 0;
  messages.forEach((message, index) => {
    if (message.role === "assistant")
      open += message.toolCalls?.length ?? 0;
    else if (message.role === "tool") open -= 1;
    if (open < 0) open = 0;
    balanced[index + 1] = open === 0;
  });
  return balanced;
}

/** Pick a balanced cut that retains a recent verbatim tail of at least retainTokens. */
export function selectCompactionCut(
  messages: AgentMessage[],
  retainTokens: number,
): number {
  if (messages.length < 2) return 0;
  const balanced = balanceAtCuts(messages);
  let accumulated = 0,
    cut = messages.length - 1;
  for (let i = messages.length - 1; i >= 0; i--) {
    accumulated += estimateMessageTokens(messages[i]);
    cut = i;
    if (accumulated >= retainTokens) break;
  }
  while (cut > 0 && !balanced[cut]) cut--;
  return cut > 0 ? cut : 0;
}

export function splitBalancedChunks(
  messages: AgentMessage[],
  maxTokens: number,
): AgentMessage[][] {
  if (!messages.length) return [];
  const balanced = balanceAtCuts(messages);
  const chunks: AgentMessage[][] = [];
  let start = 0;
  const limit = Math.max(128, maxTokens);
  while (start < messages.length) {
    let accumulated = 0,
      lastCut = -1;
    for (let i = start; i < messages.length; i++) {
      accumulated += estimateMessageTokens(messages[i]);
      if (balanced[i + 1]) lastCut = i + 1;
      if (accumulated >= limit && lastCut > start) break;
    }
    const end = lastCut > start ? lastCut : messages.length;
    chunks.push(messages.slice(start, end));
    start = end;
  }
  return chunks;
}

function clipTextToTokens(text: string, maxTokens: number): string {
  const source = text || "";
  if (estimateTokens(source) <= maxTokens) return source;
  const points = Array.from(source);
  const tokenBudget = Math.max(32, maxTokens);
  let low = 0,
    high = points.length,
    headChars = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (estimateTokens(points.slice(0, mid).join("")) <= tokenBudget * 0.7) {
      headChars = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  low = 0;
  high = points.length;
  let tailChars = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (
      estimateTokens(points.slice(points.length - mid).join("")) <=
      tokenBudget * 0.15
    ) {
      tailChars = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  const head = points.slice(0, headChars).join("");
  const tail =
    tailChars > 0 ? points.slice(points.length - tailChars).join("") : "";
  return `${head}\n\n[... 内容过长，中间部分已省略 ...]\n\n${tail}`;
}

export function clipMessage(
  message: AgentMessage,
  maxTokens: number,
): AgentMessage {
  if (estimateMessageTokens(message) <= maxTokens) return message;
  const copy: AgentMessage = { ...message };
  let remaining = Math.max(48, maxTokens);
  if (copy.role === "assistant" && copy.toolCalls?.length) {
    copy.toolCalls = copy.toolCalls.map((call) => {
      const size = estimateTokens(JSON.stringify(call.arguments ?? {}));
      if (size > Math.max(64, Math.floor(remaining * 0.25)))
        return {
          ...call,
          arguments: { _truncated: "历史工具参数过长，已省略" },
        };
      return call;
    });
    remaining = Math.max(
      24,
      remaining -
        copy.toolCalls.reduce(
          (sum, call) =>
            sum +
            8 +
            estimateTokens(call.name) +
            estimateTokens(JSON.stringify(call.arguments ?? {})),
          0,
        ),
    );
  }
  copy.content = clipTextToTokens(copy.content || "", remaining);
  return copy;
}

export function deterministicDigest(
  messages: AgentMessage[],
  maxTokens = 480,
): string {
  const lines: string[] = [];
  for (const message of messages) {
    const label =
      message.role === "tool"
        ? `工具结果${message.name ? " " + message.name : ""}`
        : message.role === "assistant"
          ? "助手"
          : "用户";
    const calls = message.toolCalls?.length
      ? `（调用工具：${message.toolCalls.map((call) => call.name).join("、")}）`
      : "";
    const text = (message.content || "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (text || calls) lines.push(`- ${label}${calls}${text ? "：" + text : ""}`);
  }
  return clipTextToTokens(lines.join("\n"), Math.max(96, maxTokens));
}

export function compactionCheckpoint(summary: string): AgentMessage {
  return {
    role: "user",
    content: `${CHECKPOINT_PREAMBLE}\n\n${SUMMARY_OPEN}\n${(summary || "").trim()}\n${SUMMARY_CLOSE}`,
  };
}

export function isContextOverflowMessage(message: string): boolean {
  const raw = message || "";
  const lower = raw.toLowerCase();
  if (/超出模型上下文限制|上下文(限制|超限|过长)/.test(raw)) return true;
  return (
    /context[_ ](length|window|limit)|maximum context|too many tokens|prompt is too long|input is too long|context overflow/.test(
      lower,
    ) || /context.*(exceed|too long|overflow)/.test(lower)
  );
}

function clipOversizedMessages(
  messages: AgentMessage[],
  maxTokens: number,
): AgentMessage[] {
  return messages.map((message) =>
    estimateMessageTokens(message) > maxTokens
      ? clipMessage(message, Math.max(96, Math.floor(maxTokens * 0.8)))
      : message,
  );
}

function enforceHardLimit(
  messages: AgentMessage[],
  system: string,
  tools: ToolSchema[],
  budget: ContextBudget,
): { messages: AgentMessage[]; clipped: number; dropped: number } {
  const fixed =
    estimateTokens(system || "") +
    24 +
    (tools.length ? estimateTokens(JSON.stringify(tools)) + 16 : 0);
  const limit = Math.max(256, budget.hard - fixed);
  let clipped = 0;
  let list = messages.map((message) => {
    if (estimateMessageTokens(message) > Math.max(128, Math.floor(limit * 0.45))) {
      clipped++;
      return clipMessage(message, Math.max(96, Math.floor(limit * 0.35)));
    }
    return message;
  });
  const total = list.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
  if (total <= limit) return { messages: list, clipped, dropped: 0 };
  const first = clipMessage(list[0], Math.max(64, Math.floor(limit * 0.3)));
  const rest = list.slice(1);
  const restBudget = Math.max(
    64,
    limit - estimateMessageTokens(first),
  );
  const balanced = balanceAtCuts(rest);
  let accumulated = 0,
    keepFrom = rest.length;
  for (let i = rest.length - 1; i >= 0; i--) {
    const size = estimateMessageTokens(rest[i]);
    if (accumulated + size > restBudget && keepFrom < rest.length) break;
    accumulated += size;
    keepFrom = i;
  }
  while (keepFrom < rest.length && !balanced[keepFrom]) keepFrom++;
  let kept = keepFrom < rest.length ? rest.slice(keepFrom) : [];
  if (!kept.length && rest.length) {
    kept = [clipMessage(rest[rest.length - 1], restBudget)];
    clipped++;
    keepFrom = rest.length - 1;
  }
  return {
    messages: [first, ...kept],
    clipped,
    dropped: Math.max(0, keepFrom),
  };
}

export type SummarizeMessages = (
  messages: AgentMessage[],
  signal: AbortSignal,
) => Promise<string>;

export type CompactOptions = {
  model: string;
  system: string;
  tools: ToolSchema[];
  messages: AgentMessage[];
  signal: AbortSignal;
  summarize: SummarizeMessages;
  budget?: ContextBudget;
  maxOutput?: number;
  keepRecentToolResults?: number;
  force?: boolean;
};

export type CompactStrategy =
  | "none"
  | "microcompact"
  | "summary"
  | "chunked-summary"
  | "fallback-truncate";

export type CompactResult = {
  messages: AgentMessage[];
  compacted: boolean;
  strategy: CompactStrategy;
  beforeTokens: number;
  afterTokens: number;
  notes: string[];
  summarizationCalls: number;
};

export async function compactHistory(
  options: CompactOptions,
): Promise<CompactResult> {
  const budget =
    options.budget ?? budgetFor(options.model, options.maxOutput ?? 4096);
  const notes: string[] = [];
  const tools = options.tools ?? [];
  const count = (list: AgentMessage[]) =>
    estimateRequestTokens(options.system, list, tools);
  const beforeTokens = count(options.messages);
  let working = [...options.messages];
  let summarizationCalls = 0;
  if (!options.force && beforeTokens <= budget.threshold)
    return {
      messages: working,
      compacted: false,
      strategy: "none",
      beforeTokens,
      afterTokens: beforeTokens,
      notes,
      summarizationCalls,
    };

  let pruned = 0;
  working = working.map((message) => {
    if (message.role !== "tool") return message;
    const result = pruneToolResultContent(message.content || "");
    if (result.pruned && result.content !== message.content) {
      pruned++;
      return { ...message, content: result.content };
    }
    return message;
  });
  if (pruned) notes.push(`裁剪了 ${pruned} 条过长的工具结果`);

  const micro = microcompactToolResults(
    working,
    options.keepRecentToolResults ?? 3,
  );
  if (micro.cleared > 0) {
    working = micro.messages;
    notes.push(`清理了 ${micro.cleared} 条较早的工具结果`);
  }
  const afterMicro = count(working);
  if (!options.force && afterMicro <= budget.threshold) {
    return {
      messages: working,
      compacted: true,
      strategy: "microcompact",
      beforeTokens,
      afterTokens: afterMicro,
      notes,
      summarizationCalls,
    };
  }

  let cut = selectCompactionCut(working, budget.retain);
  if (cut <= 0) cut = selectCompactionCut(working, Math.floor(budget.retain / 2));
  if (cut <= 0) cut = selectCompactionCut(working, 0);
  if (cut <= 0 && working.length > 1) {
    const balanced = balanceAtCuts(working);
    for (let i = 1; i < working.length; i++)
      if (balanced[i]) {
        cut = i;
        break;
      }
  }
  if (cut <= 0) {
    const clipped = clipOversizedMessages(
      working,
      Math.max(128, Math.floor(budget.threshold * 0.6)),
    );
    notes.push("消息过长且无法安全拆分摘要，已按头尾方式截断");
    return {
      messages: clipped,
      compacted: true,
      strategy: "fallback-truncate",
      beforeTokens,
      afterTokens: count(clipped),
      notes,
      summarizationCalls,
    };
  }

  const head = working.slice(0, cut);
  const tail = working.slice(cut);
  const instructionReserve = estimateTokens(COMPACTION_INSTRUCTION) + 200;
  const chunkBudget = Math.max(
    1024,
    Math.min(Math.floor(budget.threshold * 0.5), 28000),
  );
  const perMessageBudget = Math.max(256, chunkBudget - instructionReserve - 256);
  const preparedHead = head.map((message) =>
    estimateMessageTokens(message) > perMessageBudget
      ? clipMessage(message, perMessageBudget)
      : message,
  );
  const chunks = splitBalancedChunks(
    preparedHead,
    Math.max(512, chunkBudget - instructionReserve),
  );
  let rolling = "";
  let failures = 0;
  let successes = 0;
  let overflowSplits = 0;
  const queue = [...chunks];
  let guard = 0;
  while (queue.length && guard++ < 64) {
    options.signal.throwIfAborted();
    const chunk = queue.shift()!;
    const input: AgentMessage[] = [
      ...chunk,
      { role: "user", content: compactionInstruction(rolling) },
    ];
    try {
      const summary = ((await options.summarize(input, options.signal)) || "").trim();
      summarizationCalls++;
      if (!summary) throw new Error("摘要为空");
      successes++;
      rolling = summary;
    } catch (e) {
      if (options.signal.aborted) throw e;
      const message = (e as Error)?.message || String(e);
      if (isContextOverflowMessage(message) && overflowSplits < 8) {
        overflowSplits++;
        if (chunk.length > 1) {
          const half = Math.max(
            256,
            Math.floor(estimateTokens(JSON.stringify(chunk)) / 2),
          );
          const split = splitBalancedChunks(chunk, half);
          if (split.length > 1) {
            queue.unshift(...split);
            notes.push("摘要请求超出上下文，已拆分片段重试");
            continue;
          }
        }
        if (chunk.length === 1) {
          const smaller = clipMessage(
            chunk[0],
            Math.max(64, Math.floor(perMessageBudget / 2)),
          );
          if (JSON.stringify(smaller) !== JSON.stringify(chunk[0])) {
            queue.unshift([smaller]);
            notes.push("摘要请求超出上下文，已进一步截断后重试");
            continue;
          }
        }
      }
      failures++;
      const digest = deterministicDigest(chunk, 360);
      rolling = `${rolling}\n${digest}`.trim();
      notes.push(
        `摘要请求失败（${message.slice(0, 80)}），该片段已改用确定性摘要替代`,
      );
    }
  }

  const summaryText = rolling.trim() || deterministicDigest(preparedHead, 480);
  const built: AgentMessage[] = [compactionCheckpoint(summaryText), ...tail];
  const enforced = enforceHardLimit(
    built,
    options.system,
    tools,
    budget,
  );
  if (enforced.clipped || enforced.dropped)
    notes.push(
      `压缩后仍超出硬上限：截断 ${enforced.clipped} 条消息，丢弃 ${enforced.dropped} 条较早消息`,
    );
  notes.push(`已生成上下文检查点并保留最近 ${tail.length} 条消息（${head.length} 条已压缩）`);
  const strategy: CompactStrategy =
    successes === 0 && failures > 0
      ? "fallback-truncate"
      : chunks.length > 1 || overflowSplits > 0 || failures > 0
        ? "chunked-summary"
        : "summary";
  return {
    messages: enforced.messages,
    compacted: true,
    strategy,
    beforeTokens,
    afterTokens: count(enforced.messages),
    notes,
    summarizationCalls,
  };
}
