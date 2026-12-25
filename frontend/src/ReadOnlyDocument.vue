<script setup lang="ts">
import type { Doc } from "./service";
import { provideDiscussion } from "./review/useDiscussion";
import Version from "./Version.vue";
import ReviewWorkspace from "./review/ReviewWorkspace.vue";
import type { Project } from "./api/projectRoles";
const props = defineProps<{ doc: Doc; project?: Project; archived?: boolean }>();
if (props.doc.type === "分镜") provideDiscussion(props.doc.id);
</script>
<template>
  <ReviewWorkspace v-if="doc.type === '分镜'" :doc="doc" :project="props.project" readonly :locked-discussion="props.archived" />
  <main v-else class="reading">
    <router-link :to="'/project/' + doc.parent">‹ 返回项目</router-link>
    <h2>{{ doc.name }}</h2>
    <Version :doc="doc" disabled />
    <small>只读脚本 · {{ doc.status }}</small>
    <div class="columns">
      <p v-if="doc.dual">{{ doc.visual }}</p>
      <p>{{ doc.body || "暂无正文" }}</p>
    </div>
  </main>
</template>
<style scoped>
.reading {
  flex: 1;
  overflow: auto;
  padding: clamp(16px, 4vw, 60px);
  overflow-wrap: anywhere;
}
.columns {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
}
p {
  flex: 1 1 240px;
  white-space: pre-wrap;
  line-height: 1.85;
}
</style>
