<script setup lang="ts">
import { computed } from "vue";
import { type Doc, type Shot, stamp } from "../../service";
import {
  Play,
  Pause,
  Clock3,
  Minus,
  Plus,
  Undo2,
  ZoomIn,
  ZoomOut,
  SkipBack,
  SkipForward,
  Repeat,
  Captions,
} from "lucide-vue-next";
import type { usePlayback } from "../../composables/usePlayback";
import AudioMixer from "./AudioMixer.vue";
import { src } from "../../storage/media";
const {
  doc: a,
  playback,
  index,
} = defineProps<{
  doc: Doc;
  playback: ReturnType<typeof usePlayback>;
  index: number;
  locked: boolean;
  total: number;
  jump: (i: number) => void;
  drop: (i: number) => void;
}>();
const drag = defineModel<string>("drag", { required: true });
const shots = computed(() => a.shots),
  shot = computed(() => a.shots[index]);
const img = (s: Shot) => s.images[s.rev];
const time = (sec: number) => stamp(sec).slice(0, -3);
const {
  magnify,
  boundary,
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
</script>
<template>
  <div class="timeline">
    <div class="row">
      <button class="black" :title="playing ? '暂停' : '播放'" @click="play">
        <Pause v-if="playing" /><Play v-else /></button
      ><button title="上一镜" @click="jump(index - 1)"><SkipBack /></button
      ><button title="下一镜" @click="jump(index + 1)">
        <SkipForward /></button
      >{{ index + 1 }} / {{ shots.length }}
      <button title="循环播放" :aria-pressed="loop" @click="loop = !loop">
        <Repeat />
      </button>
      <button
        title="屏幕文字"
        :aria-pressed="captions"
        @click="captions = !captions"
      >
        <Captions />
      </button>
      <span class="grow" /><span class="clock"
        >{{ stamp(current) }} / {{ stamp(total) }}</span
      >
    </div>
    <div class="ruler">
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
        <div class="track">
          <button
            v-for="(s, i) in shots"
            :style="{ flex: s.sec }"
            :draggable="!locked"
            @dragstart="
              pause();
              drag = s.id;
            "
            @dragover.prevent
            @drop.prevent="
              drop(i);
              jump(i);
            "
            :title="i + 1 + ' · ' + s.title + ' · ' + stamp(start(i))"
            :key="s.id"
            :class="{ picked: s === shot }"
            @click="jump(i)"
          >
            <img v-if="img(s)" draggable="false" :src="src(img(s))" /><span
              v-else
              >{{ i + 1 }}</span
            ><b
              v-if="!locked"
              draggable="false"
              @dragstart.stop.prevent
              @pointerdown.stop.prevent="boundary($event, i)"
              @click.stop
              title="拖动调整时长"
            /></button
          ><i :style="{ left: (100 * current) / total + '%' }" />
        </div>
        <AudioMixer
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
        :disabled="locked || shot.sec <= 0.1"
        @click="retime(-0.5)"
      >
        <Minus />
      </button>
      <b>{{ shot.sec }} 秒</b>
      <button
        title="延长半秒"
        :disabled="locked || shot.sec >= 3600"
        @click="retime(0.5)"
      >
        <Plus />
      </button>
      <span class="grow" /><button
        title="撤销时长调整"
        :disabled="locked || !timings.length"
        @click="undoTiming()"
      >
        <Undo2 />
      </button>
    </div>
  </div>
</template>
