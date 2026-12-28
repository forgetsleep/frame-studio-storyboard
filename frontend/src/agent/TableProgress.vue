<script setup lang="ts">
import { computed } from "vue";
import type { BackgroundTask } from "./background";

// 后台任务进度卡（§2.4 移植，适配 Julian 五字段）：只展示进度与已生成条目，
// 暂停/继续/取消走后端控制；ready 后点「查看预览」收集进逐格确认，
// 本卡不写项目。浅色玻璃、字号写死、无黑块。
const props = defineProps<{
  task: BackgroundTask;
  busy: boolean;
  blockedHint?: string;
}>();
defineEmits<{ review: []; pause: []; cancel: []; resume: [] }>();
const label = computed(
  () =>
    ({
      running: "生成中",
      ready: "待确认",
      paused: "已暂停",
      failed: "生成中断",
    })[props.task.status],
);
</script>
<template>
  <section class="tableProgress" aria-label="分镜表后台生成进度">
    <header>
      <strong role="status">{{ label }} · {{ task.completed }} / {{ task.total }} 批</strong>
      <span>{{ task.title }}</span>
      <button v-if="task.status === 'ready'" :disabled="busy" @click="$emit('review')">
        查看预览
      </button>
      <button v-else-if="task.status === 'running'" :disabled="busy" @click="$emit('pause')">
        暂停
      </button>
      <button v-else :disabled="busy" @click="$emit('resume')">继续生成</button>
      <button :disabled="busy" @click="$emit('cancel')">取消生成</button>
    </header>
    <progress :value="task.completed" :max="task.total" />
    <small>
      <template v-if="task.status === 'ready'">
        全部批次已完成，逐格勾选确认后才写入分镜。
      </template>
      <template v-else-if="task.status === 'running'">
        后台生成中，可以关掉页面，回来继续看进度。
      </template>
      <template v-else>
        {{ task.failure || "已完成的批次会保留，继续时从未完成的批次开始。" }}
      </template>
      <template v-if="blockedHint"> {{ blockedHint }}</template>
      · 尚未修改项目
    </small>
  </section>
</template>
<style scoped>
.tableProgress {
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(14px) saturate(1.4);
  border: 1px solid rgba(120, 140, 180, 0.28);
  border-radius: 14px;
  padding: 10px 14px;
  margin-bottom: 8px;
  color: #2f3955;
  font-size: 13px;
  line-height: 1.55;
  min-width: 0;
  box-shadow: 0 6px 24px rgba(60, 80, 130, 0.1);
}
header {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  font-size: 13px;
}
header strong {
  font-size: 13px;
}
header span {
  margin-right: auto;
  font-size: 12px;
  color: #596583;
  overflow-wrap: anywhere;
}
button {
  background: rgba(255, 255, 255, 0.9);
  color: #2f3955;
  border: 1px solid #cdd7eb;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
  cursor: pointer;
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
progress {
  width: 100%;
  height: 6px;
  accent-color: #415ab8;
  display: block;
  margin: 7px 0 5px;
}
small {
  font-size: 12px;
  color: #596583;
}
</style>
