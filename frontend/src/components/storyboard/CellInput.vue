<script setup lang="ts">
import type { Column } from "../../service";
const {
  column: c,
  value,
  disabled,
} = defineProps<{ column: Column; value: string; disabled?: boolean }>();
const emit = defineEmits<{ edit: [value: string] }>();
function edit(e: Event) {
  const el = e.target as HTMLInputElement;
  if (el.validity.valid) emit("edit", el.value);
}
</script>
<template>
  <select
    v-if="c.kind === '单选'"
    :aria-label="c.name"
    :value="value"
    :disabled="disabled"
    @change="edit"
  >
    <option value="">未填写</option>
    <option v-for="o in c.options" :key="o">{{ o }}</option>
  </select>
  <input
    v-else-if="c.kind === '勾选'"
    type="checkbox"
    :aria-label="c.name"
    :checked="value === '是'"
    :indeterminate="!value"
    :disabled="disabled"
    @change="
      emit('edit', ($event.target as HTMLInputElement).checked ? '是' : '否')
    "
  />
  <textarea
    v-else-if="c.kind === '长文本'"
    :aria-label="c.name"
    :value="value"
    :disabled="disabled"
    rows="3"
    maxlength="4000"
    @input="edit"
  />
  <input
    v-else
    :aria-label="c.name"
    :type="c.kind === '数字' ? 'number' : c.kind === '日期' ? 'date' : 'text'"
    step="any"
    maxlength="4000"
    :value="value"
    :disabled="disabled"
    @input="edit"
  />
</template>
<style scoped>
select,
input:not([type="checkbox"]),
textarea {
  width: 100%;
  min-width: 110px;
  max-width: 100%;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid #dedfda;
  border-radius: 6px;
  padding: 6px;
}
input[type="checkbox"] {
  width: 17px;
  height: 17px;
  accent-color: #286b53;
}
textarea {
  resize: vertical;
  line-height: 1.45;
}
</style>
