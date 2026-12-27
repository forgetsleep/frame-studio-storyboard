<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
const props = defineProps<{
  image: string | undefined;
  initial: number[];
  allowOutline?: boolean;
  outline?: number[];
  title: string;
}>();
const emit = defineEmits<{ apply: [area: number[], outline: number[]]; close: [] }>();
const dialog = ref<HTMLDialogElement>();
const area = ref([...props.initial]);
const points = ref([...(props.outline || [])]);
const free = ref(points.value.length>0);
function reset(mode:boolean){
  free.value=mode;
  points.value=[];
  area.value=[0,0,0,0];
}
const ready = ref(false);
const valid = computed(
  () =>
    ready.value && (!free.value || points.value.length>=6) &&
    area.value[0] + area.value[2] <= 98 &&
    area.value[1] + area.value[3] <= 98,
);
let origin: number[] | undefined;
function point(e: PointerEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map(
    (x) => Math.max(0, Math.min(100, Math.round(x * 1000) / 10)),
  );
}
function begin(e: PointerEvent) {
  if (!ready.value || !e.isPrimary || e.button !== 0) return;
  origin = point(e);
  if(free.value) points.value=[...origin];
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function update(e: PointerEvent) {
  if (!origin || !e.isPrimary) return;
  const [x, y] = point(e),
    [a, b] = origin;
  if(free.value){
    const path=points.value;
    if(path.length>=4096 || Math.hypot(x-path[path.length-2], y-path[path.length-1])<0.5) return;
    path.push(x,y);
    const xs=path.filter((_,i)=>i%2===0), ys=path.filter((_,i)=>i%2===1);
    area.value=[Math.min(...xs),Math.min(...ys),100-Math.max(...xs),100-Math.max(...ys)];
    return;
  }
  area.value = [
    Math.min(x, a),
    Math.min(y, b),
    100 - Math.max(x, a),
    100 - Math.max(y, b),
  ].map((n) => +n.toFixed(1));
}
onMounted(() => dialog.value?.showModal());
</script>
<template>
  <Teleport to="body"
    ><dialog
      ref="dialog"
      class="areaDialog"
      @cancel.prevent="emit('close')"
      @keydown.stop
    >
      <header>
        <strong>{{ title }}</strong
        ><button @click="reset(free)">重置</button>
      </header>
      <p v-if="allowOutline" class="modes">
        <button :aria-pressed="!free" @click="reset(false)">矩形</button>
        <button :aria-pressed="free" @click="reset(true)">自由圈选</button>
        {{free ? '沿轮廓拖动，松开自动闭合' : '拖动框选要修改的范围'}}
      </p>
      <p v-else>在图片上拖出矩形，可重新框选。</p>
      <div
        class="box"
        @pointerdown.prevent="begin"
        @pointermove="update"
        @lostpointercapture="origin = undefined"
      >
        <img
          :src="image"
          draggable="false"
          alt="框选原图"
          @load="ready = true"
        />
        <svg v-if="free" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon :points="points.join(' ')" fill="#547cff55" stroke="white" stroke-width="2" vector-effect="non-scaling-stroke"/>
        </svg>
        <div v-else
          class="selection"
          :style="{
            inset:
              area[1] + '% ' + area[2] + '% ' + area[3] + '% ' + area[0] + '%',
          }"
        ></div>
      </div>
      <footer>
        <button @click="emit('close')">取消</button
        ><button class="black" :disabled="!valid" @click="emit('apply', area, points)">
          应用选区
        </button>
      </footer>
    </dialog></Teleport
  >
</template>
<style scoped>
.areaDialog {
  padding: 18px;
  border: 0;
  border-radius: 16px;
  max-width: 92vw;
  background: white;
  color: #202122;
}
.areaDialog::backdrop {
  background: #15182285;
}
header,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
footer {
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}
p {
  font-size: 13px;
  color: #65676c;
  margin: 6px 0 12px;
}
.box {
  position: relative;
  overflow: hidden;
  touch-action: none;
  cursor: crosshair;
  user-select: none;
  width: fit-content;
}
.modes{display:flex;gap:8px;align-items:center}
.modes button{border-radius:8px;padding:6px 12px}
.modes button[aria-pressed=true]{background:#253048;color:white}
.box svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.box img {
  display: block;
  width: auto;
  height: auto;
  max-width: min(78vw, 890px);
  max-height: 58vh;
  pointer-events: none;
}
.selection {
  position: absolute;
  pointer-events: none;
  border: 2px solid white;
  box-shadow: 0 0 0 2000px #1119;
  background:
    linear-gradient(
      90deg,
      transparent 33%,
      #fff8 33%,
      transparent 33.3%,
      transparent 66%,
      #fff8 66%,
      transparent 66.3%
    ),
    linear-gradient(
      transparent 33%,
      #fff8 33%,
      transparent 33.3%,
      transparent 66%,
      #fff8 66%,
      transparent 66.3%
    );
}
</style>
