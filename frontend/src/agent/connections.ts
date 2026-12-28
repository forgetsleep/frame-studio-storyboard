import { api, apiStream, ApiError } from "../api/client";
import type { AgentTurnRequest, TurnDelta, TurnReply } from "./agentTypes";
export const endpoint = "/me/chat-connections";
export type Connection = {
  id: string;
  name: string;
  protocol: string;
  baseUrl: string;
  model: string;
  models: string[];
  shared: boolean;
  enabled: boolean;
  quotaNote?: string;
};
export type Catalog = {
  connections: Connection[];
  allowedBases: string[];
  sharedEnabled?: boolean;
};
export type ModelList = { models: string[]; truncated: boolean };
export const modelsOf = (c: Connection): string[] =>
  c.models?.length ? c.models : c.model ? [c.model] : [];
export async function fetchModels(input: {
  protocol: string;
  baseUrl: string;
  apiKey: string;
}): Promise<ModelList> {
  return api<ModelList>(
    `${endpoint}/models`,
    "POST",
    input,
    new AbortController().signal,
  );
}
export async function fetchConnectionModels(id: string): Promise<ModelList> {
  return api<ModelList>(
    `${endpoint}/${id}/models`,
    "POST",
    {},
    new AbortController().signal,
  );
}
/**
 * 一轮模型调用走第一批网关 POST /me/chat-connections/{id}/agent/stream（SSE）：
 * thinking/text 增量经 onDelta 透出，done 事件为完整 TurnReply。
 * 无 onDelta 时也走流式端点，只等最终结果，不另开非流式通道。
 */
export async function runModelTurn(
  connection: Connection,
  req: AgentTurnRequest,
  signal: AbortSignal,
  onDelta?: (delta: TurnDelta) => void,
): Promise<TurnReply> {
  let reply: TurnReply | undefined;
  await apiStream(
    `${endpoint}/${encodeURIComponent(connection.id)}/agent/stream`,
    { ...req, model: req.model || connection.model },
    signal,
    (event, data) => {
      if (event === "thinking" || event === "text") {
        try {
          const parsed = JSON.parse(data);
          if (typeof parsed?.delta === "string" && parsed.delta)
            onDelta?.({ type: event, delta: parsed.delta });
        } catch {
          /* ignore malformed delta frame */
        }
      } else if (event === "done") {
        try {
          reply = JSON.parse(data) as TurnReply;
        } catch {
          throw new ApiError("模型流式回复格式异常", 502);
        }
      } else if (event === "error") {
        let message = "模型流式响应出错，请稍后重试";
        try {
          const parsed = JSON.parse(data);
          if (typeof parsed?.message === "string" && parsed.message)
            message = parsed.message;
        } catch {
          /* use generic message */
        }
        throw new ApiError(message, 502);
      }
    },
  );
  if (!reply) throw new ApiError("模型连接提前结束，未收到完整回复", 502);
  return reply;
}
export type ConnectionChoice = { id: string; model: string };
/**
 * 连接选择与 ModelCenter 共用 localStorage 键 frame:chat-connection，
 * 值就是连接 id（ModelCenter.vue selectConn 写入的格式），两边互认。
 * 读取时兼容旧的 JSON {id, model} 格式；写入只写 id。
 */
export const CONNECTION_CHOICE_KEY = "frame:chat-connection";
export function readConnectionChoice(): ConnectionChoice | undefined {
  try {
    const raw = localStorage.getItem(CONNECTION_CHOICE_KEY);
    if (!raw) return undefined;
    if (raw.startsWith("{")) {
      const data = JSON.parse(raw);
      if (data && typeof data.id === "string" && data.id)
        return {
          id: data.id,
          model: typeof data.model === "string" ? data.model : "",
        };
      return undefined;
    }
    return { id: raw, model: "" };
  } catch {
    return undefined;
  }
}
export function saveConnectionChoice(connection?: Connection) {
  try {
    if (connection) localStorage.setItem(CONNECTION_CHOICE_KEY, connection.id);
    else localStorage.removeItem(CONNECTION_CHOICE_KEY);
  } catch {
    /* preference only */
  }
}
export async function restoreConnection(
  choice: ConnectionChoice | undefined = readConnectionChoice(),
): Promise<Connection | undefined> {
  const catalog = await api<Catalog>(endpoint);
  const enabled = catalog.connections.filter(
    (c) => c.enabled && modelsOf(c).length,
  );
  const found =
    (choice && enabled.find((c) => c.id === choice.id)) ||
    enabled.find((c) => c.id === "server") ||
    enabled[0];
  if (!found) return undefined;
  const models = modelsOf(found);
  const model =
    choice && models.includes(choice.model)
      ? choice.model
      : found.model || models[0] || "";
  if (!model) return undefined;
  return { ...found, models, model };
}
export const protocols: Record<string, string> = {
  openai: "OpenAI 兼容 · Bearer",
  responses: "OpenAI Responses · Bearer",
  anthropic: "Anthropic Messages · x-api-key",
  gemini: "Gemini · x-goog-api-key",
  "api-key": "Chat Completions · api-key",
};
export const defaults: Record<string, [string, string, string]> = {
  "https://api.deepseek.com/v1": ["DeepSeek", "openai", "deepseek-chat"],
  "https://api.openai.com/v1": ["OpenAI", "responses", ""],
  "https://api.anthropic.com/v1": ["Anthropic", "anthropic", ""],
  "https://generativelanguage.googleapis.com/v1beta": ["Gemini", "gemini", ""],
  "https://dashscope.aliyuncs.com/compatible-mode/v1": [
    "通义千问",
    "openai",
    "qwen-plus",
  ],
  "https://api.moonshot.cn/v1": ["Kimi", "openai", ""],
  "https://open.bigmodel.cn/api/paas/v4": ["智谱", "openai", ""],
  "https://api.siliconflow.cn/v1": ["硅基流动", "openai", ""],
  "https://openrouter.ai/api/v1": ["OpenRouter", "openai", ""],
  "https://opencode.ai/inference/go/openai/v1": [
    "OpenCode Go",
    "openai",
    "kimi-k3",
  ],
};
