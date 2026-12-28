<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import {
  tasks,
  taskError,
  controlTask,
  useTaskMonitor,
  type BackgroundTask,
} from "./background";
import { useStudio } from "../store";

// 全局后台任务入口（§2.4）：只挂 App 根一处。关页面重开靠轮询恢复任务列表；
// 点任务跳回对应文档的助手抽屉（chatId 即 doc.id，类型查 store，
// 新建分镜未落文档时 chat 在脚本上，回脚本页）。浅色玻璃、字号写死、无黑块。
useTaskMonitor();
const router = useRouter();
const store = useStudio();
const open = ref(false),
  problem = ref(""),
  changing = ref("");
const labels = {
  running: "生成中",
  ready: "待确认",
  paused: "已暂停",
  failed: "已中断",
};
const ready = computed(() => tasks.value.filter((t) => t.status === "ready"));
const notice = ref<BackgroundTask>();
watch(ready, (next, old) => {
  const newTask = next.find((t) => !old.some((x) => x.id === t.id));
  if (newTask) notice.value = newTask;
  else if (!next.some((t) => t.id === notice.value?.id))
    notice.value = undefined;
});
function go(t: BackgroundTask) {
  open.value = false;
  notice.value = undefined;
  const doc = store.d.docs.find((d) => d.id === t.chatId);
  router.push("/" + (doc?.type === "分镜" ? "board" : "script") + "/" + t.chatId);
}
async function command(
  t: BackgroundTask,
  action: "pause" | "resume" | "cancel",
) {
  changing.value = t.id;
  problem.value = "";
  try {
    await controlTask(t, action);
  } catch (e) {
    problem.value = (e as Error).message;
  } finally {
    changing.value = "";
  }
}
</script>
<template>
  <Teleport to="body">
    <aside class="taskHub" v-if="tasks.length" aria-label="后台分镜任务">
      <section class="notice" v-if="notice && !open" role="status">
        <button @click="go(notice)">{{ notice.title }} 已生成 · 查看结果</button>
        <button aria-label="关闭通知" @click="notice = undefined">×</button>
      </section>
      <section v-if="open" class="tray">
        <header>
          <b>后台分镜任务</b><button @click="open = false">收起</button>
        </header>
        <p v-if="problem || taskError" role="alert">{{ problem || taskError }}</p>
        <article v-for="t in tasks" :key="t.id">
          <button class="title" @click="go(t)">{{ t.title }}</button>
          <progress :max="t.total" :value="t.completed" />
          <small>
            {{ labels[t.status] }} · {{ t.completed }} / {{ t.total }} 批
            {{ t.failure }}
          </small>
          <footer>
            <button @click="go(t)">
              {{ t.status === "ready" ? "查看结果" : "打开对话" }}
            </button>
            <button
              v-if="t.status !== 'ready'"
              :disabled="!!changing"
              @click="command(t, t.status === 'running' ? 'pause' : 'resume')"
            >
              {{ t.status === "running" ? "暂停" : "继续" }}
            </button>
            <button
              v-if="t.status !== 'ready'"
              :disabled="!!changing"
              @click="command(t, 'cancel')"
            >
              取消生成
            </button>
          </footer>
        </article>
      </section>
      <button class="trigger" @click="open = !open">
        后台任务 {{ tasks.length }}
        <span v-if="ready.length">· {{ ready.length }} 待确认</span>
      </button>
    </aside>
  </Teleport>
</template>
<style scoped>
.taskHub {
  position: fixed;
  bottom: 16px;
  right: 18px;
  z-index: 3500;
  display: flex;
  align-items: flex-end;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
  line-height: 1.55;
  color: #2f3955;
  max-width: calc(100vw - 36px);
}
section,
.trigger {
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(14px) saturate(1.4);
  box-shadow: 0 8px 30px rgba(60, 80, 130, 0.16);
  border: 1px solid rgba(120, 140, 180, 0.3);
}
.trigger {
  color: #24304d;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.trigger span {
  color: #2f5fc0;
  font-size: 13px;
}
.tray {
  width: min(336px, 88vw);
  max-height: 64vh;
  overflow: auto;
  padding: 14px;
  font-size: 13px;
}
.notice,
header,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}
.notice {
  padding: 10px;
  max-width: 360px;
  font-size: 13px;
}
button {
  color: inherit;
  cursor: pointer;
  background: none;
  border: 0;
  font-size: 13px;
  padding: 2px 4px;
}
article {
  border-top: 1px solid #e5e9f0;
  margin-top: 10px;
  padding-top: 10px;
  font-size: 13px;
}
.title {
  text-align: left;
  font-weight: 600;
  font-size: 13px;
  overflow-wrap: anywhere;
}
progress {
  width: 100%;
  height: 7px;
  accent-color: #426bcc;
  display: block;
  margin: 5px 0;
}
small {
  font-size: 12px;
  color: #596583;
}
footer {
  justify-content: flex-start;
  margin-top: 6px;
  color: #375fb6;
  font-size: 13px;
}
p[role="alert"] {
  font-size: 12px;
  color: #a23924;
}
</style>
