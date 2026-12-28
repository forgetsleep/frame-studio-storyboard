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
useTaskMonitor();
const router = useRouter();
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
  router.push("/chat/" + t.chatId);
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
    <aside class="task-hub" v-if="tasks.length" aria-label="后台分镜任务">
      <section class="notice" v-if="notice && !open" role="status">
        <button @click="go(notice)">
          {{ notice.title }} 已生成 · 查看结果
        </button>
        <button aria-label="关闭通知" @click="notice = undefined">×</button>
      </section>
      <section v-if="open" class="tray">
        <header>
          <b>后台分镜任务</b><button @click="open = false">收起</button>
        </header>
        <p v-if="problem || taskError" role="alert">
          {{ problem || taskError }}
        </p>
        <article v-for="t in tasks" :key="t.id">
          <button class="title" @click="go(t)">{{ t.title }}</button>
          <progress :max="t.total" :value="t.completed" />
          <small
            >{{ labels[t.status] }} · {{ t.completed }} / {{ t.total }} 批
            {{ t.failure }}</small
          >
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
        <span v-if="ready.length"> · {{ ready.length }} 待确认</span>
      </button>
    </aside>
  </Teleport>
</template>
<style scoped>
.task-hub {
  position: fixed;
  bottom: 16px;
  right: 18px;
  z-index: 3500;
  display: flex;
  align-items: flex-end;
  flex-direction: column;
  gap: 8px;
  font: 13px/1.55 system-ui;
  color: #19253e;
  max-width: calc(100vw - 36px);
}
section,
.trigger {
  border-radius: 14px;
  background: white;
  box-shadow: 0 5px 30px #17295524;
  border: 1px solid #dae1ef;
}
.trigger {
  background: #263654;
  color: white;
  padding: 7px 14px;
}
.trigger span {
  color: #c4e6ff;
}
.tray {
  width: min(336px, 88vw);
  max-height: 64vh;
  overflow: auto;
  padding: 14px;
}
.notice,
header,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.notice {
  padding: 10px;
  max-width: 360px;
}
button {
  color: inherit;
  cursor: pointer;
}
article {
  border-top: 1px solid #e5e9f0;
  margin-top: 10px;
  padding-top: 10px;
}
.title {
  text-align: left;
  font-weight: 600;
  overflow-wrap: anywhere;
}
progress {
  width: 100%;
  height: 7px;
  accent-color: #426bcc;
}
footer {
  justify-content: flex-start;
  margin-top: 6px;
  color: #375fb6;
}
</style>
