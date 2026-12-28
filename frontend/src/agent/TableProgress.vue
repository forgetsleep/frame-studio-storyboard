<script setup lang="ts">
import { computed } from "vue";
import type { TableJob } from "./tablePlan";
const props = defineProps<{
  job: TableJob;
  running: boolean;
  ready?: boolean;
  busy: boolean;
  status: string;
  syncing: boolean;
  visible: boolean;
}>();
defineEmits<{ review: []; pause: []; cancel: []; resume: [] }>();
const rows = computed(() => {
  const values = new Map<
    number,
    { label: string; cells: Map<string, string> }
  >();
  for (const field of props.job.fields)
    for (const e of field.entries) {
      const row = values.get(e.no) ?? {
        label: e.label,
        cells: new Map<string, string>(),
      };
      row.cells.set(field.column.id, e.value);
      values.set(e.no, row);
    }
  return [...values].sort(([a], [b]) => b - a);
});
</script>
<template>
  <section class="table-progress" aria-label="分镜表生成进度">
    <header>
      <strong role="status"
        >{{
          ready
            ? "待确认"
            : running
              ? "生成中"
              : job.failure
                ? "生成中断"
                : "已暂停"
        }}
        · {{ job.completed }} / {{ job.total }} 批</strong
      >
      <span
        >{{ job.fields.length }} / {{ job.columnCount }} 列 ·
        {{ job.shotCount }} 镜</span
      >
      <button v-if="ready" :disabled="busy" @click="$emit('review')">
        查看预览</button
      ><button v-else-if="running" @click="$emit('pause')">暂停</button>
      <button v-else :disabled="busy" @click="$emit('resume')">继续生成</button>
      <button :disabled="busy && !running" @click="$emit('cancel')">
        取消生成
      </button>
    </header>
    <progress :value="job.completed" :max="job.total" />
    <small
      >{{
        ready
          ? "全部批次已完成"
          : syncing
            ? "正在保存进度…"
            : running
              ? status
              : job.failure || "已完成的批次会保留，继续时从未完成的批次开始。"
      }}
      · 尚未修改项目</small
    >
    <div v-if="visible" class="results" tabindex="0">
      <table>
        <thead>
          <tr>
            <th>镜号</th>
            <th v-for="f in job.fields" :key="f.column.id">
              {{ f.column.name }} <small>{{ f.column.kind }}</small>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="[no, row] in rows" :key="no">
            <th :title="row.label">{{ no }}</th>
            <td v-for="f in job.fields" :key="f.column.id">
              {{ row.cells.get(f.column.id) ?? "—" }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <small v-else>请恢复原文档的访问权限。</small>
  </section>
</template>
<style scoped>
.table-progress {
  background: #f6f8fe;
  border: 1px solid #dbe2fa;
  border-radius: 13px;
  padding: 10px 14px;
  margin-bottom: 8px;
  color: #2f3955;
  font-size: 13px;
  min-width: 0;
}
header {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
header span {
  margin-right: auto;
}
button {
  background: white;
  border: 1px solid #cdd7eb;
  padding: 4px 9px;
  border-radius: 7px;
}
progress {
  width: 100%;
  height: 6px;
  accent-color: #415ab8;
  display: block;
  margin: 6px 0;
}
.results {
  overflow: auto;
  max-height: min(22vh, 175px);
  margin-top: 6px;
}
table {
  width: 100%;
  border-spacing: 0;
  text-align: left;
  font-size: 12px;
}
td,
th {
  padding: 5px 8px;
  border-bottom: 1px solid #e3e8f4;
  min-width: 120px;
  overflow-wrap: anywhere;
}
th:first-child {
  min-width: 44px;
}
thead th {
  position: sticky;
  top: 0;
  background: #edf1fb;
}
small {
  color: #596583;
}
</style>
