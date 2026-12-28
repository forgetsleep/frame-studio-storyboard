import type { RequestThinkingEffort } from "./modelSettings";

export type AgentRole = "user" | "assistant" | "tool";
export type AgentToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};
export type AgentMessage = {
  role: AgentRole;
  content: string;
  toolCalls?: AgentToolCall[];
  toolCallId?: string;
  name?: string;
};
export type ToolSchema = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};
export type ToolOutcome = {
  ok: boolean;
  summary: string;
  content: string;
};
export type AgentEvent =
  | { type: "status"; text: string }
  | { type: "turn-start" }
  | { type: "thinking-delta"; delta: string }
  | { type: "text-delta"; delta: string }
  | {
      type: "tool";
      name: string;
      label: string;
      summary: string;
      ok: boolean;
    }
  | {
      type: "compaction";
      note: string;
      strategy: string;
      beforeTokens: number;
      afterTokens: number;
    }
  | {
      type: "subagent";
      task: string;
      attempt: number;
      restarts: number;
      status: string;
      detail: string;
    }
  | { type: "usage"; inputTokens: number; outputTokens: number };
export type ToolRunContext = {
  signal: AbortSignal;
  emit: (event: AgentEvent) => void;
  messages: AgentMessage[];
};
export type AgentTool = ToolSchema & {
  label: string;
  access: "read" | "draft" | "write";
  concurrent?: boolean;
  run(
    args: Record<string, unknown>,
    ctx: ToolRunContext,
  ): Promise<ToolOutcome> | ToolOutcome;
};
export type TurnReply = {
  text?: string | null;
  toolCalls?: AgentToolCall[];
  inputTokens?: number | null;
  outputTokens?: number | null;
};
export type AgentTurnRequest = {
  model?: string;
  session?: string;
  system: string;
  messages: AgentMessage[];
  tools: ToolSchema[];
  maxTokens?: number;
  thinkingEffort?: RequestThinkingEffort;
};
export type TurnDelta = { type: "text" | "thinking"; delta: string };
export type AgentTurn = (
  req: AgentTurnRequest,
  signal: AbortSignal,
  onDelta?: (delta: TurnDelta) => void,
) => Promise<TurnReply>;
export type AgentStep = {
  kind: "tool" | "compaction" | "subagent" | "note";
  text: string;
  ok?: boolean;
};
