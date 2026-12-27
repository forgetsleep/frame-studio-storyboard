import { adjustDuration } from "./timing";
import { type Ref, ref, watch, onUnmounted, computed } from "vue";
import { type Doc } from "../service";
import { useStudio } from "../store";
export function usePlayback(
  a: Doc,
  index: Ref<number>,
  mode: Ref<string>,
  locked: Ref<boolean>,
  total: Ref<number>,
  jump: (i: number) => void,
) {
  const shots = computed(() => a.shots),
    shot = computed(() => a.shots[index.value]),
    store = useStudio();
  const magnify = ref(a.timeline?.magnify ?? 1);
  const roll = ref(false);
  const preview = ref("");
  function boundary(e: PointerEvent, i: number) {
    if (locked.value || e.button !== 0 || !shots.value[i] || (roll.value && !shots.value[i + 1]))
      return;
    pause();
    jump(i);
    const origin = e.clientX,
      sec = shots.value[i].sec;
    const el = e.currentTarget as HTMLElement;
    const unit = total.value / el.parentElement!.parentElement!.clientWidth;
    const right = roll.value ? shots.value[i + 1]?.sec : undefined;
    el.setPointerCapture(e.pointerId);
    function clear() {
      preview.value = "";
      el.onpointermove =
        el.onpointerup =
        el.onlostpointercapture =
        el.onpointercancel =
          null;
    }
    el.onpointermove = (ev) => {
      const v = adjustDuration(sec, right, (ev.clientX - origin) * unit);
      preview.value =
        "镜头 " +
        (i + 1) +
        " · " +
        v.left +
        " 秒" +
        (v.right == null
          ? ""
          : "  /  镜头 " + (i + 2) + " · " + v.right + " 秒");
    };
    el.onpointercancel = el.onlostpointercapture = clear;
    el.onpointerup = (ev) => {
      clear();
      if (index.value === i) retime((ev.clientX - origin) * unit);
    };
  }
  const current = ref(0),
    playing = ref(false);
  let tick = 0,
    last = 0;
  const loop = ref(a.timeline?.loop ?? false),
    captions = ref(a.timeline?.captions ?? true);
  watch([loop, captions, magnify], () => {
    a.timeline = {
      loop: loop.value,
      captions: captions.value,
      magnify: magnify.value,
    };
  });
  watch(
    () => a.timeline,
    (t) => {
      if (t) {
        loop.value = t.loop;
        captions.value = t.captions;
        magnify.value = t.magnify;
      }
    },
  );
  let pendingOffset: number | null = null;
  function locate(seconds: number) {
    pause();
    if (!shot.value) return;
    pendingOffset = Math.max(0, Math.min(seconds, shot.value.sec - 0.01));
    if (mode.value !== "动态分镜") mode.value = "动态分镜";
    else jumpToNote();
  }
  function jumpToNote() {
    seek(start(index.value) + (pendingOffset ?? 0));
    pendingOffset = null;
  }
  function seek(t: number) {
    if (!a.shots.length) {
      current.value = 0;
      return;
    }
    current.value = Math.min(total.value, Math.max(0, t));
    let end = 0;
    const i = a.shots.findIndex((s) => (end += s.sec) > current.value);
    a.selected = a.shots[i < 0 ? a.shots.length - 1 : i].id;
  }
  type Edit = { id: string; sec: number }[];
  const futureTimings = ref<Edit[]>([]),
    timings = ref<Edit[]>([]);
  const snapshot = (i: number) => ({
    id: shots.value[i].id,
    sec: shots.value[i].sec,
  });
  function applyPace(values: number[]) {
    if (
      locked.value ||
      values.length !== shots.value.length ||
      values.some((v) => !Number.isFinite(v) || v < 0.1 || v > 3600)
    )
      return;
    pause();
    if (values.some((v, i) => v !== shots.value[i].sec)) {
      timings.value.push(values.map((_, i) => snapshot(i)));
      if (timings.value.length > 100) timings.value.shift();
      futureTimings.value = [];
      values.forEach((v, i) => (shots.value[i].sec = v));
      store.touch(a, "自动分配镜头时长");
    }
    seek(0);
    play();
  }
  function retime(delta: number) {
    if (locked.value || !Number.isFinite(delta) || !shot.value) return;
    pause();
    const i = index.value,
      s = shot.value,
      next = roll.value ? shots.value[i + 1] : undefined;
    if (roll.value && !next) return;
    const result = adjustDuration(s.sec, next?.sec, delta);
    if (s.sec === result.left) return;
    const offset = current.value - start(i);
    futureTimings.value = [];
    timings.value.push(next ? [snapshot(i), snapshot(i + 1)] : [snapshot(i)]);
    if (timings.value.length > 100) timings.value.shift();
    s.sec = result.left;
    if (next && result.right != null) next.sec = result.right;
    seek(start(i) + Math.min(s.sec - 0.01, Math.max(0, offset)));
    store.touch(a, next ? "调整相邻镜头切点" : "调整镜头时长");
  }
  function undoTiming(forward = false) {
    if (locked.value) return;
    pause();
    const prev = (forward ? futureTimings : timings).value.pop();
    if (!prev) return;
    const indices = prev.map((v) =>
      shots.value.findIndex((s) => s.id === v.id),
    );
    if (indices.some((i) => i < 0)) return;
    (forward ? timings : futureTimings).value.push(indices.map(snapshot));
    indices.forEach((i, k) => (shots.value[i].sec = prev[k].sec));
    jump(indices[0]);
    store.touch(a, forward ? "重做时长调整" : "撤销时长调整");
  }
  function pause() {
    playing.value = false;
    cancelAnimationFrame(tick);
  }
  function play() {
    if (playing.value) return pause();
    if (current.value >= total.value) seek(0);
    playing.value = true;
    last = performance.now();
    function step(now: number) {
      seek(current.value + (now - last) / 1000);
      last = now;
      if (current.value >= total.value && loop.value) seek(0);
      if (current.value < total.value) tick = requestAnimationFrame(step);
      else pause();
    }
    tick = requestAnimationFrame(step);
  }
  function start(i: number) {
    return a.shots.slice(0, i).reduce((t, s) => t + s.sec, 0);
  }
  watch(
    mode,
    (v) => {
      pause();

      timings.value = [];
      futureTimings.value = [];
      if (v === "动态分镜") jumpToNote();
    },
    { immediate: true },
  );
  onUnmounted(pause);
  return {
    magnify,
    roll,
    preview,
    futureTimings,
    boundary,
    current,
    playing,
    loop,
    captions,
    locate,
    seek,
    timings,
    applyPace,
    retime,
    undoTiming,
    pause,
    play,
    start,
  };
}
