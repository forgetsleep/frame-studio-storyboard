<script setup lang="ts">
import { computed, ref } from "vue";
import { ChevronDown, ChevronRight, Search, X } from "lucide-vue-next";
import type { Doc } from "./service";
import { diffChips, diffGroups, type DiffGroup, type DiffType } from "./teamVersion";

// 团队版差异清单（里程碑/双节点对比/与当前对比/批准检查单共用）：
// 摘要胶囊点选筛选类型（再点取消），按镜头折叠，搜索镜头号/标题。
// 胶囊计数与清单同口径（见 teamVersion.diffGroups）。
const props = defineProps<{
  older: Doc;
  newer: Doc;
  title?: string;
  // 外部受控筛选（里程碑卡胶囊点击时传入）；不传则组件内自管。
  type?: DiffType | "";
}>();
const emit = defineEmits<{
  locate: [shotId: string];
  "update:type": [type: DiffType | ""];
}>();

const innerType = ref<DiffType | "">("");
const activeType = computed<DiffType | "">(() =>
  props.type !== undefined ? props.type : innerType.value,
);
function setType(t: DiffType | "") {
  innerType.value = t;
  emit("update:type", t);
}
function toggleType(t: DiffType) {
  setType(activeType.value === t ? "" : t);
}

const query = ref("");
const chips = computed(() => diffChips(props.older, props.newer));
const groups = computed(() => diffGroups(props.older, props.newer));
const totalDetails = computed(() =>
  groups.value.reduce((n, g) => n + g.details.length, 0),
);

type VisibleGroup = DiffGroup & { shown: DiffGroup["details"] };
const visible = computed<VisibleGroup[]>(() => {
  const q = query.value.trim().toLowerCase();
  return groups.value
    .map((g) => ({
      ...g,
      shown: activeType.value
        ? g.details.filter((d) => d.type === activeType.value)
        : g.details,
    }))
    .filter((g) => g.shown.length > 0)
    .filter(
      (g) =>
        !q ||
        g.title.toLowerCase().includes(q) ||
        String(g.shotNo ?? "").includes(q) ||
        ("镜头" + (g.shotNo ?? "")).includes(q),
    );
});
const visibleDetails = computed(() =>
  visible.value.reduce((n, g) => n + g.shown.length, 0),
);

// 折叠：总修改 ≤6 处默认展开，多则默认折叠；用户点过以用户为准。
// 筛选/搜索时只剩一处明细的分组直接显示，不用再点开。
const openOverride = ref<Record<string, boolean>>({});
function isOpen(g: VisibleGroup): boolean {
  if (g.shown.length <= 1) return true;
  if (g.key in openOverride.value) return openOverride.value[g.key];
  return totalDetails.value <= 6;
}
function toggleGroup(g: VisibleGroup) {
  openOverride.value = { ...openOverride.value, [g.key]: !isOpen(g) };
}
const typeTags = (g: VisibleGroup) => [
  ...new Map(g.shown.map((d) => [d.type, d])).values(),
];
</script>

<template>
  <div class="tdl">
    <h4 v-if="title">{{ title }}</h4>
    <div class="tdl-chips" role="group" aria-label="按修改类型筛选">
      <button
        class="tdl-chip all"
        :class="{ on: !activeType }"
        :aria-pressed="!activeType"
        @click="setType('')"
      >
        全部 {{ totalDetails }} 处
      </button>
      <button
        v-for="chip in chips"
        :key="chip.type + chip.text"
        class="tdl-chip"
        :class="[chip.cls, { on: activeType === chip.type }]"
        :disabled="chip.type === 'none'"
        :aria-pressed="activeType === chip.type"
        :title="chip.type === 'none' ? '' : '只看这类修改，再点取消'"
        @click="chip.type !== 'none' && toggleType(chip.type)"
      >
        {{ chip.text }}
      </button>
    </div>
    <label v-if="groups.length > 1" class="tdl-search">
      <Search :size="15" />
      <input
        v-model="query"
        type="search"
        placeholder="搜索镜头号或标题"
        aria-label="搜索差异清单镜头"
      />
      <button
        v-if="query"
        class="tdl-clear"
        aria-label="清除搜索"
        @click="query = ''"
      >
        <X :size="15" />
      </button>
    </label>
    <p v-if="!groups.length" class="tdl-muted">没有内容差异。</p>
    <p v-else-if="!visible.length" class="tdl-muted">
      没有符合筛选的修改，点「全部」或清除搜索查看。
    </p>
    <template v-for="g in visible" :key="g.key">
      <button
        v-if="g.shown.length > 1"
        class="tdl-grouphead"
        :aria-expanded="isOpen(g)"
        @click="toggleGroup(g)"
      >
        <ChevronDown v-if="isOpen(g)" :size="16" />
        <ChevronRight v-else :size="16" />
        <span class="tdl-grouptitle">
          {{ g.title }} · {{ g.shown.length }} 处修改
        </span>
        <span
          v-for="d in typeTags(g)"
          :key="d.type"
          class="tdl-tag"
          :class="d.cls"
          >{{ d.tag }}</span
        >
      </button>
      <template v-if="isOpen(g)">
        <button
          v-for="d in g.shown"
          :key="d.key"
          class="tdl-row"
          :class="{ nested: g.shown.length > 1 }"
          @click="g.shotId && emit('locate', g.shotId)"
        >
          <span class="tdl-tag" :class="d.cls">{{ d.tag }}</span>
          <span class="tdl-rowtext">
            <template v-if="g.shown.length <= 1">{{ g.title }}</template>
            <small
              :title="
                d.label + '：' + (d.left || '（空）') + ' → ' + (d.right || '（空）')
              "
            >
              {{ d.label }}：<s>{{ d.left || "（空）" }}</s> →
              {{ d.right || "（空）" }}
            </small>
          </span>
        </button>
      </template>
    </template>
    <p v-if="visible.length && (activeType || query)" class="tdl-muted">
      显示 {{ visible.length }} 个镜头 · {{ visibleDetails }} 处修改（共
      {{ groups.length }} 个镜头 · {{ totalDetails }} 处）
    </p>
  </div>
</template>

<style scoped>
.tdl { min-width: 0; max-width: 100%; font-size: 13px; color: #242423; }
.tdl h4 { margin: 0 0 8px; font-size: 13px; color: #315bdb; }
.tdl-chips { display: flex; flex-wrap: wrap; gap: 5px; margin: 0 0 8px; min-width: 0; }
.tdl-chip {
  font-size: 13px; font-weight: 600; line-height: 1.5;
  border-radius: 999px; padding: 2px 10px;
  background: #f0f1ec; color: #3d3f3c;
  border: 1px solid rgba(36, 36, 35, 0.12);
  white-space: normal; overflow-wrap: anywhere; max-width: 100%;
  cursor: pointer;
}
.tdl-chip.add { background: #e7f4ec; color: #1d7a4c; }
.tdl-chip.del { background: #fdecea; color: #b3382e; }
.tdl-chip.pic { background: #f3eafd; color: #6b3fa0; }
.tdl-chip.dur { background: #fdf3e0; color: #925715; }
.tdl-chip.move { background: #e8f0ee; color: #1d6a5c; }
.tdl-chip.on {
  background: #315bdb; border-color: #315bdb; color: #fff;
  box-shadow: inset 0 0 0 1px #fff;
}
.tdl-chip:disabled { cursor: default; opacity: 0.65; }
.tdl-search {
  display: flex; align-items: center; gap: 6px;
  border: 1px solid rgba(36, 36, 35, 0.16); border-radius: 999px;
  padding: 4px 10px; margin: 0 0 8px; background: #fff;
  min-width: 0; max-width: 100%; color: #5f625c;
}
.tdl-search input {
  flex: 1; min-width: 0; border: none; outline: none; background: transparent;
  font-size: 13px; color: #242423; padding: 2px 0;
}
.tdl-clear {
  flex: none; display: inline-flex; border: none; background: transparent;
  padding: 2px; color: #5f625c; cursor: pointer;
}
.tdl-muted { color: #5f625c; font-size: 13px; margin: 6px 0 0; overflow-wrap: anywhere; }
.tdl-grouphead {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  width: 100%; min-width: 0; max-width: 100%;
  text-align: left; border: none; background: transparent;
  padding: 7px 8px; border-radius: 8px; cursor: pointer;
  font-size: 13px; font-weight: 700; color: #242423;
  white-space: normal; overflow-wrap: anywhere;
}
.tdl-grouphead:hover { background: #edf2ff; }
.tdl-grouptitle { min-width: 0; overflow-wrap: anywhere; }
.tdl-row {
  display: flex; gap: 8px; align-items: flex-start;
  width: 100%; min-width: 0; max-width: 100%;
  text-align: left; border: none; background: transparent;
  padding: 7px 8px; border-radius: 8px; cursor: pointer;
  font-size: 13px; font-weight: 500; color: #242423;
  white-space: normal; overflow-wrap: anywhere;
}
.tdl-row.nested { padding-left: 30px; }
.tdl-row:hover { background: #edf2ff; }
.tdl-rowtext { min-width: 0; overflow-wrap: anywhere; }
.tdl-row small {
  display: block; font-size: 13px; color: #5f625c; margin-top: 2px;
  overflow-wrap: anywhere;
}
.tdl-row s { color: #5f625c; }
.tdl-tag {
  flex: none; font-size: 13px; font-weight: 700;
  border-radius: 6px; padding: 2px 7px; margin-top: 1px;
  background: #edf2ff; color: #315bdb;
}
.tdl-tag.add { background: #e7f4ec; color: #1d7a4c; }
.tdl-tag.del { background: #fdecea; color: #b3382e; }
.tdl-tag.dur { background: #fdf3e0; color: #925715; }
.tdl-tag.pic { background: #f3eafd; color: #6b3fa0; }
.tdl-tag.move { background: #e8f0ee; color: #1d6a5c; }
</style>
