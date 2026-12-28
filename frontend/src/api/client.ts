export const demo = import.meta.env?.VITE_DATA_MODE === "demo";
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
let actor = "";
let space = "";
export function selectSpace(id: string, userId: string) {
  actor = userId;
  space = id;
}
export const actorId = () => actor;
export const spaceId = () => space;
// X-Workspace 覆盖范围：/frame/* 业务接口，以及按账号+空间隔离的
// /me/agent-chats（对话 blob）与 /me/chat-connections（个人连接网关）。
const needsWorkspace = (path: string) =>
  path.startsWith("/frame/") ||
  path.startsWith("/me/agent-chats") ||
  path.startsWith("/me/chat-connections");
export async function api<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET",
  body?: unknown,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (actor && !path.startsWith("/auth/")) headers["X-Actor"] = actor;
  if (space && needsWorkspace(path)) headers["X-Workspace"] = space;
  if (method !== "GET") {
    const csrf = await api<{ token: string }>("/auth/csrf");
    headers["X-CSRF-TOKEN"] = csrf.token;
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch("/api" + path, {
    method,
    headers,
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify(body),
    signal: signal
      ? AbortSignal.any([
          signal,
          AbortSignal.timeout(
            timeoutMs ??
              (path.startsWith("/frame/assistant") ? 125000 : 70000),
          ),
        ])
      : AbortSignal.timeout(
          timeoutMs ?? (path.startsWith("/frame/assistant") ? 125000 : 20000),
        ),
  }).catch(() => {
    throw new ApiError("无法连接绘镜服务，请检查网络和后端", 0);
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw new ApiError(
      data?.message || "服务返回异常，请重试",
      response.status,
    );
  return data;
}
function sseBoundary(buffer: string): { at: number; length: number } | null {
  const lf = buffer.indexOf("\n\n");
  const crlf = buffer.indexOf("\r\n\r\n");
  if (lf < 0 && crlf < 0) return null;
  if (lf < 0) return { at: crlf, length: 4 };
  if (crlf < 0) return { at: lf, length: 2 };
  return crlf < lf ? { at: crlf, length: 4 } : { at: lf, length: 2 };
}
/**
 * POST JSON 并消费 SSE 流（2026-12-28 选择性整合：手工并入合作者 apiStream，
 * 不覆盖 Julian 版 api 逻辑）。每条事件交给 onEvent(event, data)；
 * signal 可中止，timeoutMs 默认 180 秒，超时与中止都以 AbortError 抛出。
 */
export async function apiStream(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: string, data: string) => void,
  timeoutMs = 180000,
): Promise<void> {
  const headers: Record<string, string> = {
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  };
  if (actor && !path.startsWith("/auth/")) headers["X-Actor"] = actor;
  if (space && needsWorkspace(path)) headers["X-Workspace"] = space;
  const csrf = await api<{ token: string }>("/auth/csrf");
  headers["X-CSRF-TOKEN"] = csrf.token;
  const combined = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const response = await fetch("/api" + path, {
    method: "POST",
    headers,
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify(body),
    signal: combined,
  }).catch((e) => {
    if (combined.aborted || (e as Error)?.name === "AbortError") throw e;
    throw new ApiError("无法连接绘镜服务，请检查网络和后端", 0);
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(
      data?.message || "服务返回异常，请重试",
      response.status,
    );
  }
  if (!response.body)
    throw new ApiError("当前浏览器不支持流式响应，请更换浏览器", 0);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const dispatch = (block: string) => {
    let event = "message";
    const data: string[] = [];
    for (const raw of block.split(/\r?\n/)) {
      if (!raw || raw.startsWith(":")) continue;
      if (raw.startsWith("event:")) event = raw.slice(6).trim();
      else if (raw.startsWith("data:")) {
        let value = raw.slice(5);
        if (value.startsWith(" ")) value = value.slice(1);
        data.push(value);
      }
    }
    if (data.length) onEvent(event, data.join("\n"));
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (;;) {
        const boundary = sseBoundary(buffer);
        if (!boundary) break;
        const block = buffer.slice(0, boundary.at);
        buffer = buffer.slice(boundary.at + boundary.length);
        if (block.trim()) dispatch(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) dispatch(buffer);
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* stream already closed */
    }
  }
}
