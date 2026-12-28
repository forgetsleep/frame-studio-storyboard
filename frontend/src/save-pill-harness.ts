// SaveStatusPill 三态 harness（2026-12-28）：非 demo 构建，拦截 workspace 接口，
// 直接驱动真实 status/pending/failed refs，验证保存中/已保存/失败+重试与量测。
// 跑法见 frontend/tests/save-pill-demo.mjs。
import "./style.css";
import "./workspace.css";
import { createApp, h } from "vue";
import { createPinia } from "pinia";
import SaveStatusPill from "./components/ui/SaveStatusPill.vue";
import { selectSpace } from "./api/client";
import { loadWorkspace, status, pending, failed, conflict } from "./api/workspace";

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const json = (data: unknown) =>
    new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
  if (url.includes("/api/auth/csrf")) return json({ token: "harness" });
  if (url.includes("/api/frame/workspace"))
    return init?.method === "PUT"
      ? json({ revision: 2 })
      : json({ projects: [], docs: [], workspaceId: "ws-harness", revision: 1, preferences: {} });
  return realFetch(input, init);
};
selectSpace("ws-harness", "me");
await loadWorkspace();

const setState = (name: string) => {
  conflict.value = false;
  if (name === "pending") { failed.value = false; pending.value = true; status.value = "正在保存"; }
  else if (name === "failed") { failed.value = true; pending.value = true; status.value = "未保存到服务器 · 无法连接绘镜服务 · 本机草稿已存 09:12 · 尚未同步服务器"; }
  else { failed.value = false; pending.value = false; status.value = "已保存 · 服务器已同步 09:12"; }
};
setState("saved");
(window as unknown as { __setSaveState: typeof setState }).__setSaveState = setState;

createApp({
  render: () =>
    h("div", { style: "font-size:28px;color:#242423" }, [
      h("h1", { style: "font-size:28px;margin:0 0 16px" }, "服务器状态胶囊三态"),
      h("div", { class: "row", style: "gap:12px;flex-wrap:wrap" }, [h(SaveStatusPill)]),
    ]),
}).use(createPinia()).mount("#app");
