<script setup lang="ts">
import { computed, ref } from "vue";
import type { Doc } from "./service";
import type { Snapshot } from "./history";
import { compare } from "./comparison";
import { src } from "./storage/media";
import { ArrowLeftRight } from "lucide-vue-next";
const props = defineProps<{ doc: Doc; history: Snapshot[]; initial: number }>();
const left = ref(props.initial),
  right = ref(props.doc.version),
  only = ref(true);
const options = computed(() => [
  { data: props.doc, name: "当前稿" },
  ...props.history.map((h) => ({
    data: h.data,
    name: h.name || h.note || "历史版本",
  })),
]);
function read(n: number) {
  return options.value.find((o) => o.data.version === n)!.data;
}
const rows = computed(() => compare(read(left.value), read(right.value)));
const changes = computed(() => rows.value.filter((r) => r.kind !== "未变"));
const visible = computed(() => (only.value ? changes.value : rows.value));
function swap() {
  const n = left.value;
  left.value = right.value;
  right.value = n;
}
</script>
<template>
  <div class="compare">
    <div class="choices">
      <select v-model="left" aria-label="基准版本">
        <option
          v-for="v in options"
          :key="v.data.version"
          :value="v.data.version"
          :disabled="v.data.version === right"
        >
          v{{ v.data.version }} · {{ v.name }}
        </option>
      </select>
      <button title="交换版本" @click="swap"><ArrowLeftRight /></button>
      <select v-model="right" aria-label="对照版本">
        <option
          v-for="v in options"
          :key="v.data.version"
          :value="v.data.version"
          :disabled="v.data.version === left"
        >
          v{{ v.data.version }} · {{ v.name }}
        </option>
      </select>
    </div>
    <div class="filter">
      <strong>{{ changes.length }} 处变化</strong
      ><label><input type="checkbox" v-model="only" />只看变化</label>
    </div>
    <div class="results" :key="left + '-' + right + '-' + only">
      <p v-if="!visible.length">所比较的字段没有变化</p>
      <article v-for="r in visible" :key="r.title">
        <header>
          <span :data-kind="r.kind">{{ r.kind }}</span
          >{{ r.title }}
        </header>
        <div v-if="r.leftImage || r.rightImage" class="pair">
          <div v-for="(url, i) in [r.leftImage, r.rightImage]" :key="i">
            <img
              v-if="url"
              :src="src(url)"
              loading="lazy"
              alt="镜头画面"
            /><template v-else>无画面</template>
          </div>
        </div>
        <div v-for="v in r.values" :key="v.label" class="field">
          <small>{{ v.label }}</small>
          <div class="pair">
            <div>
              <b>v{{ left }}</b
              >{{ v.left || "—" }}
            </div>
            <div>
              <b>v{{ right }}</b
              >{{ v.right || "—" }}
            </div>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
<style scoped>
.compare {
  display: flex;
  flex-direction: column;
  height: 68dvh;
  min-height: 0;
  border-top: 1px solid var(--line);
  font-size: 14px;
}
.choices {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 8px;
  padding: 14px 18px 8px;
}
select {
  min-width: 0;
  width: 100%;
  text-overflow: ellipsis;
  padding: 9px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: white;
}
.filter,
header,
label {
  display: flex;
  gap: 8px;
  align-items: center;
}
.filter {
  justify-content: space-between;
  padding: 6px 20px 14px;
}
label input {
  width: auto !important;
  margin: 0 !important;
}
.results {
  overflow: auto;
  padding: 0 18px 16px;
  background: #f8f8f6;
  overflow-wrap: anywhere;
}
article {
  border: 1px solid var(--line);
  padding: 14px;
  margin-top: 14px;
  border-radius: 10px;
  background: white;
}
header {
  font-weight: 600;
  margin-bottom: 10px;
}
span {
  background: #edf1ff;
  color: #364e94;
  padding: 4px 7px;
  border-radius: 6px;
  flex: none;
  font-size: 12px;
}
span[data-kind="新增"] {
  background: #e1f5eb;
  color: #146649;
}
span[data-kind="删除"] {
  background: #feece8;
  color: #a33f31;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  white-space: pre-wrap;
  line-height: 1.65;
}
img {
  width: 100%;
  max-height: 205px;
  object-fit: contain;
  background: #f5f5f3;
  border-radius: 6px;
}
.field {
  margin-top: 10px;
}
small {
  display: block;
  color: #62635f;
  margin-bottom: 5px;
}
.field .pair > div {
  padding: 9px;
  background: #fff1e9;
  border-radius: 6px;
}
.field .pair > div + div {
  background: #e6f6ef;
}
b {
  font-size: 11px;
  margin-right: 8px;
  color: #616460;
}
@media (max-width: 600px) {
  .field .pair {
    grid-template-columns: 1fr;
  }
  .results {
    padding: 0 8px 8px;
  }
  .choices {
    padding: 10px 8px;
    gap: 3px;
  }
  article {
    padding: 10px;
  }
}
</style>
