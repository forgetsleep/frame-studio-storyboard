// Agent 验收 demo harness（2026-12-28，第二批）：demo 构建下挂载真实 BoardChat，
// store 种子只含一个项目 + 一篇脚本 doc；连接目录 / CSRF / agent/stream SSE
// 由 Playwright route mock（见 tests/agent-harness-demo.mjs），不连真实后端。
// 本文件与 agent-harness.html / vite.agent.config.mjs 可保留在副本中复跑验收。
import "./style.css";
import "./workspace.css";
import { createApp, defineComponent, h } from "vue";
import { createPinia } from "pinia";
import { createRouter, createMemoryHistory } from "vue-router";
import BoardChat from "./components/ai/BoardChat.vue";
import TaskHub from "./agent/TaskHub.vue";
import { active } from "./api/spaces";
import { user } from "./api/auth";
import { documentOf, project } from "./service";
import { useStudio } from "./store";

export const SCRIPT_ID = "11111111-1111-4111-8111-111111111111";
export const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
export const SCRIPT_BODY = [
  "清晨，少女推开临海小屋的木门，海风卷起窗帘。",
  "她沿着礁石走向灯塔，手里攥着一封未寄出的信。",
  "夕阳沉入海面，她把信折成纸船，轻轻放进潮水里。",
].join("\n");

// 只在无种子时写入：确认新建分镜后 reload（staged 场景预置 chat.draft）
// 必须保留 store 里已生成的文档，不能被 harness 重新播种覆盖。
function seedIfEmpty() {
  try {
    const raw = localStorage.getItem("huijing2");
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.docs?.some((d: { id?: string }) => d.id === SCRIPT_ID)) return;
  } catch {
    /* 损坏的种子按空处理，重新播种 */
  }
  const proj = {
    ...project("海边来信"),
    id: PROJECT_ID,
    brief: "30 秒海边短片：少女与一封未寄出的信。",
    leaderId: "me",
    creatorId: "me",
  };
  const script = {
    ...documentOf("海边来信 · 脚本", PROJECT_ID, "脚本"),
    id: SCRIPT_ID,
    body: SCRIPT_BODY,
  };
  localStorage.setItem(
    "huijing2",
    JSON.stringify({
      projects: [proj],
      docs: [script],
      assets: [],
      scenes: {},
      sources: {},
      catalog: {},
      folders: [],
      members: [],
      logs: [],
      welcome: false,
      view: 0,
      sort: 0,
    }),
  );
}
seedIfEmpty();
user.value = { id: "me", username: "julian", displayName: "Julian", role: "MANAGER" };
// 后台任务验收（§2.4）：旗标开启时挂 TaskHub（与 App 根同一组件）并设当前空间，
// 任务 API 由 Playwright mock；无旗标时与第二批 harness 行为一致。
const tableTasksDemo =
  (() => { try { return localStorage.getItem("frame:table-tasks-demo") === "1"; } catch { return false; } })();
if (tableTasksDemo)
  active.value = { id: "space-1", name: "个人空间", type: "PERSONAL" } as never;

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: "/:pathMatch(.*)*", component: { template: "<div/>" } }],
});

const Root = defineComponent({
  setup() {
    const store = useStudio();
    const scriptDoc = () => store.d.docs.find((d) => d.id === SCRIPT_ID);
    // Playwright 断言入口：深拷贝快照，避免断言读到响应式代理的中间态。
    (window as unknown as { __agentHarness: unknown }).__agentHarness = {
      scriptId: SCRIPT_ID,
      projectId: PROJECT_ID,
      scriptBody: SCRIPT_BODY,
      snapshot: () =>
        JSON.parse(
          JSON.stringify({ projects: store.d.projects, docs: store.d.docs }),
        ),
    };
    return () =>
      h(
        "main",
        {
          style:
            "width:min(560px,100%);height:100%;margin:0 auto;display:flex;box-sizing:border-box",
        },
        // seedIfEmpty 保证脚本 doc 存在。
        [h(BoardChat, { doc: scriptDoc()!, chosen: [] }), ...(tableTasksDemo ? [h(TaskHub)] : [])],
      );
  },
});

createApp(Root).use(createPinia()).use(router).mount("#app");
