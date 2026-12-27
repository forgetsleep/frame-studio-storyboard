<script setup lang="ts">
// DayPicker 式单月日历（借 gpbl/react-day-picker 设计转 Vue，不引入 React）。
// Google 技能：gemini-frontend-design 主设计对齐原型；DESIGN.md ds token；
// Atmospheric Glass 浅色玻璃 popover；modern-web-guidance backdrop-filter/
// reduced-motion/Teleport 固定定位防裁剪；a11y 焦点环/aria/键盘/触控≥36px；
// Learn Responsive Design popover 钳制视口、手机不溢出。
import { computed, nextTick, onBeforeUnmount, ref } from "vue";

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    mode?: "single" | "range";
    rangeValue?: [string, string];
    disabled?: boolean;
    ariaLabel?: string;
    placeholder?: string;
    disablePast?: boolean;
  }>(),
  { modelValue: "", mode: "single", rangeValue: () => ["", ""], placeholder: "未设置" },
);
const emit = defineEmits<{
  "update:modelValue": [string];
  "update:rangeValue": [[string, string]];
}>();

const WD = "日一二三四五六";
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s?: string) => {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
};
const today = new Date();
today.setHours(0, 0, 0, 0);
const fmtFull = (d: Date | null) =>
  d ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日` : "未设置";
const fmtTrigger = (s?: string) => {
  const d = parse(s);
  return d ? `${d.getMonth() + 1}月${d.getDate()}日·周${WD[d.getDay()]}` : "";
};

const open = ref(false);
const jump = ref(false);
const trigger = ref<HTMLButtonElement>();
const pop = ref<HTMLElement>();
const pos = ref({ left: 0, top: 0 });
const selected = computed(() => parse(props.modelValue));
const range = computed<[Date | null, Date | null]>(() => [
  parse(props.rangeValue[0]),
  parse(props.rangeValue[1]),
]);
const view = ref(new Date(today.getFullYear(), today.getMonth(), 1));
const focusD = ref(new Date(today));
const pendingStart = ref<Date | null>(null);

const triggerText = computed(() => {
  if (props.mode === "range") {
    const [a, b] = range.value;
    if (a && b) return `${fmtTrigger(props.rangeValue[0])} → ${fmtTrigger(props.rangeValue[1])}`;
    if (a) return `${fmtTrigger(props.rangeValue[0])} → 结束日期`;
    return props.placeholder;
  }
  return selected.value ? fmtTrigger(props.modelValue) : props.placeholder;
});
const overdue = computed(
  () => props.mode === "single" && !!selected.value && selected.value < today,
);

const cells = computed(() => {
  const first = new Date(view.value.getFullYear(), view.value.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const [a, b] = range.value;
    const startSel = pendingStart.value || a;
    return {
      d,
      out: d.getMonth() !== view.value.getMonth(),
      isToday: d.getTime() === today.getTime(),
      sel:
        props.mode === "single"
          ? !!selected.value && d.getTime() === selected.value.getTime()
          : (!!startSel && d.getTime() === startSel.getTime()) ||
            (!!b && !pendingStart.value && d.getTime() === b.getTime()),
      inRange:
        props.mode === "range" &&
        !!a &&
        !!b &&
        !pendingStart.value &&
        d > a &&
        d < b,
      disabled: !!props.disablePast && d < today,
      focused: d.getTime() === focusD.value.getTime(),
    };
  });
});
const rangeDays = computed(() => {
  const [a, b] = range.value;
  return a && b ? Math.round((b.getTime() - a.getTime()) / 864e5) + 1 : 0;
});
function quickDate(q: string) {
  const d = new Date(today);
  if (q === "fri") d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
  else if (q === "mon") d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  else d.setDate(d.getDate() + Number(q));
  return d;
}
const quicks = [
  { label: "今天", q: "0" },
  { label: "明天", q: "1" },
  { label: "本周五", q: "fri" },
  { label: "下周一", q: "mon" },
].map((x) => ({ ...x, d: quickDate(x.q) }));

async function place() {
  await nextTick();
  const r = trigger.value?.getBoundingClientRect();
  if (!r) return;
  const w = Math.min(340, window.innerWidth - 16);
  const h = pop.value?.offsetHeight || 430;
  pos.value = {
    left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)),
    top:
      r.bottom + 6 + h > window.innerHeight - 8
        ? Math.max(8, r.top - h - 6)
        : r.bottom + 6,
  };
}
async function focusCell() {
  await nextTick();
  pop.value?.querySelector<HTMLButtonElement>(".day[tabindex='0']")?.focus();
}
function openPop() {
  if (props.disabled) return;
  const anchor =
    props.mode === "range" ? range.value[0] || today : selected.value || today;
  view.value = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  focusD.value = new Date(anchor);
  pendingStart.value = null;
  jump.value = false;
  open.value = true;
  place();
  focusCell();
  document.addEventListener("pointerdown", onOutside, true);
}
function closePop(refocus = false) {
  open.value = false;
  jump.value = false;
  document.removeEventListener("pointerdown", onOutside, true);
  if (refocus) trigger.value?.focus();
}
function onOutside(e: PointerEvent) {
  const t = e.target as Node;
  if (!pop.value?.contains(t) && !trigger.value?.contains(t)) closePop();
}
onBeforeUnmount(() => document.removeEventListener("pointerdown", onOutside, true));

function pick(d: Date) {
  focusD.value = new Date(d);
  if (d.getMonth() !== view.value.getMonth() || d.getFullYear() !== view.value.getFullYear())
    view.value = new Date(d.getFullYear(), d.getMonth(), 1);
  if (props.mode === "single") {
    // 非本月日期：翻月并选中后保持打开，让用户看见翻过去了（对齐原型）
    const wasOut =
      selected.value?.getTime() !== d.getTime() &&
      cells.value.find((c) => c.d.getTime() === d.getTime())?.out;
    emit("update:modelValue", iso(d));
    if (wasOut) {
      place();
      focusCell();
    } else closePop(true);
    return;
  }
  if (!pendingStart.value) {
    pendingStart.value = new Date(d);
    emit("update:rangeValue", [iso(d), ""]);
    focusCell();
  } else {
    const a = pendingStart.value;
    const [s, e] = d < a ? [d, a] : [a, d];
    pendingStart.value = null;
    emit("update:rangeValue", [iso(s), iso(e)]);
    closePop(true);
  }
}
function clear() {
  if (props.mode === "range") {
    pendingStart.value = null;
    emit("update:rangeValue", ["", ""]);
  } else emit("update:modelValue", "");
  closePop(true);
}
function nav(n: number) {
  view.value = new Date(view.value.getFullYear(), view.value.getMonth() + n, 1);
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") {
    e.preventDefault();
    closePop(true);
    return;
  }
  const map: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
  };
  if (map[e.key] !== undefined) {
    e.preventDefault();
    const d = new Date(focusD.value);
    d.setDate(d.getDate() + map[e.key]);
    focusD.value = d;
    view.value = new Date(d.getFullYear(), d.getMonth(), 1);
    focusCell();
  } else if (e.key === "Enter" && (e.target as HTMLElement).classList.contains("day")) {
    e.preventDefault();
    if (!props.disablePast || focusD.value >= today) pick(new Date(focusD.value));
  }
}
</script>

<template>
  <span class="dpWrap">
    <button
      ref="trigger"
      type="button"
      class="dpTrigger"
      :class="{ over: overdue, empty: triggerText === placeholder }"
      :disabled="disabled"
      :aria-label="ariaLabel || '选择日期'"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="open ? closePop() : openPop()"
    >
      {{ triggerText }}
    </button>
    <Teleport to="body">
      <div
        v-if="open"
        ref="pop"
        class="dpPop"
        role="dialog"
        :aria-label="ariaLabel || '选择日期'"
        :style="{ left: pos.left + 'px', top: pos.top + 'px' }"
        @keydown="onKey"
      >
        <div class="calhead">
          <button type="button" class="nav" aria-label="上个月" @click="nav(-1)">‹</button>
          <button
            type="button"
            class="mtitle"
            aria-label="快速跳转年月"
            :aria-expanded="jump"
            @click="jump = !jump"
          >
            {{ view.getFullYear() }}年{{ view.getMonth() + 1 }}月 ▾
          </button>
          <button type="button" class="nav" aria-label="下个月" @click="nav(1)">›</button>
        </div>
        <div v-if="jump" class="jump">
          <div class="yr">
            <button
              type="button"
              class="nav"
              aria-label="上一年"
              @click="view = new Date(view.getFullYear() - 1, view.getMonth(), 1)"
            >
              ‹
            </button>
            <span>{{ view.getFullYear() }}年</span>
            <button
              type="button"
              class="nav"
              aria-label="下一年"
              @click="view = new Date(view.getFullYear() + 1, view.getMonth(), 1)"
            >
              ›
            </button>
          </div>
          <div class="mos">
            <button
              v-for="m in 12"
              :key="m"
              type="button"
              :class="{ cur: m - 1 === view.getMonth() }"
              @click="
                view = new Date(view.getFullYear(), m - 1, 1);
                jump = false;
              "
            >
              {{ m }}月
            </button>
          </div>
        </div>
        <div class="wk" aria-hidden="true">
          <span v-for="w in '一二三四五六日'" :key="w">{{ w }}</span>
        </div>
        <div class="grid" role="grid">
          <button
            v-for="c in cells"
            :key="c.d.getTime()"
            type="button"
            class="day"
            :class="{
              out: c.out,
              today: c.isToday,
              sel: c.sel,
              range: c.inRange,
              dis: c.disabled,
            }"
            :disabled="c.disabled"
            :aria-label="fmtFull(c.d)"
            :aria-pressed="c.sel"
            :tabindex="c.focused ? 0 : -1"
            @click="pick(c.d)"
          >
            {{ c.d.getDate() }}
          </button>
        </div>
        <div v-if="mode === 'single'" class="quick">
          <button v-for="q in quicks" :key="q.q" type="button" @click="pick(q.d)">
            {{ q.label }} {{ q.d.getMonth() + 1 }}月{{ q.d.getDate() }}日
          </button>
        </div>
        <div class="foot">
          <span v-if="mode === 'single'">已选：{{ fmtFull(selected) }}</span>
          <span v-else-if="range[0] && range[1]">
            {{ fmtFull(range[0]) }} → {{ fmtFull(range[1]) }}（共 {{ rangeDays }} 天）
          </span>
          <span v-else-if="pendingStart">
            起始 {{ fmtFull(pendingStart) }}，翻月选结束
          </span>
          <span v-else>未选择</span>
          <span class="footBtns">
            <button type="button" @click="clear">清除</button>
            <button type="button" @click="closePop(true)">关闭</button>
          </span>
        </div>
        <p class="hint">淡显的是上/下月日期，点它自动翻月并选中。</p>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.dpWrap {
  display: inline-block;
}
.dpTrigger {
  color: #242423;
  background: #fff;
  border: 1px solid rgba(36, 36, 35, 0.14);
  border-radius: 10px;
  min-height: 36px;
  padding: 6px 12px;
  font-size: 13px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  transition: background 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.dpTrigger:hover:not(:disabled) {
  background: #edf2ff;
}
.dpTrigger:disabled {
  color: #8a8a82;
  cursor: not-allowed;
  background: #f4f4ef;
}
.dpTrigger.empty {
  color: #8a8a82;
}
.dpTrigger.over {
  color: #c0453e;
  font-weight: 600;
}
.dpTrigger:focus-visible,
.dpPop button:focus-visible {
  outline: 2px solid #315bdb;
  outline-offset: 2px;
}
.dpPop {
  box-sizing: border-box;
  position: fixed;
  z-index: 1200;
  width: min(340px, calc(100vw - 16px));
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(16px);
  border: 1px solid rgba(36, 36, 35, 0.09);
  border-radius: 20px;
  padding: 16px;
  box-shadow: 0 16px 40px rgba(36, 36, 35, 0.14);
  color: #242423;
  font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  animation: dpIn 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes dpIn {
  from {
    opacity: 0;
    transform: translateY(6px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.dpPop button {
  color: #242423;
  background: #fff;
  border: 1px solid rgba(36, 36, 35, 0.14);
  border-radius: 10px;
  min-height: 36px;
  padding: 6px 12px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.dpPop button:hover {
  background: #edf2ff;
}
.calhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
}
.mtitle {
  font-size: 15px;
  font-weight: 700;
  border: none !important;
  background: transparent !important;
}
.nav {
  width: 36px;
  height: 36px;
  border-radius: 50% !important;
  padding: 0 !important;
  font-size: 17px;
  flex: none;
}
.jump {
  background: rgba(237, 242, 255, 0.7);
  border-radius: 14px;
  padding: 10px;
  margin-bottom: 10px;
}
.jump .yr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 15px;
  font-weight: 600;
}
.jump .mos {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}
.jump .mos button.cur {
  background: #315bdb;
  color: #fff;
  border-color: #315bdb;
  font-weight: 700;
}
.wk,
.grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}
.wk span {
  text-align: center;
  font-size: 13px;
  color: #8a8a82;
  padding: 4px 0;
}
.day {
  height: 38px;
  border: none !important;
  background: transparent !important;
  border-radius: 10px;
  font-variant-numeric: tabular-nums;
}
.day:hover:not(:disabled) {
  background: #edf2ff !important;
}
.day.out {
  color: #a8a89e;
}
.day.today {
  font-weight: 700;
  color: #315bdb;
  box-shadow: inset 0 0 0 1.5px #315bdb;
}
.day.sel {
  background: #315bdb !important;
  color: #fff !important;
  font-weight: 700;
}
.day.range {
  background: #dbe6ff !important;
  border-radius: 0;
}
.day.dis {
  color: #c9c9c0;
  cursor: not-allowed;
  text-decoration: line-through;
}
.quick {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin: 12px 0 8px;
}
.quick button {
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}
.foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  border-top: 1px solid rgba(36, 36, 35, 0.08);
  padding-top: 10px;
  font-size: 13px;
  color: #5f5f58;
}
.footBtns {
  display: flex;
  gap: 6px;
  flex: none;
}
.hint {
  font-size: 13px;
  color: #5f5f58;
  margin: 8px 0 0;
  line-height: 1.6;
}
@media (prefers-reduced-motion: reduce) {
  .dpPop,
  .dpPop *,
  .dpTrigger {
    animation: none !important;
    transition: none !important;
  }
}
</style>
