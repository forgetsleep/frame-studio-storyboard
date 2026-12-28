export type ThinkingEffort = "auto" | "low" | "medium" | "high";
export type RequestThinkingEffort = Exclude<ThinkingEffort, "auto">;

export const THINKING_EFFORT_OPTIONS: {
  value: ThinkingEffort;
  label: string;
  hint: string;
}[] = [
  { value: "auto", label: "自动", hint: "不额外传参，使用模型默认的思考方式。" },
  { value: "low", label: "低", hint: "更快、更省 token，适合简单改写和闲聊。" },
  { value: "medium", label: "中", hint: "速度与推理深度平衡。" },
  { value: "high", label: "高", hint: "更充分的推理，适合复杂规划与仔细核对；更慢、消耗更多。" },
];

export function normalizeThinkingEffort(input: unknown): ThinkingEffort {
  return input === "low" || input === "medium" || input === "high"
    ? input
    : "auto";
}

export function thinkingEffortForRequest(input: unknown): RequestThinkingEffort | undefined {
  const effort = normalizeThinkingEffort(input);
  return effort === "auto" ? undefined : effort;
}

export function thinkingEffortOf(setting: { thinkingEffort?: unknown }): ThinkingEffort {
  return normalizeThinkingEffort(setting.thinkingEffort);
}

// SearchGateway 未吸收（第二批）：web_search 默认关，只有显式 true 才算开启；
// 且当前没有提供 web_search 工具，调用方不得据此假装联网。
export function webSearchAllowed(setting: { webSearchEnabled?: unknown }): boolean {
  return setting.webSearchEnabled === true;
}

export function thinkingEffortLabel(effort: ThinkingEffort): string {
  return THINKING_EFFORT_OPTIONS.find((item) => item.value === effort)?.label || "自动";
}
