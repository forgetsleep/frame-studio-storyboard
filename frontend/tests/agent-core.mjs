import { build } from "esbuild";
import assert from "node:assert/strict";

// Agent 核心移植（第二批）单元测试：与 tests/unit.mjs 相同的 esbuild 打包方式。
// 运行：node tests/agent-core.mjs（在 frontend/ 下）
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.sessionStorage = globalThis.localStorage;

const out = await build({
  stdin: {
    contents: [
      "agent/agentTypes",
      "agent/modelSettings",
      "agent/tools",
      "agent/tasks",
      "agent/context",
      "agent/agent",
      "agent/agentTools",
      "agent/connections",
      "agent/tablePlan",
      "agent/background",
      "agent/sessions",
      "service",
    ]
      .map((s) => "export * from './src/" + s + "'")
      .join(";"),
    resolveDir: process.cwd(),
  },
  define: { "import.meta.env": JSON.stringify({ VITE_DATA_MODE: "demo" }) },
  platform: "node",
  write: false,
  bundle: true,
  format: "cjs",
});
const m = {};
const { createRequire } = await import("node:module");
new Function("module", "require", out.outputFiles[0].text)(
  m,
  createRequire(import.meta.url),
);
const {
  decideDraftUpdate,
  createWorkflowTools,
  createTaskPlanTool,
  guardPendingTaskPlan,
  microcompactToolResults,
  compactHistory,
  compactionCheckpoint,
  isContextOverflowMessage,
  CLEARED_TOOL_MARKER,
  classifyTaskPlanChange,
  isBlockedByPendingPlan,
  parseTaskPlanInput,
  tableIntent,
  targetFor,
  tableSignature,
  previewData,
  parseFields,
  parseBatch,
  prepareBatches,
  finishTable,
  applyPlan,
  pendingFromPlan,
  planFromPending,
  discussionOnly,
  buildAgentSystemPrompt,
  webSearchAllowed,
  createChat,
  isValidChatId,
  readConnectionChoice,
  saveConnectionChoice,
  CONNECTION_CHOICE_KEY,
  documentOf,
  blank,
  backgroundEnabled,
  tasks,
  taskForChat,
} = m.exports;

let passed = 0;
const check = (name, fn) => {
  fn();
  passed++;
  console.log("PASS", name);
};
const checkAsync = async (name, fn) => {
  await fn();
  passed++;
  console.log("PASS", name);
};

// --- decideDraftUpdate 草稿保护 ---
const draftA = { title: "甲", kind: "脚本", body: "原文", rows: [] };
const draftB = { title: "乙", kind: "脚本", body: "新稿", rows: [] };
check("decideDraftUpdate 无草稿直接更新", () => {
  assert.equal(
    decideDraftUpdate(undefined, draftB, { ownedByAgent: false }),
    "updated",
  );
});
check("decideDraftUpdate agent 草稿未被改可覆盖", () => {
  assert.equal(
    decideDraftUpdate(draftA, draftB, {
      ownedByAgent: true,
      baseline: JSON.stringify(draftA),
    }),
    "updated",
  );
});
check("decideDraftUpdate 用户草稿只暂存", () => {
  assert.equal(
    decideDraftUpdate(draftA, draftB, { ownedByAgent: false }),
    "staged",
  );
  // agent 草稿但已被用户改动（baseline 不一致）也暂存
  assert.equal(
    decideDraftUpdate(
      { ...draftA, body: "用户改过" },
      draftB,
      { ownedByAgent: true, baseline: JSON.stringify(draftA) },
    ),
    "staged",
  );
  // 无 baseline 时不覆盖
  assert.equal(
    decideDraftUpdate(draftA, draftB, { ownedByAgent: true }),
    "staged",
  );
});

// --- context 压缩 ---
check("microcompact 只清较早工具结果且保 id", () => {
  const msgs = [
    { role: "user", content: "问" },
    { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "t", arguments: {} }] },
    { role: "tool", toolCallId: "c1", name: "t", content: "旧结果".repeat(50) },
    { role: "assistant", content: "", toolCalls: [{ id: "c2", name: "t", arguments: {} }] },
    { role: "tool", toolCallId: "c2", name: "t", content: "新结果" },
  ];
  const { messages, cleared } = microcompactToolResults(msgs, 1);
  assert.equal(cleared, 1);
  assert.equal(messages[2].content, CLEARED_TOOL_MARKER);
  assert.equal(messages[2].toolCallId, "c1");
  assert.equal(messages[4].content, "新结果");
  assert.equal(msgs[2].content.startsWith("旧结果"), true); // 不改原数组
});
check("summary 检查点格式", () => {
  const cp = compactionCheckpoint("已确认的背景");
  assert.equal(cp.role, "user");
  assert.ok(cp.content.includes("<compacted-summary>"));
  assert.ok(cp.content.includes("已确认的背景"));
  assert.ok(cp.content.includes("</compacted-summary>"));
});
check("overflow 错误识别", () => {
  assert.equal(isContextOverflowMessage("maximum context length exceeded"), true);
  assert.equal(isContextOverflowMessage("prompt is too long"), true);
  assert.equal(isContextOverflowMessage("超出模型上下文限制"), true);
  assert.equal(isContextOverflowMessage("网络超时"), false);
});
await checkAsync("compactHistory 超阈值生成 summary 检查点", async () => {
  const msgs = [];
  for (let i = 0; i < 30; i++) {
    msgs.push({ role: "user", content: "第" + i + "轮问题 " + "长".repeat(300) });
    msgs.push({ role: "assistant", content: "第" + i + "轮回答 " + "答".repeat(300) });
  }
  const result = await compactHistory({
    model: "unknown-model",
    system: "系统",
    tools: [],
    messages: msgs,
    signal: new AbortController().signal,
    summarize: async () => "压缩后的交接摘要",
    budget: { window: 8000, reserved: 1000, threshold: 2000, hard: 6000, retain: 500 },
  });
  assert.equal(result.compacted, true);
  assert.ok(["summary", "chunked-summary"].includes(result.strategy));
  assert.ok(result.afterTokens < result.beforeTokens);
  assert.ok(result.messages[0].content.includes("压缩后的交接摘要"));
  assert.ok(result.messages.length < msgs.length);
});
await checkAsync("compactHistory 未超阈值不压缩", async () => {
  const result = await compactHistory({
    model: "unknown-model",
    system: "系统",
    tools: [],
    messages: [{ role: "user", content: "你好" }],
    signal: new AbortController().signal,
    summarize: async () => "不应被调用",
  });
  assert.equal(result.compacted, false);
  assert.equal(result.strategy, "none");
});

// --- tasks 范围变更确认 ---
const task = (id, title, status = "pending") => ({
  id, title, status, createdAt: 1, updatedAt: 1,
});
check("classify 仅状态更新不需确认", () => {
  const change = classifyTaskPlanChange(
    [task("task-1", "写脚本")],
    [task("task-1", "写脚本", "done")],
  );
  assert.equal(change.requiresConfirmation, false);
});
check("classify 新增/改名/删除需确认", () => {
  const active = [task("task-1", "写脚本"), task("task-2", "拆分镜")];
  assert.equal(
    classifyTaskPlanChange(active, [...active, task("task-3", "配音")])
      .requiresConfirmation,
    true,
  );
  assert.equal(
    classifyTaskPlanChange(active, [task("task-1", "改脚本"), active[1]])
      .requiresConfirmation,
    true,
  );
  assert.equal(
    classifyTaskPlanChange(active, [active[0]]).requiresConfirmation,
    true,
  );
});
check("isBlocked 待确认时拦写入不拦只读与计划本身", () => {
  assert.equal(isBlockedByPendingPlan(1, { name: "write_script_draft", access: "draft" }), true);
  assert.equal(isBlockedByPendingPlan(1, { name: "update_storyboard_document", access: "write" }), true);
  assert.equal(isBlockedByPendingPlan(1, { name: "read_document", access: "read" }), false);
  assert.equal(isBlockedByPendingPlan(1, { name: "update_task_plan", access: "draft" }), false);
  assert.equal(isBlockedByPendingPlan(0, { name: "write_script_draft", access: "draft" }), false);
});
await checkAsync("update_task_plan 工具：范围变更进待确认、守卫拦截写入", async () => {
  let active = [], pending = [];
  const tool = createTaskPlanTool({
    tasks: () => active,
    pendingTasks: () => pending,
    apply(next, requiresConfirmation) {
      if (requiresConfirmation) pending = next;
      else active = next;
    },
  });
  const ctx = { signal: new AbortController().signal, emit() {}, messages: [] };
  const first = await tool.run(
    { tasks: [{ title: "写脚本", status: "in_progress" }] },
    ctx,
  );
  assert.equal(first.ok, true);
  assert.equal(JSON.parse(first.content).status, "pending-confirmation");
  assert.equal(active.length, 0);
  assert.equal(pending.length, 1);
  // 守卫：pending 非空时写入工具被拦
  const write = {
    name: "write_script_draft", label: "写草稿", access: "draft",
    description: "", inputSchema: {}, run: () => ({ ok: true, summary: "已写", content: "{}" }),
  };
  const [guarded] = guardPendingTaskPlan([write], () => pending.length);
  const blocked = await guarded.run({}, ctx);
  assert.equal(blocked.ok, false);
  // 用户确认后进度更新直接生效
  active = pending; pending = [];
  const second = await tool.run(
    { tasks: [{ id: active[0].id, title: "写脚本", status: "done" }] },
    ctx,
  );
  assert.equal(JSON.parse(second.content).status, "applied");
  assert.equal(active[0].status, "done");
  const parsed = parseTaskPlanInput([{ title: "" }], []);
  assert.equal(parsed.ok, false);
});

// --- discussionOnly ---
check("discussionOnly 讨论与执行意图区分", () => {
  assert.equal(discussionOnly("这个景别怎么选？"), true);
  assert.equal(discussionOnly("只讨论一下，不要改稿"), true);
  assert.equal(discussionOnly("帮我写一版脚本"), false);
  assert.equal(discussionOnly("把分镜拆出来"), false);
  assert.equal(discussionOnly("随便聊聊", "idea.suggest"), true);
});

// --- web_search 默认关 / 工具不提供 ---
check("webSearch 默认关且工具集无 web_search", () => {
  assert.equal(webSearchAllowed({}), false);
  assert.equal(webSearchAllowed({ webSearchEnabled: true }), true);
  const tools = createWorkflowTools({
    projects: () => [],
    documents: () => [],
    readDraft: () => undefined,
    applyDraft: () => "updated",
  });
  assert.equal(tools.some((t) => t.name === "web_search"), false);
  const prompt = buildAgentSystemPrompt({ projects: [], hasDraft: false });
  assert.ok(prompt.includes("未提供联网搜索"));
  assert.equal(prompt.includes("delegate_task"), false);
});

// --- sessions id / 连接选择键 ---
check("Chat id 符合后端正则 ≤36、webSearch 默认关", () => {
  const chat = createChat();
  assert.ok(isValidChatId(chat.id));
  assert.ok(chat.id.length <= 36);
  assert.equal(chat.webSearchEnabled, false);
  assert.equal(isValidChatId("x".repeat(37)), false);
  assert.equal(isValidChatId("bad id!"), false);
});
check("连接选择与 ModelCenter 共用 frame:chat-connection", () => {
  assert.equal(CONNECTION_CHOICE_KEY, "frame:chat-connection");
  store.set("frame:chat-connection", "conn-1"); // ModelCenter 写入格式：纯 id
  assert.deepEqual(readConnectionChoice(), { id: "conn-1", model: "" });
  saveConnectionChoice({ id: "conn-2", model: "m" });
  assert.equal(store.get("frame:chat-connection"), "conn-2");
  saveConnectionChoice(undefined);
  assert.equal(readConnectionChoice(), undefined);
});

// --- tablePlan ---
function makeBoard() {
  const shots = [
    { ...blank(), title: "开场", desc: "列车进站", voice: "", size: "远景", sec: 3, camera: "固定" },
    { ...blank(), title: "窗边", desc: "", voice: "我选了靠海那边", size: "", sec: 4, camera: "固定" },
    { ...blank(), title: "锁定镜", desc: "灯塔", voice: "故乡", size: "近景", sec: 2, camera: "推", locked: true },
  ];
  const board = documentOf("测试分镜", "proj-1", "分镜", shots);
  board.status = "制作中";
  return board;
}
const project = { id: "proj-1", archived: false };

check("tableIntent 预览/讨论/无关", () => {
  assert.equal(tableIntent("逐镜补齐旁白和景别"), "preview");
  assert.equal(tableIntent("分镜表字段怎么设计比较好？"), "discuss");
  assert.equal(tableIntent("今天天气怎么样"), "other");
});

await checkAsync("tablePlan checked 默认：覆盖已有值不勾、空值勾选", async () => {
  const board = makeBoard();
  const target = targetFor([board], board, undefined, [project]);
  const { job, shots } = await prepareBatches(
    target,
    { id: "c1", model: "m" },
    "逐镜补齐旁白和动作",
    new AbortController().signal,
    { fields: [{ key: "desc" }, { key: "voice" }], fill: true },
  );
  assert.equal(shots.length, 2); // locked 镜不进批次
  assert.equal(job.locked, 1);
  parseBatch(board, job.fields, shots.map((s) => s.no), {
    rows: [
      { no: 1, values: { desc: "列车缓缓进站", voice: "夏天开始了" } },
      { no: 2, values: { desc: "少女倚窗", voice: "我选了靠海的一边" } },
    ],
  });
  job.completed = job.total;
  const plan = finishTable(target, job);
  const desc = plan.fields.find((f) => f.key === "desc");
  const voice = plan.fields.find((f) => f.key === "voice");
  // desc 镜1 已有值 -> 不勾；镜2 空 -> 勾
  assert.equal(desc.entries.find((e) => e.no === 1).checked, false);
  assert.equal(desc.entries.find((e) => e.no === 2).checked, true);
  // voice 镜1 空 -> 勾；镜2 已有值 -> 不勾
  assert.equal(voice.entries.find((e) => e.no === 1).checked, true);
  assert.equal(voice.entries.find((e) => e.no === 2).checked, false);
  const preview = previewData(pendingFromPlan(plan));
  assert.equal(preview.length, 2);
  // apply 只应用勾选：镜1 desc 保持原值，镜2 desc 与镜1 voice 落笔
  const result = applyPlan(plan, project);
  assert.equal(result.applied, 2);
  assert.equal(board.shots[0].desc, "列车进站");
  assert.equal(board.shots[0].voice, "夏天开始了");
  assert.equal(board.shots[1].desc, "少女倚窗");
  assert.equal(board.shots[1].voice, "我选了靠海那边");
});

await checkAsync("tablePlan stale 签名拒绝", async () => {
  const board = makeBoard();
  const target = targetFor([board], board, undefined, [project]);
  const { job, shots } = await prepareBatches(
    target, { id: "c1", model: "m" }, "逐镜填旁白",
    new AbortController().signal,
    { fields: [{ key: "voice" }], fill: true },
  );
  parseBatch(board, job.fields, shots.map((s) => s.no), {
    rows: [
      { no: 1, values: ["新旁白"] },
      { no: 2, values: [null] },
    ],
  });
  job.completed = job.total;
  const plan = finishTable(target, job);
  const pending = pendingFromPlan(plan);
  // 预览后文档被改 -> 签名不一致
  board.shots[0].voice = "用户先改了";
  assert.throws(() => applyPlan(plan, project), /过期|已变化/);
  assert.throws(() => planFromPending(pending, [board], [project]), /过期|已变化/);
  assert.equal(board.shots[0].voice, "用户先改了");
});

await checkAsync("tablePlan locked/已完成/归档拒绝", async () => {
  const board = makeBoard();
  const target = targetFor([board], board, undefined, [project]);
  // parseBatch 填 locked 镜拒绝
  const fields = parseFields(target, { fields: [{ key: "desc" }] });
  assert.throws(
    () => parseBatch(board, fields, [3], { rows: [{ no: 3, values: ["改"] }] }),
    /锁定/,
  );
  // 已完成文档 targetFor 拒绝
  const done = makeBoard();
  done.status = "已完成";
  assert.throws(() => targetFor([done], done, undefined, [project]), /已完成/);
  // 归档项目 targetFor / applyPlan 拒绝
  assert.throws(
    () => targetFor([board], board, undefined, [{ id: "proj-1", archived: true }]),
    /归档/,
  );
  const { job, shots } = await prepareBatches(
    target, { id: "c1", model: "m" }, "逐镜填旁白",
    new AbortController().signal,
    { fields: [{ key: "voice" }], fill: true },
  );
  parseBatch(board, job.fields, shots.map((s) => s.no), {
    rows: [{ no: 1, values: ["新旁白"] }, { no: 2, values: [null] }],
  });
  job.completed = job.total;
  const plan = finishTable(target, job);
  assert.throws(
    () => applyPlan(plan, { id: "proj-1", archived: true }),
    /归档/,
  );
  // 手工把 locked 镜条目塞进计划并勾选 -> apply 拒绝且不落笔
  plan.fields[0].entries.push({
    no: 3, id: board.shots[2].id, label: "锁定镜",
    before: "故乡", value: "改掉", checked: true,
  });
  assert.throws(() => applyPlan(plan, project), /锁定/);
  assert.equal(board.shots[0].voice, "");
  assert.equal(tableSignature(target).length > 0, true);
});

// --- background 后台任务（§2.4）---
check("discussionOnly 逐镜补齐/填写不判讨论（分镜表工具可注册）", () => {
  assert.equal(discussionOnly("逐镜补齐动作和景别"), false);
  assert.equal(discussionOnly("请填写分镜表"), false);
  assert.equal(discussionOnly("只聊聊景别怎么选"), true);
});
check("background demo 默认关、旗标开、taskForChat 按对话取任务", () => {
  store.delete("frame:table-tasks-demo");
  assert.equal(backgroundEnabled(), false);
  store.set("frame:table-tasks-demo", "1");
  assert.equal(backgroundEnabled(), true);
  tasks.value = [
    { id: "t1", chatId: "chat-a", title: "分镜", status: "ready", revision: 1, completed: 1, total: 1 },
    { id: "t2", chatId: "chat-b", title: "分镜2", status: "running", revision: 0, completed: 0, total: 3 },
  ];
  assert.equal(taskForChat("chat-a").status, "ready");
  assert.equal(taskForChat("chat-b").completed, 0);
  assert.equal(taskForChat("chat-x"), undefined);
  tasks.value = [];
  store.delete("frame:table-tasks-demo");
});

console.log(`\nagent-core: ${passed} checks passed`);
