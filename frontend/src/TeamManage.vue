<script setup lang="ts">
import { ref } from "vue";
import TeamStart from "./components/workspace/TeamStart.vue";
import TeamMembers from "./TeamMembers.vue";
const tab = ref<"tasks" | "members">("tasks");
</script>
<template>
  <section class="teamManage">
    <div class="tabs" role="tablist" aria-label="团队页签">
      <button class="tab" :class="{ on: tab === 'tasks' }" role="tab" :aria-selected="tab === 'tasks'" @click="tab = 'tasks'">任务与分工</button>
      <button class="tab" :class="{ on: tab === 'members' }" role="tab" :aria-selected="tab === 'members'" @click="tab = 'members'">成员</button>
    </div>
    <TeamStart v-if="tab === 'tasks'" embedded />
    <TeamMembers v-else />
  </section>
</template>
<style scoped>
.teamManage { color: #242423; }
.teamManage button { color: #242423; }
.tabs { position: static; top: auto; z-index: auto; display: flex; gap: 6px; background: rgba(255,255,255,.72); backdrop-filter: blur(12px); border: 1px solid rgba(36,36,35,.08); border-radius: 999px; padding: 5px; margin: 0 0 14px; width: fit-content; max-width: 100%; }
.tab { border: none; background: transparent; border-radius: 999px; padding: 8px 18px; font-size: 15px; cursor: pointer; min-height: 40px; color: #242423; transition: all .22s cubic-bezier(.22,1,.36,1); white-space: nowrap; }
.tab.on { background: #242423; color: #fff; font-weight: 700; }
@media (prefers-reduced-motion: reduce) { .teamManage * { transition: none !important; } }
</style>
