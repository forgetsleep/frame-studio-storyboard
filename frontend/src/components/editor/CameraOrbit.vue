<script setup lang="ts">
import { computed, ref } from "vue";
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  RotateCcw,
} from "lucide-vue-next";
import type { Shot } from "../../service";
import { src } from "../../storage/media";
const { shot } = defineProps<{ shot: Shot }>();
const sides = [
  "正面",
  "右前方",
  "右侧",
  "右后方",
  "背面",
  "左后方",
  "左侧",
  "左前方",
];
const heights = ["低位仰拍", "仰拍", "平视", "俯拍", "鸟瞰"];
const side = computed(() =>
  Math.max(0, sides.indexOf(shot.angle?.split(" · ")[0])),
);
const level = computed(() => {
  const i = heights.indexOf(shot.angle?.split(" · ").pop() ?? "");
  return i < 0 ? 2 : i;
});
function set(i: number, j: number) {
  shot.angle =
    sides[((i % 8) + 8) % 8] + " · " + heights[Math.min(4, Math.max(0, j))];
}
function move(x: number, y: number) {
  set(side.value + x, level.value + y);
}
const svg = ref<SVGSVGElement>();
let drag:
  | { x: number; y: number; i: number; j: number; id: number }
  | undefined;
function start(e: PointerEvent) {
  if (e.button !== 0 || !svg.value) return;
  svg.value.setPointerCapture(e.pointerId);
  drag = {
    x: e.clientX,
    y: e.clientY,
    i: side.value,
    j: level.value,
    id: e.pointerId,
  };
}
function turn(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id || !svg.value) return;
  const step = svg.value.clientWidth / 7;
  set(
    drag.i + Math.round((e.clientX - drag.x) / step),
    drag.j + Math.round((drag.y - e.clientY) / step),
  );
}
const angle = computed(() => (side.value * Math.PI) / 4);
const radius = (j: number) => Math.sqrt(10000 - ((2 - j) * 42) ** 2);
const location = computed(() => {
  const r = radius(level.value),
    z = r * Math.cos(angle.value);
  const x = r * Math.sin(angle.value),
    y = (2 - level.value) * 42 + z * 0.29;
  return { x, y, z, rotation: (Math.atan2(y, x) * 180) / Math.PI };
});
const directions = [
  { name: "向左环绕", icon: ChevronLeft, x: -1, y: 0 },
  { name: "向右环绕", icon: ChevronRight, x: 1, y: 0 },
  { name: "升高机位", icon: ChevronUp, x: 0, y: 1 },
  { name: "降低机位", icon: ChevronDown, x: 0, y: -1 },
];
</script>
<template>
  <div class="orbit">
    <div class="caption">
      <strong>{{ sides[side] }} · {{ heights[level] }}</strong
      ><button title="重置机位" @click="set(0, 2)"><RotateCcw />复位</button>
    </div>
    <div
      class="sphere"
      tabindex="0"
      role="group"
      aria-label="相机位置，拖动或用方向键调整"
      @keydown.left.stop.prevent="move(-1, 0)"
      @keydown.right.stop.prevent="move(1, 0)"
      @keydown.up.stop.prevent="move(0, 1)"
      @keydown.down.stop.prevent="move(0, -1)"
    >
      <svg
        ref="svg"
        viewBox="-150 -125 300 250"
        @pointerdown="start"
        @pointermove="turn"
        @lostpointercapture="drag = undefined"
      >
        <g stroke="#ddded8" fill="none">
          <circle r="104" stroke="#c9cbc4" />
          <ellipse v-for="v in [1, 0.707, 0.02]" :rx="v * 100" ry="104" />
          <ellipse
            v-for="(_, i) in heights"
            :key="i"
            :cy="(2 - i) * 42"
            :rx="radius(i)"
            :ry="radius(i) * 0.29"
            :stroke="i === level ? '#7d837b' : '#dedfd9'"
          />
          <path
            :d="
              'M0 -104 Q ' +
              200 * Math.sin(angle) +
              ' ' +
              58 * Math.cos(angle) +
              ' 0 104'
            "
            stroke="#9da197"
          />
        </g>
        <rect x="-44" y="-25" width="88" height="50" fill="#eaeae5" />
        <image
          v-if="shot.images[shot.rev]"
          :href="src(shot.images[shot.rev])"
          x="-44"
          y="-25"
          width="88"
          height="50"
          preserveAspectRatio="xMidYMid slice"
        />
        <text v-else y="3" text-anchor="middle" font-size="10">主体</text>
        <g
          :transform="
            'translate(' +
            location.x +
            ' ' +
            location.y +
            ') rotate(' +
            location.rotation +
            ')'
          "
        >
          <path d="M-6 0 L-45 -14 L-45 14Z" fill="#ffba44" opacity=".32" />
          <g fill="#20211f" stroke="white" stroke-width=".8">
            <rect x="-5" y="-6" width="14" height="12" rx="2" />
            <path d="M-5 -3 L-11 -6 V6 L-5 3Z" />
          </g>
        </g>
      </svg>
      <button
        v-for="(d, i) in directions"
        :key="i"
        :title="d.name"
        :disabled="level + d.y < 0 || level + d.y > 4"
        @click="move(d.x, d.y)"
      >
        <component :is="d.icon" />
      </button>
    </div>
    <div class="selectors">
      <select
        aria-label="机位方向"
        :value="side"
        @change="set(Number(($event.target as HTMLSelectElement).value), level)"
      >
        <option v-for="(s, i) in sides" :value="i">{{ s }}</option>
      </select>
      <select
        aria-label="机位高度"
        :value="level"
        @change="set(side, Number(($event.target as HTMLSelectElement).value))"
      >
        <option v-for="(s, i) in heights" :value="i">{{ s }}</option>
      </select>
    </div>
    <small
      >拖动球面规划机位，原图保持不变。{{
        shot.angle && !shot.angle.includes(" · ") && shot.angle !== "平视"
          ? "原角度为" + shot.angle + "，调整后替换。"
          : ""
      }}</small
    >
  </div>
</template>
<style scoped>
.orbit {
  display: grid;
  gap: 9px;
  min-width: 0;
}
.caption,
.selectors {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.selectors select {
  flex: 1;
  min-width: 0;
  background: #f6f6f3;
  border-radius: 7px;
  padding: 7px;
}
.sphere {
  background: #fafaf7;
  border: 1px solid #e2e2dc;
  border-radius: 12px;
  position: relative;
  display: grid;
  place-items: center;
}
.sphere > svg {
  width: 100%;
  height: auto;
  max-height: 35dvh;
  min-height: 180px;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.sphere > svg:active {
  cursor: grabbing;
}
.sphere button {
  position: absolute;
  background: white;
  border: 1px solid #e8e8e4;
  border-radius: 8px;
  padding: 6px;
}
.sphere button:hover {
  background: #fff0cf;
}
.sphere button:nth-of-type(1) {
  left: 6px;
}
.sphere button:nth-of-type(2) {
  right: 6px;
}
.sphere button:nth-of-type(3) {
  top: 4px;
}
.sphere button:nth-of-type(4) {
  bottom: 4px;
}
.orbit small {
  color: #686a64;
  font-size: 12px;
}
</style>
