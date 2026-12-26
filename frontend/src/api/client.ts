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
export async function api<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET",
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (actor && !path.startsWith("/auth/")) headers["X-Actor"] = actor;
  if (space && path.startsWith("/frame/")) headers["X-Workspace"] = space;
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
    signal: AbortSignal.timeout(
      path.startsWith("/frame/assistant") ? 125000 : 20000,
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
