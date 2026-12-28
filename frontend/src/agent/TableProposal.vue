<script setup lang="ts">
import { computed } from "vue";
import type { PendingTable } from "./tablePlan";

// 分镜表逐格预览确认（§2.4 移植，适配 Julian 五字段 desc/voice/size/sec/camera）：
// 字段级 + 逐格勾选，覆盖已有值的条目默认未勾选（tablePlan 保证）；
// 本组件只改勾选状态并发 apply/cancel，写入由 BoardChat 在 before 指纹
// 复检（planFromPending/applyPlan）通过后才执行，不自动写、不覆盖用户草稿。
// 浅色玻璃、字号写死、无黑块（主按钮浅蓝底深字）。
const props = defineProps<{
  pending: PendingTable;
  busy: boolean;
}>();
const emit = defineEmits<{ apply: []; discard: []; change: [] }>();
const checkedCount = computed(() =>
  props.pending.fields
    .filter((f) => f.checked)
    .reduce((n, f) => n + f.entries.filter((e) => e.checked).length, 0),
);
</script>
<template>
  <section class="tableProposal" aria-label="分镜表预览">
    <h4>分镜表预览待勾选</h4>
    <p class="hint">
      逐项勾选后确认应用；覆盖已有值的条目默认未勾选。
      <template v-if="pending.locked">已跳过 {{ pending.locked }} 个锁定镜头。</template>
      确认前不会写入分镜。
    </p>
    <div v-for="field in pending.fields" :key="field.key" class="field">
      <label class="fieldHead">
        <input type="checkbox" v-model="field.checked" @change="emit('change')" />
        <span>{{ field.label }}（{{ field.entries.length }} 项）</span>
      </label>
      <label
        v-for="entry in field.entries"
        :key="entry.id + field.key"
        class="entry"
      >
        <input
          type="checkbox"
          v-model="entry.checked"
          :disabled="!field.checked"
          :aria-label="field.label + ' 镜 ' + entry.no"
          @change="emit('change')"
        />
        <span class="entryText">
          镜头 {{ entry.no }}<template v-if="entry.label"> · {{ entry.label }}</template><br />
          <span class="before">{{ entry.before || "（空）" }} → </span>{{ entry.value }}
        </span>
      </label>
    </div>
    <div class="actions">
      <button
        class="primary"
        :disabled="busy || !checkedCount"
        @click="emit('apply')"
      >
        确认应用 {{ checkedCount }} 项
      </button>
      <button :disabled="busy" @click="emit('discard')">放弃预览</button>
    </div>
  </section>
</template>
<style scoped>
.tableProposal {
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(14px) saturate(1.4);
  border: 1px solid rgba(120, 140, 180, 0.28);
  border-radius: 14px;
  padding: 12px 14px;
  color: #2f3955;
  font-size: 13px;
  line-height: 1.55;
  box-shadow: 0 6px 24px rgba(60, 80, 130, 0.1);
  min-width: 0;
}
h4 {
  margin: 0 0 4px;
  font-size: 14px;
  color: #24304d;
}
.hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: #596583;
}
.field {
  margin-top: 8px;
}
.fieldHead {
  display: flex;
  gap: 7px;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  color: #24304d;
  cursor: pointer;
}
.entry {
  display: flex;
  gap: 7px;
  align-items: flex-start;
  padding: 5px 0 5px 22px;
  font-size: 13px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.entryText {
  min-width: 0;
}
.before {
  color: #7a8499;
  font-size: 12px;
}
.actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  flex-wrap: wrap;
}
button {
  background: rgba(255, 255, 255, 0.9);
  color: #2f3955;
  border: 1px solid #cdd7eb;
  padding: 6px 14px;
  border-radius: 9px;
  font-size: 13px;
  cursor: pointer;
}
button.primary {
  background: #dbe7ff;
  border-color: #a9c2f2;
  color: #1d3a75;
  font-weight: 600;
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
