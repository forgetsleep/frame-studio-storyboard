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
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (actor && !path.startsWith("/auth/")) headers["X-Actor"] = actor;
  if (
    space &&
    (path.startsWith("/frame/") || path.startsWith("/me/agent-chats"))
  )
    headers["X-Workspace"] = space;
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
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs ?? 70000)])
      : AbortSignal.timeout(timeoutMs ?? 20000),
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
 * POST a JSON body and consume a server-sent-events stream. Used for model
 * streaming; each SSE event is handed to `onEvent(event, data)`.
 */
export async function apiStream(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: string, data: string) => void,
): Promise<void> {
  const headers: Record<string, string> = {
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  };
  if (actor && !path.startsWith("/auth/")) headers["X-Actor"] = actor;
  const csrf = await api<{ token: string }>("/auth/csrf");
  headers["X-CSRF-TOKEN"] = csrf.token;
  const response = await fetch("/api" + path, {
    method: "POST",
    headers,
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify(body),
    signal,
  }).catch((e) => {
    if (signal.aborted || (e as Error)?.name === "AbortError") throw e;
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
