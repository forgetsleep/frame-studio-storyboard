<script setup lang="ts">
import { demo } from "../../api/client";
import { flush } from "../../api/workspace";
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from "vue";
import {
  MousePointer2,
  Hand,
  Type,
  Brush,
  MoveUpRight,
  Square,
  Circle,
  FlipHorizontal,
  FlipVertical,
  Maximize,
  Undo2,
  Redo2,
  Trash2,
  ZoomIn,
  ZoomOut,
  ArrowUp,
  ArrowDown,
  Upload,
  Crop,
} from "lucide-vue-next";
import { onBeforeRouteUpdate } from "vue-router";
import { type Shot } from "../../service";
import { useStudio } from "../../store";
import { notify, put, read } from "../../storage/media";
import { layer, type Scene, loadImage, fit, render, encode } from "./drawing";
const { shot } = defineProps<{ shot: Shot }>();
const emit = defineEmits<{ save: [key: string] }>();
const store = useStudio(),
  canvas = ref<HTMLCanvasElement>(),
  area = ref<HTMLElement>();
const scene = ref<Scene>({ width: 1280, height: 720, layers: [] });
const selected = ref(-1),
  object = computed(() => scene.value.layers[selected.value]);
const images = new Map<string, HTMLImageElement>();
const tool = ref("选择"),
  color = ref("#ef623e"),
  line = ref(6),
  zoom = ref(1),
  pan = ref([0, 0]),
  crop = ref(false),
  busy = ref(true),
  failed = ref(false);
const tools = ["选择", "手型", "文字", "画笔", "箭头", "矩形", "圆形"];
const past = ref<string[]>([]),
  future = ref<string[]>([]),
  saved = ref(""),
  size = ref([0, 0]);
const json = () => JSON.stringify({ ...scene.value, schemaVersion: 1 });
const dirty = computed(() => !!saved.value && saved.value !== json());
const scale = computed(
  () =>
    Math.min(
      size.value[0] / scene.value.width,
      size.value[1] / scene.value.height,
    ) * zoom.value,
);
const ratio = computed(() => scene.value.width + ":" + scene.value.height);
function check() {
  return !busy.value && (!dirty.value || confirm("画布尚未保存，放弃修改？"));
}
onBeforeRouteUpdate(check);
function warn(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault();
}
const observer = new ResizeObserver(
  ([r]) => (size.value = [r.contentRect.width, r.contentRect.height]),
);
onMounted(async () => {
  observer.observe(area.value!);
  window.addEventListener("beforeunload", warn);
  const key = shot.images[shot.rev];
  try {
    const data = store.d.scenes[key];
    if (data) {
      scene.value = JSON.parse(await (await read(data)).text());
      for (const l of scene.value.layers)
        if (l.key) images.set(l.key, await loadImage(l.key));
    } else if (key) await insert(key, true);
    saved.value = json();
    draw();
  } catch {
    failed.value = true;
    notify("原图无法读取，请检查素材或恢复备份");
  } finally {
    busy.value = false;
  }
});
onUnmounted(() => {
  observer.disconnect();
  window.removeEventListener("beforeunload", warn);
});
function draw() {
  if (canvas.value) render(canvas.value, scene.value, images, object.value);
}
watch([scene, selected], draw, { deep: true });
function mark() {
  if (past.value.at(-1) !== json()) past.value.push(json());
  if (past.value.length > 50) past.value.shift();
  future.value = [];
}
function undo(redo = false) {
  const a = redo ? future : past,
    b = redo ? past : future;
  if (!a.value.length) return;
  b.value.push(json());
  scene.value = JSON.parse(a.value.pop()!);
  selected.value = -1;
}
async function insert(key: string, initial = false) {
  if (!key) return;
  const img = await loadImage(key);
  images.set(key, img);
  const l = layer("图片", 0, 0);
  l.key = key;
  fit(l, img, scene.value);
  if (!initial) mark();
  selected.value = scene.value.layers.push(l) - 1;
  if (initial) selected.value = -1;
  tool.value = "选择";
}
async function add(key: string) {
  if (busy.value) return;
  busy.value = true;
  try {
    await insert(key);
  } catch {
    notify("图片无法解码");
  } finally {
    busy.value = false;
  }
}
async function upload(e: Event) {
  const input = e.target as HTMLInputElement;
  if (input.files?.length) await add(await store.upload(input.files[0]));
  input.value = "";
}
function resize(w: number, h: number) {
  if (![w, h].every((n) => Number.isInteger(n) && n >= 64 && n <= 4096))
    return notify("宽高需为 64 至 4096 之间的整数");
  mark();
  const s = scene.value;
  for (const l of s.layers) {
    l.x *= w / s.width;
    l.y *= h / s.height;
    l.scale *= Math.min(w / s.width, h / s.height);
  }
  s.width = w;
  s.height = h;
  pan.value = [0, 0];
  zoom.value = 1;
}
function dimensions(e: Event) {
  const input = e.target as HTMLSelectElement;
  const [w, h] = (
    input.value === "自定义"
      ? prompt("宽:高（像素）", ratio.value) || ratio.value
      : input.value
  )
    .split(":")
    .map(Number);
  resize(w, h);
  input.value = "";
}
function remove() {
  if (object.value) {
    mark();
    scene.value.layers.splice(selected.value, 1);
    selected.value = -1;
  }
}
function move(delta: number) {
  const a = scene.value.layers,
    i = selected.value;
  if (a[i + delta]) {
    mark();
    a.splice(i + delta, 0, ...a.splice(i, 1));
    selected.value += delta;
  }
}
let start: number[] | undefined,
  base: number[] = [];
function point(e: PointerEvent) {
  const r = canvas.value!.getBoundingClientRect();
  return [(e.clientX - r.x) / scale.value, (e.clientY - r.y) / scale.value];
}
function down(e: PointerEvent) {
  if (busy.value) return;
  area.value!.setPointerCapture(e.pointerId);
  if (tool.value === "手型") {
    start = [e.clientX, e.clientY];
    base = [...pan.value];
    return;
  }
  const [x, y] = point(e);
  if (tool.value === "选择") {
    const i = scene.value.layers.map((l) => hitTest(l, x, y)).lastIndexOf(true);
    selected.value = i;
    if (i < 0) return;
    const o = object.value;
    base = [o.x, o.y];
    color.value = o.color;
    line.value = o.line;
  } else {
    const l = layer(tool.value, x, y);
    l.line = line.value;
    l.color = color.value;
    if (l.kind === "文字") {
      l.text = prompt("文字内容") || "";
      if (!l.text) return;
      l.h = 54;
      l.w = l.h * l.text.length;
    }
    if (l.kind === "画笔") l.points = [[0, 0]];
    mark();
    selected.value = scene.value.layers.push(l) - 1;
    if (l.kind === "文字") {
      tool.value = "选择";
      return;
    }
  }
  start = [x, y];
}
import { hit as hitTest } from "./drawing";
let moved = false;
function drag(e: PointerEvent) {
  if (!start) return;
  if (tool.value === "手型") {
    pan.value = [
      base[0] + e.clientX - start[0],
      base[1] + e.clientY - start[1],
    ];
    return;
  }
  const [x, y] = point(e),
    dx = x - start[0],
    dy = y - start[1],
    o = object.value;
  if (tool.value === "选择") {
    if (!moved) mark();
    moved = true;
    o.x = base[0] + dx;
    o.y = base[1] + dy;
  } else if (tool.value === "画笔") o.points.push([dx, dy]);
  else {
    o.w = dx;
    o.h = dy;
    o.x = start[0] + dx / 2;
    o.y = start[1] + dy / 2;
  }
}
function up() {
  if (!start) return;
  if (tool.value === "画笔") {
    const o = object.value;
    for (const axis of [0, 1]) {
      const values = o.points.map((p) => p[axis]),
        low = Math.min(...values),
        high = Math.max(...values),
        mid = (low + high) / 2;
      o[axis ? "y" : "x"] += mid;
      o[axis ? "h" : "w"] = high - low;
      o.points.forEach((p) => (p[axis] -= mid));
    }
  }
  start = undefined;
  moved = false;
  if (tool.value !== "手型") tool.value = "选择";
}
async function save() {
  if (shot.locked || busy.value || failed.value) return;
  busy.value = true;
  try {
    const data = json(),
      out = document.createElement("canvas");
    render(out, scene.value, images);
    const preview = await encode(out);
    const key = await put(preview);
    const sceneKey = await put(new Blob([data], { type: "application/json" }));
    if (shot.locked) throw Error("画面已锁定");
    store.register(key, "画布 " + new Date().toLocaleString(), preview);
    store.d.scenes[key] = sceneKey;
    store.d.sources[key] = scene.value.layers.map((l) => l.key).filter(Boolean);
    emit("save", key);
    await nextTick();
    if (!demo) await flush(store.d);
    if (!store.error) {
      saved.value = data;
      notify("已保存新图片修订");
    }
  } catch (e) {
    notify("画布未保存 · " + (e as Error).message);
  } finally {
    busy.value = false;
  }
}
const layers = computed(() =>
  scene.value.layers
    .map((l, i) => ({
      label: l.text || store.d.catalog[l.key]?.name || l.kind,
      index: i,
    }))
    .reverse(),
);
function selectLayer(i: number) {
  selected.value = i;
  tool.value = "选择";
  color.value = object.value.color;
  line.value = object.value.line;
}
defineExpose({
  busy,
  add,
  check,
  save,
  undo,
  remove,
  ratio,
  layers,
  selected,
  selectLayer,
  dirty,
});
</script>
<template>
  <div
    ref="area"
    class="stage workspace"
    @pointerdown="down"
    @pointermove="drag"
    @pointerup="up"
    @pointercancel="up"
    :style="{
      cursor:
        tool === '手型' ? 'grab' : tool === '选择' ? 'default' : 'crosshair',
    }"
  >
    <canvas
      ref="canvas"
      :style="{
        width: scale * scene.width + 'px',
        height: scale * scene.height + 'px',
        transform: 'translate(' + pan[0] + 'px,' + pan[1] + 'px)',
      }"
    />
    <div @pointerdown.stop @pointerup.stop><slot /></div>
    <span v-if="busy || failed">{{ failed ? "读取失败" : "处理中…" }}</span>
  </div>
  <div class="drawcontrols">
    <div class="row" v-if="object">
      <input
        v-if="object.kind === '文字'"
        aria-label="文字内容"
        v-model="object.text"
        @focus="mark"
        @input="object.w = object.h * object.text.length"
      />
      缩放<input
        type="range"
        min=".05"
        max="5"
        step=".01"
        v-model.number="object.scale"
        @pointerdown="mark"
      />
      旋转<input
        type="range"
        min="-180"
        max="180"
        v-model.number="object.angle"
        @pointerdown="mark"
      />{{ object.angle }}°
      <button
        title="水平翻转"
        @click="
          mark();
          object.flipX *= -1;
        "
      >
        <FlipHorizontal />
      </button>
      <button
        title="垂直翻转"
        @click="
          mark();
          object.flipY *= -1;
        "
      >
        <FlipVertical />
      </button>
      <button
        v-if="object.key"
        title="适应画布"
        @click="
          mark();
          fit(object, images.get(object.key)!, scene);
        "
      >
        <Maximize />
      </button>
      <button v-if="object.key" title="裁剪" @click="crop = !crop">
        <Crop />
      </button>
      <button title="上移图层" @click="move(1)"><ArrowUp /></button
      ><button title="下移图层" @click="move(-1)"><ArrowDown /></button>
      <button title="删除元素" @click="remove"><Trash2 /></button>
    </div>
    <div class="row" v-if="crop && object?.key">
      <label v-for="(t, i) in ['左', '上', '右', '下']"
        >{{ t
        }}<input
          type="range"
          min="0"
          max="49"
          v-model.number="object.crop[i]"
          @pointerdown="mark"
      /></label>
    </div>
    <div class="row">
      <button
        v-for="(t, i) in tools"
        :title="t"
        :class="{ active: tool === t }"
        @click="tool = t"
      >
        <component
          :is="
            [MousePointer2, Hand, Type, Brush, MoveUpRight, Square, Circle][i]
          "
        />
      </button>
      <input
        type="color"
        title="颜色"
        v-model="color"
        @pointerdown="mark"
        @input="
          if (object) object.color = ($event.target as HTMLInputElement).value;
        "
      />
      <input
        type="range"
        title="线宽"
        min="1"
        max="32"
        v-model.number="line"
        @pointerdown="mark"
        @input="
          if (object)
            object.line = Number(($event.target as HTMLInputElement).value);
        "
      />
      <button title="撤销画布" :disabled="!past.length" @click="undo()">
        <Undo2 /></button
      ><button title="重做画布" :disabled="!future.length" @click="undo(true)">
        <Redo2 />
      </button>
    </div>
    <div class="row">
      <button title="缩小" @click="zoom = Math.max(0.2, zoom - 0.2)">
        <ZoomOut /></button
      ><button
        title="复位"
        @click="
          zoom = 1;
          pan = [0, 0];
        "
      >
        {{ Math.round(zoom * 100) }}%</button
      ><button title="放大" @click="zoom = Math.min(5, zoom + 0.2)">
        <ZoomIn />
      </button>
      <select aria-label="画布比例" @change="dimensions">
        <option value="">{{ ratio }}</option>
        <option value="1280:720">16:9</option>
        <option value="720:1280">9:16</option>
        <option value="1080:1080">1:1</option>
        <option value="1200:900">4:3</option>
        <option>自定义</option>
      </select>
      <label class="upload row" title="上传画面"
        ><Upload /><input type="file" accept="image/*" @change="upload"
      /></label>
      <button
        class="black"
        :disabled="shot.locked || busy || failed"
        @click="save"
      >
        {{ shot.locked ? "图片已锁定" : dirty ? "保存新修订 •" : "保存新修订" }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.workspace {
  touch-action: none;
  user-select: none;
}
canvas {
  position: absolute;
  box-shadow: 0 1px 12px #19181310;
}
.workspace span {
  z-index: 1;
  background: #fff;
  padding: 8px;
}
.drawcontrols {
  padding: 10px;
  max-width: 100%;
  margin: auto;
}
.drawcontrols .row {
  background: white;
  border-radius: 8px;
  margin: 4px auto;
  padding: 4px;
  width: fit-content;
  max-width: 100%;
  gap: 3px;
  overflow: auto;
  white-space: nowrap;
  font-size: 12px;
}
.drawcontrols input {
  width: 80px;
  accent-color: #202020;
}
.drawcontrols input[type="color"] {
  width: 32px;
}
.drawcontrols .upload {
  margin: 0;
  padding: 5px;
}
.drawcontrols .row {
  border: 1px solid #e6e6df;
  box-shadow: 0 2px 8px #18181006;
}
@media (max-width: 600px) {
  .drawcontrols {
    padding: 4px;
  }
  .drawcontrols button {
    padding: 4px;
  }
  .drawcontrols .row {
    gap: 0;
  }
}
</style>
