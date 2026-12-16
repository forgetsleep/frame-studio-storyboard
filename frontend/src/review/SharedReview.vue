<script setup lang="ts">
import { useRoute } from "vue-router";
import { provideDiscussion } from "./useDiscussion";
import ReviewWorkspace from "./ReviewWorkspace.vue";
const route = useRoute();
const safeId = (value: unknown) =>
  /^[a-zA-Z0-9_-]{1,64}$/.test(String(value)) ? String(value) : "invalid";
const { shared, error } = provideDiscussion(
  safeId(route.params.id),
  safeId(route.query.space || ""),
);
</script>
<template>
  <ReviewWorkspace v-if="shared" :doc="shared" external />
  <div v-else class="row">
    <router-link to="/0">返回工作空间</router-link
    >{{ error || "正在加载分镜…" }}
  </div>
</template>
