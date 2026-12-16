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
  function boundary(e: PointerEvent, i: number) {
    if (locked.value) return;
    pause();
    jump(i);
    const origin = e.clientX,
      sec = shots.value[i].sec;
    const el = e.currentTarget as HTMLElement;
    const durationPerPixel =
      total.value / el.parentElement!.parentElement!.clientWidth;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (ev) => {
      el.title =
        Math.max(0.1, sec + (ev.clientX - origin) * durationPerPixel).toFixed(
          2,
        ) + "秒";
      el.style.transform = "translateX(" + (ev.clientX - origin) + "px)";
    };
    el.onpointerup = (ev) => {
      el.style.transform = "";
      el.onpointermove = null;
      el.onpointerup = null;
      retime((ev.clientX - origin) * durationPerPixel);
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
    pendingOffset = Math.max(0, Math.min(seconds, shot.value.sec - 0.01));
    if (mode.value !== "动态分镜") mode.value = "动态分镜";
    else jumpToNote();
  }
  function jumpToNote() {
    seek(start(index.value) + (pendingOffset ?? 0));
    pendingOffset = null;
  }
  function seek(t: number) {
    current.value = Math.min(total.value, Math.max(0, t));
    let end = 0;
    const i = a.shots.findIndex((s) => (end += s.sec) > current.value);
    a.selected = a.shots[i < 0 ? a.shots.length - 1 : i].id;
  }
  const futureTimings = ref<{ id: string; sec: number }[]>([]);
  const timings = ref<{ id: string; sec: number }[]>([]);
  function retime(delta: number) {
    if (locked.value) return;
    pause();
    const s = shot.value,
      offset = current.value - start(index.value);
    futureTimings.value = [];
    timings.value.push({ id: s.id, sec: s.sec });
    s.sec = Math.max(
      0.1,
      Math.min(3600, Math.round((s.sec + delta) * 100) / 100),
    );
    seek(start(index.value) + Math.min(s.sec - 0.01, Math.max(0, offset)));
    store.touch(a, "调整镜头时长");
  }
  function undoTiming(forward = false) {
    if (locked.value) return;
    pause();
    const prev = (forward ? futureTimings : timings).value.pop();
    if (!prev) return;
    const i = shots.value.findIndex((s) => s.id === prev.id);
    if (i < 0) return;
    (forward ? timings : futureTimings).value.push({
      id: prev.id,
      sec: shots.value[i].sec,
    });
    shots.value[i].sec = prev.sec;
    jump(i);
    store.touch(a, "撤销时长调整");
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
    boundary,
    current,
    playing,
    loop,
    captions,
    locate,
    seek,
    timings,
    retime,
    undoTiming,
    pause,
    play,
    start,
  };
}
