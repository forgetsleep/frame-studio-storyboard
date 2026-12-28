<script setup lang="ts">
import { computed, ref, onUnmounted, nextTick } from "vue";
import { BookOpen, Play, Pause, RotateCcw, X } from "lucide-vue-next";
import type { Doc, Shot } from "../service";
import { useStudio } from "../store";
import { sourceScript } from "../services/directions";
import {
  binding,
  categories,
  inGroup,
  lessons,
  labelOf,
  type Lesson,
} from "../services/cinema";
import { draw, position } from "../services/cinemaDemo";
const { doc, shot, readonly, previewOnly } = defineProps<{
  previewOnly?: boolean;
  doc: Doc;
  shot?: Shot;
  readonly: boolean;
}>();
const emit = defineEmits<{ save: [] }>();
const store = useStudio(),
  modal = ref<HTMLDialogElement>(),
  canvas = ref<HTMLCanvasElement>();
const lesson = ref(lessons[0]),
  query = ref(""),
  time = ref(0),
  playing = ref(false);
const script = computed(() => (shot ? sourceScript(doc, store.d.docs) : doc));
const target = computed(() => binding(doc, script.value, shot, lesson.value));
const group = computed(() => lesson.value.group);
const current = computed(() =>
  shot ? "第 " + (doc.shots.indexOf(shot) + 1) + " 镜" : "脚本全局",
);
const advice = computed(
  () =>
    script.value?.directions?.find((f) => f.name === labelOf(group.value))
      ?.value,
);
const items = computed(() =>
  query.value.trim()
    ? lessons.filter((l) =>
        [
          l.name,
          l.group,
          l.effect,
          ...l.steps,
          l.name === "希区柯克变焦" ? "dolly zoom 滑动变焦" : "",
          l.tip,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.value.toLowerCase().trim()),
      )
    : inGroup(group.value),
);
const pose = computed(() => position(lesson.value, time.value));
const camera = computed(() => {
  const { x, d, yaw, f } = pose.value;
  const scale = group.value === "景别" ? 8.7 : 18;
  const a = 110 + x * scale,
    b = 58 + d * scale,
    k = Math.atan(360 / f);
  const point = (v: number) =>
    [a + 104 * Math.sin(yaw + v), b - 104 * Math.cos(yaw + v)].join(",");
  return {
    a,
    b,
    angle: (yaw * 180) / Math.PI,
    cone: [a + "," + b, point(-k), point(k)].join(" "),
  };
});
const lamps = computed(() =>
  pose.value.lamps.map(({ angle, level }) => ({
    x: 110 + 72 * Math.sin((angle * Math.PI) / 180),
    y: 86 + 65 * Math.cos((angle * Math.PI) / 180),
    level,
  })),
);
let raf = 0,
  last = 0,
  layer: CanvasRenderingContext2D | null = null;
function paint() {
  const c = canvas.value?.getContext("2d");
  if (!c) return;
  if (!layer) {
    const buffer = document.createElement("canvas");
    buffer.width = c.canvas.width;
    buffer.height = c.canvas.height;
    layer = buffer.getContext("2d");
  }
  if (layer) draw(c, layer, lesson.value, time.value);
}
function stop() {
  playing.value = false;
  cancelAnimationFrame(raf);
}
function frame(now: number) {
  if (!playing.value) return;
  if (now - last >= 32) {
    time.value = Math.min(1, time.value + (now - last) / 4500);
    last = now;
    paint();
  }
  if (time.value >= 1) stop();
  else raf = requestAnimationFrame(frame);
}
function play() {
  if (playing.value) return stop();
  if (time.value >= 1) time.value = 0;
  playing.value = true;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}
function seek(v: number) {
  stop();
  time.value = v;
  paint();
}
function choose(l: Lesson) {
  lesson.value = l;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  seek(reduced ? 1 : 0);
  if (!reduced) play();
}
function selectGroup(g: Lesson["group"]) {
  query.value = "";
  const list = inGroup(g);
  const value = binding(doc, script.value, shot, list[0]).old;
  const recommendation = script.value?.directions?.find(
    (f) => f.name === labelOf(g),
  )?.value;
  const fromScript = list.find((l) => l.name === recommendation);
  const actual = list.find((l) => l.name === value);
  choose((value === "固定" && fromScript) || actual || fromScript || list[0]);
}
async function open() {
  query.value = "";
  modal.value?.showModal();
  await nextTick();
  selectGroup(group.value);
}
function apply() {
  if (previewOnly || readonly || shot?.locked || !modal.value?.open) return;
  const { key, old, save } = target.value;
  if (
    old &&
    old !== lesson.value.name &&
    !confirm(
      "将" +
        current.value +
        "的「" +
        key +
        "」从“" +
        old +
        "”改为“" +
        lesson.value.name +
        "”？",
    )
  )
    return;
  emit("save");
  save();
  store.touch(doc, "应用拍摄技巧 · " + lesson.value.name);
  modal.value.close();
}
function close() {
  stop();
  layer = null;
}
onUnmounted(close);
defineExpose({
  async preview(l: Lesson) {
    query.value = "";
    modal.value?.showModal();
    await nextTick();
    choose(l);
  },
});
</script>
<template>
  <button v-if="!previewOnly" @click="open"><BookOpen :size="16" />拍摄知识库</button>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="cinema"
      aria-label="影视创作知识库"
      @close="close"
      @keydown.stop
    >
      <header>
        <strong>拍摄知识库</strong><span>{{ previewOnly ? '导演方案预览' : current }} · {{ doc.name }}</span
        ><button aria-label="关闭知识库" @click="modal?.close()">
          <X :size="18" />
        </button>
      </header>
      <div class="categories">
        <button
          v-for="g in categories"
          :key="g"
          :aria-pressed="group === g && !query"
          @click="selectGroup(g)"
        >
          {{ g }}
        </button>
        <input
          type="search"
          v-model="query"
          placeholder="搜索效果，如震惊"
          aria-label="搜索技巧"
        />
      </div>
      <div class="layout">
        <nav aria-label="拍摄技巧">
          <button
            v-for="l in items"
            :key="l.name"
            :aria-pressed="l.name === lesson.name"
            @click="choose(l)"
          >
            {{ l.name }}
          </button>
          <p v-if="!items.length">未找到，试试“背景”或“人物”。</p>
        </nav>
        <div class="lesson">
          <h2>
            {{ lesson.name }} <small>{{ group }}</small>
          </h2>
          <p>{{ lesson.effect }}</p>
          <div class="visual">
            <canvas
              width="1008"
              height="567"
              ref="canvas"
              :aria-label="lesson.name + '效果演示'"
            />
            <div class="map">
              <template v-if="group !== '转场'">
                <svg viewBox="0 0 220 182" role="img" aria-label="俯视机位图">
                  <g stroke="#324440" stroke-width=".7">
                    <path v-for="i in 10" :d="'M' + i * 22 + ' 0v182'" />
                    <path v-for="i in 8" :d="'M0 ' + i * 22 + 'h220'" />
                  </g>
                  <template v-if="group === '灯光'">
                    <g v-for="(lamp, i) in lamps">
                      <path
                        :d="'M' + lamp.x + ' ' + lamp.y + ' L91 86 L129 86 Z'"
                        fill="#ffdc86"
                        :opacity="0.12 + lamp.level * 0.48"
                      />
                      <circle
                        :cx="lamp.x"
                        :cy="lamp.y"
                        r="10"
                        fill="#ffdb8c"
                        :opacity="0.35 + lamp.level * 0.65"
                      />
                      <text
                        :x="lamp.x"
                        :y="lamp.y + 4"
                        text-anchor="middle"
                        fill="#333"
                      >
                        {{ i + 1 }}
                      </text>
                    </g>
                    <path
                      d="M139 164L102 91H117Z"
                      fill="#92e2c3"
                      opacity=".25"
                    />
                    <rect
                      x="130"
                      y="158"
                      width="21"
                      height="12"
                      rx="3"
                      fill="#a4edcf"
                    />
                  </template>
                  <template v-else>
                    <polygon
                      :points="camera.cone"
                      fill="#92e2c3"
                      opacity=".24"
                    />
                    <polyline
                      v-if="group === '运镜'"
                      :points="
                        Array.from({ length: 25 }, (_, i) =>
                          position(lesson, i / 24),
                        )
                          .map((v) => [110 + 18 * v.x, 58 + 18 * v.d].join(','))
                          .join(' ')
                      "
                      fill="none"
                      stroke="#a4edcf"
                      stroke-dasharray="3 3"
                      stroke-width="2"
                    />
                    <g
                      :transform="
                        'translate(' +
                        camera.a +
                        ' ' +
                        camera.b +
                        ') rotate(' +
                        camera.angle +
                        ')'
                      "
                      fill="#a4edcf"
                    >
                      <rect x="-11" y="-4" width="22" height="12" rx="3" />
                      <rect x="-6" y="-9" width="12" height="7" rx="1" />
                    </g>
                  </template>
                  <g
                    :transform="
                      'translate(' +
                      (110 + 18 * pose.person) +
                      ' ' +
                      (group === '灯光' ? 86 : 58) +
                      ')'
                    "
                  >
                    <ellipse rx="13" ry="6" fill="#e88051" />
                    <circle r="7" fill="#ffd0a3" />
                    <circle cy="6" r="2" fill="#f5af79" />
                  </g>
                </svg>
                <small>{{
                  group === "灯光"
                    ? lesson.name === "三点布光"
                      ? "① 主光　② 补光　③ 轮廓光"
                      : "黄色为光源 · 绿色为相机"
                    : "俯视 · 机距 " +
                      pose.d.toFixed(1) +
                      " m / " +
                      (pose.f / 820).toFixed(1) +
                      "×"
                }}</small>
              </template>
              <template v-else>
                <svg viewBox="0 0 220 160" aria-label="转场时间线">
                  <text x="15" y="30" fill="white">A · 日景</text>
                  <rect
                    x="15"
                    y="42"
                    :width="lesson.name === '叠化' ? 137 : 95"
                    height="22"
                    rx="4"
                    fill="#f1a670"
                  />
                  <rect
                    :x="lesson.name === '叠化' ? 68 : 110"
                    y="72"
                    :width="lesson.name === '叠化' ? 137 : 95"
                    height="22"
                    rx="4"
                    fill="#8cb1df"
                  />
                  <text x="147" y="119" fill="white">B · 夜景</text>
                  <path
                    :d="'M' + (15 + time * 190) + ' 34v69'"
                    stroke="white"
                    stroke-width="2"
                  />
                </svg>
                <small
                  >{{
                    time < 0.5 ? "前镜 · 日景" : "后镜 · 夜景"
                  }}　中点切换</small
                >
              </template>
            </div>
          </div>
          <div class="controls">
            <button aria-label="回到开头" @click="seek(0)">
              <RotateCcw :size="16" />
            </button>
            <button
              :aria-label="playing ? '暂停演示' : '播放演示'"
              @click="play"
            >
              <Pause v-if="playing" :size="16" /><Play v-else :size="16" />
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step=".001"
              aria-label="演示进度"
              :value="time"
              @input="seek(+($event.target as HTMLInputElement).value)"
            />
            <button @click="seek(1)">看结果</button>
          </div>
          <ol>
            <li v-for="s in lesson.steps">{{ s }}</li>
          </ol>
          <p class="tip">{{ lesson.tip }}</p>
        </div>
      </div>
      <footer v-if="!previewOnly">
        <div>
          <b>{{ current }} · {{ target.key }}</b>
          <span>{{ target.old || "未设置" }} → {{ lesson.name }}</span>
          <small v-if="shot && advice">脚本建议 · {{ advice }}</small>
          <small v-if="!shot && (group === '运镜' || group === '景别')"
            >作为拆镜建议，不覆盖已有镜头。</small
          >
          <small v-if="group === '转场'">记录衔接方案，不改变导出视频。</small>
        </div>
        <button class="use" :disabled="readonly || shot?.locked" @click="apply">
          {{
            readonly || shot?.locked
              ? "当前只读"
              : shot
                ? "应用到当前镜头"
                : "写入脚本设定"
          }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>
<style scoped>
.cinema {
  width: min(1020px, 96vw);
  max-height: 92dvh;
  background: #fffefa;
  color: #202b27;
  overflow: auto;
  padding: 0;
  border: none;
  border-radius: 18px;
  margin: auto;
  box-shadow: 0 18px 70px #12231b33;
  font-size: 14px;
}
.cinema::backdrop {
  background: #0e1819a6;
}
header,
.categories,
footer,
.controls {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 22px;
}
header {
  border-bottom: 1px solid #e8e7df;
}
header strong {
  font-size: 17px;
  white-space: nowrap;
}
header span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #717a74;
}
button {
  padding: 8px 13px;
  border-radius: 9px;
  white-space: nowrap;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
button:hover {
  background: #eef2eb;
}
button[aria-pressed="true"] {
  background: #deeee6;
  color: #16553f;
  font-weight: 600;
}
.categories input {
  margin-left: auto;
  border: 1px solid #dce3dc;
  padding: 8px;
  border-radius: 9px;
  min-width: 0;
}
.layout {
  display: grid;
  grid-template-columns: 162px minmax(0, 1fr);
  gap: 20px;
  padding: 3px 22px 16px;
}
nav {
  display: flex;
  flex-direction: column;
  gap: 3px;
  border-right: 1px solid #e3e6de;
  padding-right: 12px;
  max-height: 60vh;
  overflow: auto;
}
nav button {
  text-align: left;
  justify-content: flex-start;
}
h2 {
  margin: 0;
  font-size: 21px;
}
small {
  font-size: 12px;
  font-weight: 400;
  color: #65736a;
}
p,
li {
  line-height: 1.6;
  margin: 5px 0 10px;
}
.visual {
  display: grid;
  grid-template-columns: 2.5fr 1fr;
  gap: 4px;
  border-radius: 13px;
  overflow: hidden;
  background: #1b2f2a;
  align-items: center;
}
canvas,
svg {
  display: block;
  width: 100%;
  height: auto;
}
.map {
  text-align: center;
  color: white;
  padding: 4px;
  font-size: 12px;
}
.map small {
  color: #c7d9d2;
}
.controls {
  padding: 6px 0;
}
.controls input {
  flex: 1;
  min-width: 30px;
  accent-color: #27664e;
}
.controls svg,
header svg {
  width: 16px;
}
ol {
  padding-left: 20px;
  margin: 0;
}
li::marker {
  color: #38765b;
  font-weight: bold;
}
.tip {
  padding: 9px 14px;
  background: #f7f0e2;
  border-radius: 8px;
  margin: 0;
  color: #755429;
}
footer {
  position: sticky;
  bottom: 0;
  background: #fffefa;
  border-top: 1px solid #e3e6de;
  justify-content: space-between;
}
footer div {
  display: grid;
  gap: 3px;
  overflow-wrap: anywhere;
  max-height: 100px;
  overflow: auto;
}
.use {
  background: #19593f;
  color: white;
}
.use:hover {
  background: #154634;
}
@media (max-width: 740px) {
  .layout {
    display: block;
    padding: 0 12px 12px;
  }
  nav {
    flex-direction: row;
    overflow: auto;
    border: 0;
    margin-bottom: 8px;
  }
  .categories {
    flex-wrap: wrap;
    gap: 2px;
    padding: 8px;
  }
  .categories input {
    flex: 1;
    min-width: 155px;
  }
  header,
  footer {
    padding: 10px;
  }
  .visual {
    grid-template-columns: 1fr;
  }
  .map {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .map svg {
    width: 120px;
  }
}
</style>
