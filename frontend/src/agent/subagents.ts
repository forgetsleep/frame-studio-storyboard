import { runAgent, SUBAGENT_SYSTEM_PROMPT } from "./agent";
import type { AgentTool, AgentTurn, ToolOutcome } from "./agentTypes";
import type { ContextBudget } from "./context";

export type SubagentAttemptStatus =
  | "running"
  | "ok"
  | "failed"
  | "timeout"
  | "invalid"
  | "aborted";
export type SubagentAttempt = {
  attempt: number;
  startedAt: number;
  endedAt?: number;
  status: SubagentAttemptStatus;
  error?: string;
  healthChecks: number;
  turns: number;
};
export type SubagentRestart = {
  at: number;
  attempt: number;
  reason: string;
  action: "restart" | "return-to-main";
};
export type SubagentRunLog = {
  id: string;
  task: string;
  startedAt: number;
  endedAt?: number;
  status: "running" | "succeeded" | "failed" | "returned-to-main";
  attempts: SubagentAttempt[];
  restarts: SubagentRestart[];
  summary?: string;
};
export type SubagentEvent = {
  type: "attempt" | "restart" | "success" | "returned-to-main" | "aborted";
  attempt: number;
  detail: string;
};
export type SubagentOptions = {
  id?: string;
  task: string;
  model: string;
  turnForAttempt: (attempt: number, runId: string) => AgentTurn;
  tools: AgentTool[];
  signal: AbortSignal;
  maxAttempts?: number;
  attemptTimeoutMs?: number;
  healthCheckIntervalMs?: number;
  backoffMs?: number;
  maxSteps?: number;
  maxOutputTokens?: number;
  budget?: Partial<ContextBudget>;
  system?: string;
  runner?: typeof runAgent;
  onEvent?: (event: SubagentEvent, run: SubagentRunLog) => void;
};
export type SubagentResult = {
  ok: boolean;
  log: SubagentRunLog;
  outcome: ToolOutcome;
};

const snapshot = (log: SubagentRunLog): SubagentRunLog =>
  JSON.parse(JSON.stringify(log));

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

/**
 * Run a read-only subagent with a fresh context per attempt.
 * Failures are recorded as restarts; after maxAttempts (default 3) the task is
 * returned to the main agent with the full attempt/restart log.
 */
export async function runSubagent(
  options: SubagentOptions,
): Promise<SubagentResult> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const attemptTimeoutMs = Math.max(10, options.attemptTimeoutMs ?? 240000);
  const healthIntervalMs = Math.max(2, options.healthCheckIntervalMs ?? 5000);
  const backoffMs = Math.max(0, options.backoffMs ?? 400);
  const runner = options.runner ?? runAgent;
  const id =
    options.id ||
    `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const log: SubagentRunLog = {
    id,
    task: options.task,
    startedAt: Date.now(),
    status: "running",
    attempts: [],
    restarts: [],
  };
  const notify = (event: SubagentEvent) =>
    options.onEvent?.(event, snapshot(log));
  let lastError = "未知错误";
  let aborted = false;

  for (let attemptNo = 1; attemptNo <= maxAttempts; attemptNo++) {
    if (options.signal.aborted) {
      aborted = true;
      lastError = "操作已停止";
      break;
    }
    const attempt: SubagentAttempt = {
      attempt: attemptNo,
      startedAt: Date.now(),
      status: "running",
      healthChecks: 0,
      turns: 0,
    };
    log.attempts.push(attempt);
    notify({
      type: "attempt",
      attempt: attemptNo,
      detail:
        attemptNo === 1
          ? "子 agent 开始执行"
          : `正在启动第 ${attemptNo} 次尝试（新子 agent、全新上下文）`,
    });

    const controller = new AbortController();
    let timedOut = false;
    let lastActivity = Date.now();
    const onParentAbort = () => controller.abort(options.signal.reason);
    if (options.signal.aborted) controller.abort(options.signal.reason);
    else options.signal.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      attempt.error = "子 agent 运行超时";
      controller.abort(new Error("subagent timeout"));
    }, attemptTimeoutMs);
    const health = setInterval(() => {
      attempt.healthChecks++;
      if (controller.signal.aborted) return;
      const now = Date.now();
      if (
        now - attempt.startedAt >= attemptTimeoutMs ||
        now - lastActivity >= attemptTimeoutMs
      ) {
        timedOut = true;
        attempt.error = "健康检查判定子 agent 超时，已中止并准备重启";
        controller.abort(new Error("subagent health timeout"));
      }
    }, healthIntervalMs);

    let ok = false;
    let summary = "";
    let errorMessage = "";
    try {
      const baseTurn = options.turnForAttempt(attemptNo, id);
      const wrappedTurn: AgentTurn = async (req, signal) => {
        attempt.turns++;
        lastActivity = Date.now();
        const reply = await baseTurn(req, signal);
        lastActivity = Date.now();
        return reply;
      };
      const result = await runner({
        model: options.model,
        system: options.system || SUBAGENT_SYSTEM_PROMPT,
        history: [],
        user: { role: "user", content: options.task },
        tools: options.tools,
        turn: wrappedTurn,
        signal: controller.signal,
        maxSteps: options.maxSteps ?? 8,
        maxOutputTokens: options.maxOutputTokens ?? 2048,
        budget: options.budget,
      });
      summary = (result.finalText || "").trim();
      if (!summary) {
        attempt.status = "invalid";
        errorMessage = "子 agent 未返回有效结论";
      } else {
        ok = true;
        attempt.status = "ok";
        log.summary = summary;
      }
    } catch (e) {
      if (options.signal.aborted) {
        attempt.status = "aborted";
        errorMessage = "操作已停止";
      } else if (timedOut || controller.signal.aborted) {
        attempt.status = "timeout";
        errorMessage = attempt.error || "子 agent 运行超时";
      } else {
        attempt.status = "failed";
        errorMessage = (e as Error)?.message || String(e) || "未知错误";
      }
    } finally {
      clearTimeout(timer);
      clearInterval(health);
      options.signal.removeEventListener("abort", onParentAbort);
      attempt.endedAt = Date.now();
      if (!ok && !attempt.error) attempt.error = errorMessage || attempt.status;
    }

    if (ok) {
      log.status = "succeeded";
      log.endedAt = Date.now();
      notify({
        type: "success",
        attempt: attemptNo,
        detail:
          attemptNo === 1
            ? "子 agent 完成"
            : `子 agent 重启后在第 ${attemptNo} 次尝试完成`,
      });
      return {
        ok: true,
        log: snapshot(log),
        outcome: {
          ok: true,
          summary:
            attemptNo === 1
              ? "子 agent 已完成"
              : `子 agent 第 ${attemptNo} 次尝试成功`,
          content: JSON.stringify({
            ok: true,
            attempts: attemptNo,
            restarts: log.restarts.length,
            summary: summary.slice(0, 12000),
          }),
        },
      };
    }

    lastError = attempt.error || errorMessage || "未知错误";
    if (options.signal.aborted || attempt.status === "aborted") {
      aborted = true;
      break;
    }
    const finalFailure = attemptNo >= maxAttempts;
    log.restarts.push({
      at: Date.now(),
      attempt: attemptNo,
      reason: lastError,
      action: finalFailure ? "return-to-main" : "restart",
    });
    if (finalFailure) {
      notify({
        type: "returned-to-main",
        attempt: attemptNo,
        detail: `连续 ${attemptNo} 次尝试失败（最近原因：${lastError}），任务退回主干`,
      });
    } else {
      notify({
        type: "restart",
        attempt: attemptNo + 1,
        detail: `第 ${attemptNo} 次尝试失败（${lastError}），已记录重启并启动新子 agent`,
      });
      await sleepAbortable(backoffMs, options.signal);
    }
  }

  log.endedAt = Date.now();
  if (aborted) {
    log.status = "failed";
    notify({ type: "aborted", attempt: log.attempts.length, detail: "子 agent 已停止" });
    return {
      ok: false,
      log: snapshot(log),
      outcome: {
        ok: false,
        summary: "子 agent 已停止",
        content: JSON.stringify({
          ok: false,
          error: "操作已停止",
          attempts: log.attempts.length,
          restarts: log.restarts.length,
        }),
      },
    };
  }
  log.status = "returned-to-main";
  return {
    ok: false,
    log: snapshot(log),
    outcome: {
      ok: false,
      summary: `子 agent 连续 ${log.attempts.length} 次失败，已退回主干`,
      content: JSON.stringify({
        ok: false,
        error: lastError,
        attempts: log.attempts.length,
        restarts: log.restarts.length,
        instruction:
          "子 agent 连续失败，任务已退回主干。请由主干直接使用自己的只读工具完成该任务，或重新调用 delegate_task 委派一个全新且范围更小的子任务。",
      }),
    },
  };
}
