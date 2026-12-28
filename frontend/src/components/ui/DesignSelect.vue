<script setup lang="ts">
/**
 * 自定义下拉（替代原生 select，2026-12-28 Julian 指定首页/合集/项目页全换）：
 * Google 六技能：gemini-frontend-design 层级（胶囊触发+一列菜单）；DESIGN.md ds token
 * （#315bdb/#edf2ff/#242423，状态四色）；Atmospheric Glass 浅色（rgba(255,255,255,.94)+blur）；
 * modern-web-guidance（aria-haspopup/listbox/option、Esc/外部关闭、方向键）；a11y（焦点环、
 * 触控≥36px、字号颜色逐个写死 14/13/12）；Responsive（菜单 max-width 92vw、右对齐防溢出）。
 */
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { Check, ChevronDown } from "lucide-vue-next";

export type DesignOption = {
  value: string | number;
  label: string;
  hint?: string;
  disabled?: boolean;
  /** 状态色点颜色（状态菜单用） */
  dot?: string;
  /** 胶囊形态触发按钮底色/字色（状态胶囊用） */
  toneBg?: string;
  toneColor?: string;
};
const props = withDefaults(defineProps<{
  modelValue: string | number | (string | number)[];
  options: DesignOption[];
  label: string;
  disabled?: boolean;
  align?: "left" | "right";
  placeholder?: string;
  /** 状态胶囊形态：触发按钮为状态色胶囊 */
  pill?: boolean;
  multiple?: boolean;
}>(), { disabled: false, align: "left", pill: false, multiple: false });
const emit = defineEmits<{
  "update:modelValue": [value: string | number | (string | number)[]];
  change: [value: string | number | (string | number)[]];
}>();
const open = ref(false);
const root = ref<HTMLElement>();
const active = ref(0);
const menuPos = ref<{ left: number; top: number; minWidth: number }>({ left: 0, top: 0, minWidth: 210 });
function place() {
  const btn = root.value?.querySelector<HTMLElement>(".design-select-button");
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  const width = Math.max(210, r.width);
  menuPos.value = {
    left: Math.max(8, Math.min(props.align === "right" ? r.right - width : r.left, innerWidth - width - 8)),
    top: (() => { const h = Math.min(320, props.options.length * 40 + 12); return r.bottom + 6 + h > innerHeight && r.top > h + 12 ? r.top - h - 6 : r.bottom + 6; })(),
    minWidth: width,
  };
}
const values = computed(() => (Array.isArray(props.modelValue) ? props.modelValue : [props.modelValue]));
const isSelected = (o: DesignOption) => values.value.includes(o.value);
const selected = computed(() => props.options.find((o) => o.value === props.modelValue) || props.options[0]);
const display = computed(() => {
  if (props.multiple) {
    const names = props.options.filter(isSelected).map((o) => o.label);
    return names.length ? names.join("、") : props.placeholder || "未选择";
  }
  return props.placeholder && props.modelValue === "" ? props.placeholder : selected.value?.label;
});
function close() { open.value = false; }
function onDocument(event: MouseEvent) {
  const t = event.target as HTMLElement; if (!root.value?.contains(t) && !t.closest(".design-select-menu")) close();
}
function toggle() {
  if (props.disabled) return;
  open.value = !open.value;
  if (open.value) {
    place();
    active.value = Math.max(0, props.options.findIndex((o) => isSelected(o)));
    nextTick(() => {
      const options = document.querySelectorAll<HTMLElement>(".design-select-menu [role='option']");
      options?.[active.value]?.focus();
    });
  }
}
function choose(option: DesignOption) {
  if (props.disabled || !option || option.disabled) return;
  if (props.multiple) {
    const next = isSelected(option)
      ? values.value.filter((v) => v !== option.value)
      : [...values.value, option.value];
    emit("update:modelValue", next);
    emit("change", next);
    return; // 多选保持打开，点外部/Esc 关闭
  }
  emit("update:modelValue", option.value);
  emit("change", option.value);
  close();
  root.value?.querySelector<HTMLElement>(".design-select-button")?.focus();
}
function move(delta: number) {
  if (!open.value) { toggle(); return; }
  let next = active.value;
  for (let i = 0; i < props.options.length; i++) {
    next = (next + delta + props.options.length) % props.options.length;
    if (!props.options[next].disabled) break;
  }
  active.value = next;
  nextTick(() => document.querySelectorAll<HTMLElement>(".design-select-menu [role='option']")[next]?.focus());
}
function keydown(event: KeyboardEvent) {
  if (event.key === "Tab") { close(); return; }
  if (event.key === "Escape" && open.value) { event.stopPropagation(); event.preventDefault(); close(); root.value?.querySelector<HTMLElement>(".design-select-button")?.focus(); }
  else if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
  else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
  else if ((event.key === "Enter" || event.key === " ") && open.value) {
    event.preventDefault();
    const focused = Array.from(document.querySelectorAll(".design-select-menu [role=option]")).indexOf(event.target as Element);
    choose(props.options[focused >= 0 ? focused : active.value]);
  }
}
document.addEventListener("click", onDocument);
const onScroll = () => { if (open.value) close(); };
document.addEventListener("scroll", onScroll, true);
onBeforeUnmount(() => { document.removeEventListener("click", onDocument); document.removeEventListener("scroll", onScroll, true); });
</script>
<template>
  <span ref="root" class="design-select" :class="{ open, disabled }" @keydown="keydown">
    <button
      type="button"
      class="design-select-button"
      :class="{ pill }"
      :style="pill && selected?.toneBg ? { background: selected.toneBg, color: selected.toneColor || '#242423' } : undefined"
      :aria-label="label"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :disabled="disabled"
      @click.stop="toggle"
    >
      <i v-if="pill && selected?.dot" class="dsDot" :style="{ background: selected.dot }" aria-hidden="true" />
      <span class="dsLabel">{{ display }}</span><ChevronDown />
    </button>
    <Teleport to="body"><span v-if="open" class="design-select-menu" role="listbox" :aria-label="label" :aria-multiselectable="multiple || undefined" @keydown="keydown" :style="{ left: menuPos.left + 'px', top: menuPos.top + 'px', minWidth: menuPos.minWidth + 'px' }">
      <button
        v-for="(option, i) in options"
        :key="String(option.value)"
        type="button"
        role="option" tabindex="-1"
        :aria-selected="isSelected(option)"
        :disabled="option.disabled"
        :class="{ selected: isSelected(option), active: i === active }"
        @mouseenter="active = i"
        @click.stop="choose(option)"
      >
        <i v-if="option.dot" class="dsDot" :style="{ background: option.dot }" aria-hidden="true" />
        <span class="design-select-copy"><b>{{ option.label }}</b><small v-if="option.hint">{{ option.hint }}</small></span>
        <Check v-if="isSelected(option)" />
      </button>
    </span></Teleport>
  </span>
</template>
<style scoped>
.design-select{position:relative;display:inline-flex;min-width:0}
.design-select-button{display:inline-flex;align-items:center;gap:7px;min-height:36px;padding:7px 10px;border:1px solid var(--ds-line,#deded9);border-radius:var(--ds-radius-control,9px);background:var(--ds-surface,#fff);color:var(--ds-ink,#242423);font-size:14px;font-weight:600;white-space:nowrap;max-width:100%}
.design-select-button:hover:not(:disabled){background:var(--ds-surface-hover,#f4f4f0)}
.design-select-button:disabled{background:#e3e3dc;color:#8f9189;opacity:1;cursor:not-allowed}
.design-select-button:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.design-select-button svg{width:15px;height:15px;color:#8a8d86;transition:transform var(--ds-motion,150ms) ease;flex:none}
.design-select.open .design-select-button svg{transform:rotate(180deg)}
.design-select-button.pill{min-height:30px;padding:5px 10px;border:none;border-radius:999px;font-size:12px;font-weight:600}
.design-select-button.pill svg{width:13px;height:13px;color:currentColor;opacity:.65}
.dsLabel{overflow:hidden;text-overflow:ellipsis}
.dsDot{width:8px;height:8px;border-radius:50%;flex:none;display:inline-block}
.design-select-menu{position:fixed;z-index:200;min-width:210px;max-width:min(320px,92vw);max-height:min(320px,70vh);overflow-y:auto;padding:5px;border:1px solid var(--ds-line,#deded9);border-radius:12px;background:rgba(255,255,255,.94);backdrop-filter:blur(14px);box-shadow:var(--ds-shadow-pop,0 12px 32px rgba(24,26,40,.14))}
.design-select-menu button{display:flex;align-items:center;gap:10px;width:100%;min-height:38px;padding:8px 10px;border:none;border-radius:8px;text-align:left;background:transparent;color:#242423;font-size:14px}
.design-select-menu button:hover:not(:disabled),.design-select-menu button.active:not(:disabled){background:#f0f3fd}
.design-select-menu button.selected{font-weight:700;color:#242423}
.design-select-menu button:disabled{background:transparent;color:#9a9d96;opacity:1;cursor:not-allowed}
.design-select-menu button:focus-visible{outline:2px solid #315bdb;outline-offset:-2px}
.design-select-copy{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
.design-select-copy b{font-weight:inherit;font-size:14px;color:inherit;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.design-select-copy small{color:#8a8d86;font-size:12px}
.design-select-menu svg{width:16px;height:16px;color:var(--ds-accent,#315bdb);flex:none}
@media(prefers-reduced-motion:reduce){.design-select-button svg{transition:none}}
</style>
