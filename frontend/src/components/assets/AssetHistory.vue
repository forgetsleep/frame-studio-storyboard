<script setup lang="ts">
import { computed, ref } from "vue";
import type { ProjectEntity } from "../../service";
import { differences } from "../../services/assetVersions";
import { src } from "../../storage/media";
const { card, allowed } = defineProps<{
  card: ProjectEntity;
  allowed: boolean;
}>();
defineEmits<{ restore: [revision: number] }>();
const left = ref(0),
  right = ref(0);
const versions = computed(() => [card, ...(card.history ?? [])]);
const a = computed(
  () =>
    versions.value.find((v) => v.revision === left.value) ?? versions.value[1],
);
const b = computed(
  () => versions.value.find((v) => v.revision === right.value) ?? card,
);
const diff = computed(() => (a.value ? differences(a.value, b.value) : []));
</script>
<template>
  <details class="versions">
    <summary>
      版本历史 · 当前 v{{ card.revision }} ·
      {{ card.history?.length ?? 0 }} 条存档
    </summary>
    <template v-if="a">
      <p>比较已保存的设定。恢复会新增版本，镜头关联和单镜例外保持不变。</p>
      <div class="pair">
        <label
          >恢复来源<select aria-label="恢复来源" v-model.number="left">
            <option :value="0">上一个版本</option>
            <option v-for="v in card.history" :value="v.revision">
              v{{ v.revision }} ·
              {{ new Date(v.archivedAt).toLocaleString() }} 存档
            </option>
          </select></label
        >
        <label
          >对比版本<select aria-label="对比版本" v-model.number="right">
            <option :value="0">当前版本</option>
            <option v-for="v in card.history" :value="v.revision">
              v{{ v.revision }}
            </option>
          </select></label
        >
      </div>
      <div class="pair">
        <section v-for="v in [a, b]">
          <strong>v{{ v.revision }} · {{ v.name }}</strong>
          <div>
            <img
              v-for="key in v.references"
              :src="src(key)"
              alt="参考图"
            /><small v-if="!v.references.length">无参考图</small>
          </div>
        </section>
      </div>
      <p v-if="JSON.stringify(a.references) !== JSON.stringify(b.references)">
        参考图或顺序已变化
      </p>
      <div v-for="[name, x, y] in diff">
        <small>{{ name }}</small>
        <div class="pair">
          <span>{{ x || "—" }}</span
          ><span>{{ y || "—" }}</span>
        </div>
      </div>
      <p v-if="!diff.length">文字设定相同</p>
      <button v-if="allowed" @click="$emit('restore', a.revision)">
        恢复 v{{ a.revision }} 为新版本
      </button>
    </template>
    <p v-else>下次修改并保存时，将自动保留当前版本。</p>
  </details>
</template>
<style scoped>
.versions {
  padding: 12px;
  background: #edf3ed;
  border-radius: 12px;
  margin-bottom: 12px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  padding: 8px 0;
  white-space: pre-wrap;
}
select {
  width: 100%;
  padding: 6px;
  border: 1px solid #cad9ce;
  border-radius: 6px;
}
img {
  width: 31%;
  height: 76px;
  object-fit: contain;
  margin-right: 2%;
}
button {
  background: #18583f;
  color: white;
  padding: 9px;
  border-radius: 8px;
}
</style>
