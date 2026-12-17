<script setup lang="ts">
import { computed, ref } from "vue";
import { Clock3, X, Play } from "lucide-vue-next";
import { type Doc, stamp } from "../../service";
import { distribute, readingTime, caption } from "../../composables/timing";
const props = defineProps<{ doc: Doc; total: number }>();
const emit = defineEmits<{ pause: []; apply: [seconds: number[]] }>();
const dialog = ref<HTMLDialogElement>();
const target = ref(0);
const even = ref(false);
const audio = computed(
  () => props.doc.tracks?.filter((t) => !t.mute && t.end > t.trim) ?? [],
);
const end = (t: Doc["tracks"][number]) =>
  Math.round((t.start + t.end - t.trim) * 100) / 100;
const weights = computed(() => props.doc.shots.map(readingTime));
const recommended = computed(() =>
  Math.ceil(weights.value.reduce((n, t) => n + t, 0)),
);
const plan = computed(() =>
  distribute(
    even.value ? weights.value.map(() => 1) : weights.value,
    target.value,
  ),
);
function show() {
  emit("pause");
  target.value = Math.round(props.total * 100) / 100;
  even.value = false;
  dialog.value?.showModal();
}
function apply() {
  if (!plan.value.length) return;
  dialog.value?.close();
  emit("apply", plan.value);
}
</script>
<template>
  <button class="pace" @click="show"><Clock3 />自动配时</button>
  <dialog ref="dialog" aria-label="自动配时">
    <form @submit.prevent="apply">
      <header>
        <strong>自动配时</strong
        ><button type="button" title="关闭配时" @click="dialog?.close()">
          <X />
        </button>
      </header>
      <p>选择成片长度，先看每镜分到多少秒。应用后可以撤销。</p>
      <label
        >成片时长（秒）<input
          type="number"
          required
          min="0.1"
          step=".01"
          v-model.number="target"
      /></label>
      <div class="choices">
        <button type="button" @click="target = recommended">
          按朗读估算 · {{ recommended }} 秒
        </button>
        <button
          type="button"
          v-for="t in audio"
          :key="t.id"
          @click="target = end(t)"
        >
          对齐{{ t.kind }} · {{ t.name }} · {{ stamp(end(t)) }}
        </button>
      </div>
      <div class="modes">
        <button type="button" :aria-pressed="!even" @click="even = false">
          旁白长的多留时间</button
        ><button type="button" :aria-pressed="even" @click="even = true">
          平均分配
        </button>
      </div>
      <div v-if="plan.length" class="list">
        <div v-for="(s, i) in doc.shots" :key="s.id">
          <small>{{ i + 1 }}</small
          ><span>{{ caption(s) || s.title || "无旁白" }}</span
          ><b>{{ plan[i] }} 秒</b>
        </div>
      </div>
      <p v-else role="alert">请调整总时长，每镜需在 0.1 到 3600 秒之间。</p>
      <p v-if="audio.length">按音轨结束时间对齐总长，台词切点仍需试听微调。</p>
      <footer>
        <button class="black" :disabled="!plan.length">
          <Play />应用并从头播放
        </button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
.pace {
  background: #ffdfa0;
  color: #392805;
  font-weight: 600;
  padding: 6px 10px;
}
dialog {
  width: min(460px, 94vw);
  max-height: 90dvh;
  border: 0;
  border-radius: 16px;
  padding: 20px;
  color: #20211f;
}
dialog::backdrop {
  background: #14161366;
}
header,
label,
footer,
.modes,
.choices,
.list div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
strong {
  font-size: 19px;
}
p,
small {
  font-size: 13px;
  color: #646660;
  line-height: 1.6;
}
label input[type="number"] {
  width: 100px;
}
.choices {
  flex-wrap: wrap;
  justify-content: flex-start;
  margin: 10px 0 18px;
}
.choices button {
  font-size: 12px;
  background: #f5f5f2;
  overflow-wrap: anywhere;
  white-space: normal;
  max-width: 100%;
}
.modes {
  background: #f2f2ef;
  padding: 4px;
  border-radius: 10px;
}
.modes button {
  flex: 1;
  font-size: 13px;
  white-space: normal;
}
.modes button[aria-pressed="true"] {
  background: white;
  box-shadow: 0 1px 4px #0002;
  color: #191917;
}
.list {
  max-height: 30dvh;
  overflow: auto;
  margin: 12px 0;
}
.list div {
  padding: 10px 2px;
  border-bottom: 1px solid #eee;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.list span {
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
footer {
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
