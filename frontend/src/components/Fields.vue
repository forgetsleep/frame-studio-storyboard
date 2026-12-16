<script setup lang="ts">
import { Eye } from "lucide-vue-next";
import { fields, type Doc } from "../service";
import { useStudio } from "../store";
import type { Component } from "vue";
const { doc: a } = defineProps<{
  doc: Doc;
  icons: Record<string, Component>;
}>();
const store = useStudio();
function move(i: number, j: number) {
  if (j >= 0 && j < a.order.length) {
    a.order.splice(j, 0, ...a.order.splice(i, 1));
    store.touch(a);
  }
}
</script>
<template>
  <div v-for="(k, i) in a.order" class="row field">
    <component :is="icons[k]" /><span class="grow">{{ fields[k] }}</span
    ><button title="上移" :disabled="!i" @click="move(i, i - 1)">↑</button
    ><button
      title="下移"
      :disabled="i === a.order.length - 1"
      @click="move(i, i + 1)"
    >
      ↓</button
    ><button
      :title="a.hidden.includes(k) ? '显示' : '隐藏'"
      :class="{ muted: a.hidden.includes(k) }"
      @click="
        a.hidden = a.hidden.includes(k)
          ? a.hidden.filter((t) => t !== k)
          : a.hidden.concat(k)
      "
    >
      {{ a.hidden.includes(k) ? "已隐藏" : "显示中" }}<Eye />
    </button>
  </div>
</template>
