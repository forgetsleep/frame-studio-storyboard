<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import { type Doc, type Shot, stamp } from "../../service";
import {
  Play,
  Pause,
  Clock3,
  Minus,
  Plus,
  Undo2,
  Redo2,
  MessageCircle,
  ZoomIn,
  ZoomOut,
  SkipBack,
  SkipForward,
  Repeat,
  Captions,
} from "lucide-vue-next";
import type { usePlayback } from "../../composables/usePlayback";
import Voice from "./Voice.vue";
import Pace from "./Pace.vue";
import AudioMixer from "./AudioMixer.vue";
import { src } from "../../storage/media";
const {
  doc: a,
  playback,
  index,
  total,
} = defineProps<{
  doc: Doc;
  playback: ReturnType<typeof usePlayback>;
  index: number;
  locked: boolean;
  total: number;
  jump: (i: number) => void;
  drop: (i: number) => void;
}>();
import { useDiscussion, type Note } from "../../review/useDiscussion";
const emit = defineEmits<{ cue: [note: Note] }>();
const { notes } = useDiscussion();
const mixer = ref<InstanceType<typeof AudioMixer>>();
const ruler = ref<HTMLElement>();
const drag = defineModel<string>("drag", { required: true });
const shots = computed(() => a.shots),
  shot = computed(() => a.shots[index]);
const img = (s: Shot) => s.images[s.rev];
const time = (sec: number) => stamp(sec).replace(/\.00$/, "");
const {
  magnify,
  boundary,
  roll,
  preview,
  futureTimings,
  current,
  playing,
  loop,
  captions,

  seek,
  timings,
  retime,
  undoTiming,
  pause,
  play,
  start,
} = playback;
const lastRoll = computed(() => roll.value && index === shots.value.length - 1);
const laneWidth = ref(320);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(
    ([box]) => (laneWidth.value = box.contentRect.width),
  );
  if (ruler.value) observer.observe(ruler.value);
});
onUnmounted(() => observer?.disconnect());
const markers = computed(() => {
  let time = 0;
  const positions = new Map(
    shots.value.map((s, i) => {
      const t = time;
      time += s.sec;
      return [s.id, { t, i, sec: s.sec }] as const;
    }),
  );
  const cues = notes.value
    .flatMap((n) => {
      const hit = positions.get(n.shotId);
      if (!hit || n.offset == null || n.parent) return [];
      const t = hit.t + Math.max(0, Math.min(n.offset, hit.sec - 0.01));
      return [{ n, t, i: hit.i }];
    })
    .sort((a, b) => a.t - b.t);
  const groups: { x: number; items: typeof cues }[] = [];
  const width = laneWidth.value * magnify.value;
  for (const cue of cues) {
    const x = Math.max(15, Math.min(width - 15, (width * cue.t) / total));
    const prev = groups.at(-1);
    if (prev && x - prev.x < 34) prev.items.push(cue);
    else groups.push({ x, items: [cue] });
  }
  return groups;
});
watch(
  [current, magnify],
  () => {
    const el = ruler.value;
    if (!el || magnify.value <= 1 || preview.value) return;
    const x = (el.scrollWidth * current.value) / total;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 4)
      el.scrollLeft = x - el.clientWidth * 0.25;
  },
  { flush: "post" },
);
const lastCue = ref("");
function visit(group: (typeof markers.value)[number]) {
  pause();
  const items = group.items;
  const item =
    items[
      (items.findIndex((c) => c.n.id === lastCue.value) + 1) % items.length
    ];
  lastCue.value = item.n.id;
  seek(item.t);
  emit("cue", item.n);
}
function precise(e: Event) {
  const field = e.target as HTMLInputElement;
  if (field.valueAsNumber > 0) retime(field.valueAsNumber - shot.value.sec);
  field.value = String(shot.value.sec);
}
</script>
<template>
  <div class="timeline">
    <div class="row">
      <button class="black" :title="playing ? '暂停' : '播放'" @click="play">
        <Pause v-if="playing" /><Play v-else /></button
      ><button
        @click="
          pause();
          seek(0);
          play();
        "
      >
        从头播放
      </button>
      <Voice
        :upload="async (event) => mixer?.add(event, '配音')"
        :doc="a"
        :locked="locked"
        :index="index"
        :playing="playing"
        :current="current"
        @pause="pause"
        @jump="jump"
        @apply="playback.applyPace"
        @start="
          pause();
          seek(0);
          play();
        "
      />
      <Pace
        v-if="!locked"
        :doc="a"
        :total="total"
        @pause="pause"
        @apply="playback.applyPace"
      />
      <button
        title="上一镜"
        :disabled="!index"
        @click="
          pause();
          jump(index - 1);
        "
      >
        <SkipBack /></button
      ><button
        title="下一镜"
        :disabled="index === shots.length - 1"
        @click="
          pause();
          jump(index + 1);
        "
      >
        <SkipForward /></button
      >{{ index + 1 }} / {{ shots.length }}
      <button title="循环播放" :aria-pressed="loop" @click="loop = !loop">
        <Repeat />
      </button>
      <button
        title="屏幕文字"
        aria-label="字幕 · 优先显示屏幕文字，其次显示旁白或对白"
        :aria-pressed="captions"
        @click="captions = !captions"
      >
        <Captions />
      </button>
      <span class="grow" /><span class="clock"
        >{{ stamp(current) }} / {{ stamp(total) }}</span
      >
    </div>
    <div v-if="!locked" class="trimControls">
      <div class="trimMode">
        <button :aria-pressed="!roll" @click="roll = false">波纹</button
        ><button :aria-pressed="roll" @click="roll = true">滚动</button>
      </div>
      <span aria-live="polite">{{
        preview ||
        (lastRoll
          ? "末镜没有下一镜，请切换波纹"
          : roll
            ? "与下一镜分配时长，整片时长不变"
            : "拖动画面换顺序，拖右边缘调时长")
      }}</span>
    </div>
    <div class="ruler" ref="ruler">
      <div :style="{ width: magnify * 100 + '%' }">
        <div
          class="ticks row"
          @click="
            pause();
            seek(
              (total *
                ($event.clientX -
                  ($event.currentTarget as HTMLElement).getBoundingClientRect()
                    .x)) /
                ($event.currentTarget as HTMLElement).clientWidth,
            );
          "
        >
          <small v-for="i in 6">{{ time((total * (i - 1)) / 5) }}</small>
        </div>
        <input
          type="range"
          aria-label="播放位置"
          :max="total"
          step=".01"
          :value="current"
          @pointerdown="pause"
          @input="seek(Number(($event.target as HTMLInputElement).value))"
        />
        <div class="cueLane" v-if="markers.length">
          <button
            v-for="m in markers"
            :key="m.items[0].n.id"
            :title="
              (m.items.length > 1 ? '重复点击逐条定位 · ' : '') +
              m.items
                .map(
                  (c) =>
                    '镜头 ' +
                    (c.i + 1) +
                    ' · ' +
                    stamp(c.t) +
                    ' · ' +
                    c.n.name +
                    ' ' +
                    c.n.text,
                )
                .join('\n')
            "
            :style="{ left: m.x + 'px' }"
            :class="{ done: m.items.every((c) => c.n.done) }"
            @click="visit(m)"
          >
            <MessageCircle /><span v-if="m.items.length > 1">{{
              m.items.length
            }}</span>
          </button>
        </div>
        <div class="track">
          <button
            v-for="(s, i) in shots"
            :style="{ flex: s.sec }"
            :draggable="!locked"
            @dragstart="
              pause();
              drag = s.id;
            "
            @dragend="drag = ''"
            @dragover.prevent
            @drop.prevent="
              if (drag) drop(i);
              jump(i);
            "
            :title="i + 1 + ' · ' + s.title + ' · ' + stamp(start(i))"
            :key="s.id"
            :class="{ picked: s === shot }"
            @click="
              pause();
              jump(i);
            "
          >
            <img v-if="img(s)" draggable="false" :src="src(img(s))" /><span
              v-else
              >{{ i + 1 }}</span
            ><em>{{ i + 1 }} · {{ s.sec }}s</em
            ><b
              v-if="!locked && (!roll || i < shots.length - 1)"
              draggable="false"
              @dragstart.stop.prevent
              @pointerdown.stop.prevent="boundary($event, i)"
              @click.stop
              title="拖动调整时长"
            /></button
          ><i :style="{ left: (100 * current) / total + '%' }" />
        </div>
        <AudioMixer
          ref="mixer"
          :doc="a"
          :total="total"
          :current="current"
          :playing="playing"
          :locked="locked"
          @pause="pause"
        />
      </div>
    </div>
    <div class="row audio">
      <button title="缩小时间轴" @click="magnify = Math.max(1, magnify - 1)">
        <ZoomOut /></button
      >{{ magnify }}×<button
        title="放大时间轴"
        @click="magnify = Math.min(8, magnify + 1)"
      >
        <ZoomIn />
      </button>
      <Clock3 />镜头时长
      <button
        title="缩短半秒"
        :disabled="
          locked ||
          lastRoll ||
          shot.sec <= 0.1 ||
          (roll && shots[index + 1]?.sec >= 3600)
        "
        @click="retime(-0.5)"
      >
        <Minus />
      </button>
      <input
        aria-label="镜头秒数"
        type="number"
        min="0.1"
        max="3600"
        step=".01"
        :disabled="locked || lastRoll"
        :value="shot.sec"
        @focus="pause"
        @change="precise"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      />
      秒
      <button
        title="延长半秒"
        :disabled="
          locked ||
          lastRoll ||
          shot.sec >= 3600 ||
          (roll && shots[index + 1]?.sec <= 0.1)
        "
        @click="retime(0.5)"
      >
        <Plus />
      </button>
      <span class="grow" /><button
        title="撤销时长调整"
        :disabled="locked || !timings.length"
        @click="undoTiming()"
      >
        <Undo2 /></button
      ><button
        title="重做时长调整"
        :disabled="locked || !futureTimings.length"
        @click="undoTiming(true)"
      >
        <Redo2 />
      </button>
    </div>
  </div>
</template>

<style scoped>
.timeline {
  padding: 12px 18px;
  min-width: 0;
  border-top: 1px solid #e6e6df;
}
.timeline > .row,
.trimControls,
.trimMode {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}
.trimControls {
  font-size: 12px;
  color: #6d7069;
  gap: 10px;
  margin-top: 6px;
}
.trimMode {
  background: #f3f3ee;
  border-radius: 8px;
  padding: 3px;
}
.trimMode button {
  padding: 4px 12px;
}
.trimMode button[aria-pressed="true"] {
  background: #242522;
  color: white;
}
.timeline .audio {
  height: auto;
  padding: 4px 0;
}
.timeline input[type="number"] {
  width: 68px;
  text-align: center;
  border: 1px solid #deded9;
  background: white;
  border-radius: 6px;
  padding: 5px;
  font-variant-numeric: tabular-nums;
}
.track em {
  position: absolute;
  bottom: 4px;
  left: 4px;
  font-style: normal;
  white-space: nowrap;
  color: white;
  background: #131616b8;
  padding: 2px 6px;
  font-size: 11px;
  border-radius: 4px;
  pointer-events: none;
}
.track button b {
  background: #ffffff8c;
  border-right: 2px solid white;
}
.track button.picked {
  outline: 3px solid #f6b54e;
  outline-offset: -3px;
}
.track i {
  background: #d35131;
}
.cueLane {
  height: 23px;
  position: relative;
}
.cueLane button {
  font-size: 11px;
  gap: 1px;
  position: absolute;
  transform: translateX(-50%);
  color: #1469b7;
  padding: 2px;
  min-height: 0;
}
.cueLane .done {
  color: #797a76;
}
@media (max-width: 800px) {
  .timeline {
    padding: 6px 10px;
  }
  .trimControls {
    gap: 4px;
    font-size: 11px;
  }
  .timeline .track {
    height: 44px;
  }
  .timeline .ticks {
    margin-top: 2px;
  }
}
</style>
