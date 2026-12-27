<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { Check, ChevronDown } from "lucide-vue-next";

export type DesignOption = {
  value: string | number;
  label: string;
  hint?: string;
  disabled?: boolean;
};
const props = withDefaults(defineProps<{
  modelValue: string | number;
  options: DesignOption[];
  label: string;
  disabled?: boolean;
  align?: "left" | "right";
  placeholder?: string;
}>(), { disabled: false, align: "left" });
const emit = defineEmits<{ "update:modelValue": [value: string | number]; change: [value: string | number] }>();
const open = ref(false);
const root = ref<HTMLElement>();
const active = ref(0);
const selected = computed(() => props.options.find((o) => o.value === props.modelValue) || props.options[0]);
function close() { open.value = false; }
function onDocument(event: MouseEvent) {
  if (!root.value?.contains(event.target as Node)) close();
}
function toggle() {
  if (props.disabled) return;
  open.value = !open.value;
  if (open.value) {
    active.value = Math.max(0, props.options.findIndex((o) => o.value === props.modelValue));
    nextTick(() => {
      const options = root.value?.querySelectorAll<HTMLElement>("[role='option']")
      options?.[active.value]?.focus()
    });
  }
}
function choose(option: DesignOption) {
  if (props.disabled || !option || option.disabled) return;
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
  nextTick(() => root.value?.querySelectorAll<HTMLElement>("[role='option']")[next]?.focus());
}
function keydown(event: KeyboardEvent) {
  if (event.key === "Tab") { close(); return; }
  if (event.key === "Escape" && open.value) { event.stopPropagation(); event.preventDefault(); close(); root.value?.querySelector<HTMLElement>(".design-select-button")?.focus(); }
  else if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
  else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
  else if ((event.key === "Enter" || event.key === " ") && open.value) {
    event.preventDefault();
    const focused = Array.from(root.value?.querySelectorAll("[role=option]") ?? []).indexOf(event.target as Element);
    choose(props.options[focused >= 0 ? focused : active.value]);
  }
}
document.addEventListener("click", onDocument);
onBeforeUnmount(() => document.removeEventListener("click", onDocument));
</script>
<template>
  <span ref="root" class="design-select" :class="{ open, disabled }" @keydown="keydown">
    <button
      type="button"
      class="design-select-button"
      :aria-label="label"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :disabled="disabled"
      @click="toggle"
    >
      <span>{{ placeholder && modelValue === "" ? placeholder : selected?.label }}</span><ChevronDown />
    </button>
    <span v-if="open" class="design-select-menu" :class="{ right: align === 'right' }" role="listbox" :aria-label="label">
      <button
        v-for="(option, i) in options"
        :key="String(option.value)"
        type="button"
        role="option" tabindex="-1"
        :aria-selected="option.value === modelValue"
        :disabled="option.disabled"
        :class="{ selected: option.value === modelValue, active: i === active }"
        @mouseenter="active = i"
        @click="choose(option)"
      >
        <span class="design-select-copy"><b>{{ option.label }}</b><small v-if="option.hint">{{ option.hint }}</small></span>
        <Check v-if="option.value === modelValue" />
      </button>
    </span>
  </span>
</template>
<style scoped>
.design-select{position:relative;display:inline-flex;min-width:0}
.design-select-button{display:inline-flex;align-items:center;gap:7px;min-height:36px;padding:7px 10px;border:1px solid var(--ds-line,#deded9);border-radius:var(--ds-radius-control,9px);background:var(--ds-surface,#fff);color:var(--ds-ink,#242423);font-weight:600;white-space:nowrap}
.design-select-button:hover:not(:disabled){background:var(--ds-surface-hover,#f4f4f0)}
.design-select-button:disabled{background:#e3e3dc;color:#8f9189;opacity:1}
.design-select-button svg{width:15px;height:15px;color:#8a8d86;transition:transform var(--ds-motion,150ms) ease}
.design-select.open .design-select-button svg{transform:rotate(180deg)}
.design-select-menu{position:absolute;left:0;top:calc(100% + 6px);z-index:90;min-width:210px;max-width:min(320px,92vw);padding:5px;border:1px solid var(--ds-line,#deded9);border-radius:12px;background:#fff;box-shadow:var(--ds-shadow-pop,0 12px 32px rgba(24,26,40,.14))}
.design-select-menu.right{left:auto;right:0}
.design-select-menu button{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border-radius:8px;text-align:left;background:#fff}
.design-select-menu button:hover:not(:disabled),.design-select-menu button.active:not(:disabled){background:#f4f4f0}
.design-select-menu button.selected{font-weight:700}
.design-select-menu button:disabled{background:#f4f4f0;color:#9a9d96;opacity:1}
.design-select-copy{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
.design-select-copy b{font-weight:inherit}
.design-select-copy small{color:#8a8d86;font-size:12px}
.design-select-menu svg{width:16px;height:16px;color:var(--ds-accent,#315bdb)}
@media(prefers-reduced-motion:reduce){.design-select-button svg{transition:none}}
</style>
