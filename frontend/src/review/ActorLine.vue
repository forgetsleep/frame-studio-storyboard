<script setup lang="ts">
import { useDiscussion, type Actor } from "./useDiscussion";
const { actor } = defineProps<{ actor: Actor; me?: boolean }>();
const { now } = useDiscussion();
function ago(t: number) {
  if (!t) return "时间未知";
  const m = Math.floor((now.value - t) / 60000);
  return m < 1
    ? "刚刚"
    : m < 60
      ? m + "分钟前"
      : m < 1440
        ? Math.floor(m / 60) + "小时前"
        : Math.floor(m / 1440) + "天前";
}
</script>
<template>
  <div class="row actor-line">
    <img
      style="border-radius: 50%; object-fit: cover"
      v-if="actor.avatar"
      :src="actor.avatar"
      width="33"
      height="33"
    /><span v-else>{{ actor.name?.[0] || "?" }}</span>
    <div class="grow">
      <b>{{ actor.name }}</b
      >{{ me ? " · 我" : ""
      }}<small
        >{{ actor.job }} ·
        <time
          :title="
            actor.createdAt ? new Date(actor.createdAt).toLocaleString() : ''
          "
          >{{ ago(actor.createdAt) }}</time
        ></small
      >
    </div>
    <slot />
  </div>
</template>
<style scoped>
.actor-line {
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}
.actor-line > span {
  display: grid;
  place-items: center;
  width: 33px;
  height: 33px;
  border-radius: 50%;
  background: #e2e9ff;
  color: #364d86;
  font-size: 15px;
  font-weight: 600;
}
.actor-line small {
  flex-wrap: wrap;
  gap: 4px;
}
</style>
