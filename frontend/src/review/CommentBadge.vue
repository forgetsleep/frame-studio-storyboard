<script setup lang="ts">
import { MessageCircle } from "lucide-vue-next";
import { useDiscussion } from "./useDiscussion";
defineProps<{ id: string }>();
const { counts } = useDiscussion();
</script>
<template>
  <button
    v-if="counts.get(id)"
    class="note-badge"
    :aria-label="'查看 ' + counts.get(id) + ' 条评论'"
    @dblclick.stop
  >
    <MessageCircle />{{ counts.get(id) }}
  </button>
</template>
<style scoped>
button.note-badge {
  position: absolute;
  z-index: 2;
  left: 7px;
  top: 7px;
  background: #121519cb;
  color: white;
  min-height: 28px;
  padding: 4px 8px;
  gap: 5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
button.note-badge:hover {
  background: #111;
}
</style>
