<script setup lang="ts">
import { GripVertical, Eye, EyeOff } from "lucide-vue-next";
import { fields, type Doc } from "../service";
import { useStudio } from "../store";
import { ref, onUnmounted, type Component } from "vue";
const { doc: a } = defineProps<{ doc: Doc; icons: Record<string, Component> }>();
const store = useStudio();

/* 指针拖动排序：拖起的行跟手，其他行实时让位，松手弹性落位后才提交顺序。 */
const SLOT = 64;
const drag = ref<{ key: keyof typeof fields; from: number; target: number; top: number; moved: boolean; settling: boolean } | null>(null);
let settleTimer: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(settleTimer));

function slotOf(key: keyof typeof fields, index: number) {
  const d = drag.value;
  if (!d || !d.moved || key === d.key) return index;
  if (d.from < d.target && index > d.from && index <= d.target) return index - 1;
  if (d.from > d.target && index < d.from && index >= d.target) return index + 1;
  return index;
}
function rowStyle(key: keyof typeof fields, index: number) {
  const d = drag.value;
  if (d && d.key === key && d.moved)
    return { transform: `translateY(${d.top}px) scale(${d.settling ? 1 : 1.02})`, zIndex: 5 };
  return { transform: `translateY(${slotOf(key, index) * SLOT}px)` };
}
function commit(from: number, to: number) {
  if (from === to) return;
  const [item] = a.order.splice(from, 1);
  a.order.splice(to, 0, item);
  store.touch(a);
}
function startDrag(event: PointerEvent, key: keyof typeof fields) {
  if (event.button !== 0 || drag.value) return;
  const grip = event.currentTarget as HTMLElement;
  const from = a.order.indexOf(key);
  const startY = event.clientY;
  drag.value = { key, from, target: from, top: from * SLOT, moved: false, settling: false };
  grip.setPointerCapture(event.pointerId);
  const onMove = (e: PointerEvent) => {
    const d = drag.value;
    if (!d) return;
    const dy = e.clientY - startY;
    if (!d.moved && Math.abs(dy) < 4) return;
    d.moved = true;
    const maxTop = (a.order.length - 1) * SLOT;
    d.top = Math.max(-8, Math.min(maxTop + 8, from * SLOT + dy));
    d.target = Math.max(0, Math.min(a.order.length - 1, Math.round(d.top / SLOT)));
  };
  const onUp = () => {
    grip.removeEventListener("pointermove", onMove);
    grip.removeEventListener("pointerup", onUp);
    grip.removeEventListener("pointercancel", onUp);
    const d = drag.value;
    if (!d) return;
    if (!d.moved) { drag.value = null; return; }
    d.settling = true;
    d.top = d.target * SLOT;
    const { from: f, target: t } = d;
    settleTimer = setTimeout(() => {
      commit(f, t);
      drag.value = null;
      document
        .querySelector<HTMLElement>(`[data-field="${key}"] .dragHandle`)
        ?.focus({ preventScroll: true });
    }, 270);
  };
  grip.addEventListener("pointermove", onMove);
  grip.addEventListener("pointerup", onUp);
  grip.addEventListener("pointercancel", onUp);
}
function keyMove(index: number, delta: number) {
  const to = index + delta;
  if (to < 0 || to >= a.order.length) return;
  commit(index, to);
}
function toggle(key: keyof typeof fields) {
  a.hidden = a.hidden.includes(key) ? a.hidden.filter(k => k !== key) : [...a.hidden, key];
  store.touch(a);
}
</script>
<template>
  <section class="fieldSettings" aria-label="字段设置">
    <p class="hint">按住左侧手柄拖动排序，松手落位。点击眼睛调整是否在分镜卡上显示。</p>
    <div class="fieldList" :style="{ height: a.order.length * 64 - 8 + 'px' }">
      <div
        v-for="(key, index) in a.order"
        :key="key"
        class="fieldRow"
        :data-field="key"
        :class="{
          dragging: drag?.key === key && drag.moved && !drag.settling,
          settling: drag?.key === key && drag.settling,
          hiddenRow: a.hidden.includes(key),
        }"
        :style="rowStyle(key, index)"
      >
        <button
          class="dragHandle"
          :aria-label="'拖动排序 ' + fields[key] + '，方向键也可移动'"
          @pointerdown="startDrag($event, key)"
          @keydown.up.prevent="keyMove(index, -1)"
          @keydown.down.prevent="keyMove(index, 1)"
        >
          <GripVertical />
        </button>
        <span class="fieldIcon" aria-hidden="true"><component :is="icons[key]" /></span>
        <span class="fieldName">{{ fields[key] }}</span>
        <button
          class="visibility"
          :aria-label="(a.hidden.includes(key) ? '显示' : '隐藏') + fields[key]"
          :aria-pressed="!a.hidden.includes(key)"
          @click="toggle(key)"
        >
          {{ a.hidden.includes(key) ? "已隐藏" : "显示中" }}
          <EyeOff v-if="a.hidden.includes(key)" /><Eye v-else />
        </button>
      </div>
    </div>
    <p class="foot">
      <span>顺序会同步到分镜卡</span>
      <b>显示 {{ a.order.length - a.hidden.length }} / {{ a.order.length }}</b>
    </p>
  </section>
</template>
<style scoped>
/* 字段设置：与绘镜助手同一套浅色玻璃，token 见 DESIGN.md。 */
.fieldSettings {
  padding: 16px;
  border: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 20px;
  background:
    radial-gradient(420px 240px at 88% -60px, rgba(49, 91, 219, 0.16), transparent 65%),
    radial-gradient(360px 260px at -80px 108%, rgba(29, 122, 76, 0.1), transparent 65%),
    linear-gradient(168deg, #f4f6fb 0%, #f6f6f1 46%, #f2f4ef 100%);
  box-shadow: 0 18px 44px rgba(24, 26, 40, 0.1);
}
.hint { margin: 0 4px; font-size: 13px; line-height: 1.55; color: var(--ds-muted, #5f625c); }
.fieldList { position: relative; margin-top: 14px; }
.fieldRow {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 56px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 10px 0 6px;
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 2px 10px rgba(24, 26, 40, 0.04);
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
  user-select: none;
  -webkit-user-select: none;
}
.fieldRow.hiddenRow { opacity: 0.52; }
.fieldRow.dragging {
  transition: box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
  box-shadow: 0 18px 38px rgba(24, 26, 40, 0.2);
  border-color: rgba(49, 91, 219, 0.35);
  background: rgba(255, 255, 255, 0.94);
}
.fieldRow.settling {
  transition: transform 260ms cubic-bezier(0.22, 1.35, 0.36, 1),
    box-shadow 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.dragHandle {
  flex: none;
  width: 36px;
  height: 44px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: #9a9d96;
  cursor: grab;
  touch-action: none;
}
.dragHandle:hover { color: var(--ds-muted, #5f625c); background: rgba(36, 36, 35, 0.04); }
.dragHandle:active { cursor: grabbing; }
.dragHandle svg { width: 16px; height: 16px; }
.fieldIcon {
  flex: none;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--ds-accent-soft, #edf2ff);
  color: var(--ds-accent, #315bdb);
}
.fieldIcon svg { width: 18px; height: 18px; }
.fieldName {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.visibility {
  flex: none;
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  color: var(--ds-ink-2, #3d3f3c);
  font-size: 13px;
  font-weight: 600;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.visibility:hover { background: var(--ds-accent-soft, #edf2ff); color: var(--ds-accent, #315bdb); }
.visibility svg { width: 16px; height: 16px; }
.visibility[aria-pressed="false"] { color: #9a9d96; background: rgba(255, 255, 255, 0.5); }
.foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 14px 4px 2px;
  font-size: 13px;
  color: var(--ds-muted, #5f625c);
  font-variant-numeric: tabular-nums;
}
.foot b { color: var(--ds-ink-2, #3d3f3c); font-weight: 600; }
@media (prefers-reduced-motion: reduce) {
  .fieldSettings * { transition: none !important; }
}
</style>
