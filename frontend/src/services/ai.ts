import { api, demo } from "../api/client";
import { user } from "../api/auth";
import { reactive } from "vue";
export const providers = [
  "本地演示 · 规则模板",
  "Ollama",
  "Gemini 代理",
  "OpenAI Compatible 代理",
  ...(demo ? [] : ["服务端默认 · 云端文本"]),
];
export const calls = reactive<{ model: string; at: string; status: string }[]>(
  [],
);
export const options = reactive({
  provider: 0,
  model: "qwen3:4b",
  temperature: 0.6,
  timeout: 90,
  retries: 0,
});
// 仅请求本机 Ollama 或部署者提供的同源代理。调用记录不包含正文、鉴权头或密钥。
export async function serverJson<T>(
  payload: unknown,
  signal: AbortSignal,
  parse: (v: unknown) => T,
  images?: string[],
) {
  const text =
    "仅返回符合要求的 JSON 对象，不使用 Markdown。\n" + JSON.stringify(payload);
  const res = await api<{ text: string }>(
    "/me/chat-connections/server/" + (images ? "vision" : "chat"),
    "POST",
    images ? { text, images, confirmed: true } : { text },
    signal,
    95000,
  );
  const clean = res.text.trim().replace(/^\x60{3}(?:json)?\s*|\x60{3}$/gi, "");
  return parse(JSON.parse(clean));
}
export async function request<T>(
  path: string,
  payload: unknown,
  model: string,
  signal: AbortSignal,
  parse: (v: unknown) => T,
  ollama = false,
  images?: string[],
) {
  if (
    !demo &&
    !ollama &&
    !path.startsWith("images/") &&
    options.provider === 4
  ) {
    if (!confirm("将把当前选择的创作内容发送到服务端默认文本模型，继续吗？"))
      throw Error("已取消");
    return serverJson(payload, signal, parse);
  }
  const drawing = !ollama && path.startsWith("images/");
  const entry = reactive({
    model,
    at: new Date().toLocaleTimeString(),
    status: "请求中",
  });
  calls.unshift(entry);
  if (calls.length > 40) calls.pop();
  for (let n = 0; ; n++) {
    const timeout = AbortSignal.timeout(
      Math.max(1, Math.min(600, options.timeout || 90)) * 1000,
    );
    try {
      const combined = AbortSignal.any([signal, timeout]);
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (drawing) {
        const actor = user.value?.id;
        headers["X-CSRF-TOKEN"] = (
          await api<{ token: string }>("/auth/csrf")
        ).token;
        if (actor) headers["X-Actor"] = actor;
      }
      const result = await fetch(
        ollama ? "http://127.0.0.1:11434/api/generate" : "/api/ai/" + path,
        {
          method: "POST",
          headers,
          signal: combined,
          body: JSON.stringify(
            ollama
              ? {
                  model,
                  stream: false,
                  images,
                  think: false,
                  format: "json",
                  prompt: JSON.stringify(payload),
                  options: { temperature: images ? 0 : options.temperature },
                }
              : {
                  model,
                  payload,
                  confirmed: drawing || undefined,
                  temperature: options.temperature,
                  provider: path.startsWith("images/")
                    ? "image"
                    : providers[options.provider],
                },
          ),
        },
      );
      if (!result.ok) {
        const detail = drawing ? await result.json().catch(() => null) : null;
        throw Error(
          "服务返回 " +
            result.status +
            (typeof detail?.message === "string" ? " · " + detail.message : ""),
        );
      }
      const data = await result.json();
      const output =
        !ollama && typeof data.jobId === "string"
          ? await waitForJob(data.jobId, combined)
          : data;
      const value = parse(ollama ? JSON.parse(output.response) : output);
      entry.status = "已通过校验";
      return value;
    } catch (e) {
      entry.status = signal.aborted
        ? "已取消"
        : timeout.aborted
          ? "请求超时"
          : e instanceof Error && e.message.startsWith("服务")
            ? e.message
            : "服务不可用或结果格式错误，请检查模型、跨域与代理";
      if (
        drawing ||
        signal.aborted ||
        n >= Math.min(2, Math.max(0, options.retries || 0))
      )
        throw Error(entry.status);
      entry.status = "重试中";
    }
  }
}

export async function listProviders(signal: AbortSignal) {
  const response = await fetch("/api/ai/providers", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) throw Error("无法读取模型");
  const data = await response.json();
  if (
    !Array.isArray(data.providers) ||
    !data.providers.every(
      (p: { name: string; kind: string }) =>
        typeof p.name === "string" && ["image", "text"].includes(p.kind),
    )
  )
    throw Error("模型清单无效");
  if (!data.providers.length && data.message) throw Error(data.message);
  return data.providers as {
    name: string;
    kind: "image" | "text";
    references?: boolean;
  }[];
}
async function waitForJob(jobId: string, signal: AbortSignal) {
  const path = "/api/ai/jobs/" + encodeURIComponent(jobId);
  const cancel = () => {
    fetch(path + "/cancel", {
      method: "POST",
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (!signal.aborted) {
      const r = await fetch(path, { signal });
      if (!r.ok) throw Error("服务返回 " + r.status);
      const job = await r.json();
      if (job.status === "completed") return job.result;
      if (!["queued", "running"].includes(job.status))
        throw Error("服务任务失败");
      await new Promise((ok) => setTimeout(ok, 700));
    }
    throw Error("已取消");
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
