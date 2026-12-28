<script setup lang="ts">
/* 可选可写字段（第三批自定义表单，原型 custom-fields-2026-12-28 验收）。
   Google 设计技能逐项：gemini-frontend-design 浅色玻璃菜单/暖黄「我的」标记；
   DESIGN.md token 字号颜色全写死（14/13/12/11px，#242423/#5f625c/#315bdb/#925715）；
   Atmospheric Glass 菜单 backdrop blur；层级只留一个入口（输入框即菜单触发）；
   无障碍 combobox/listbox 语义、方向键/Enter/Esc、焦点环、触控行高≥36px；
   动效 180ms、reduced-motion 关闭。菜单 Teleport 固定定位防卡片裁剪并钳制视口。 */
import { computed, nextTick, onUnmounted, ref } from "vue";
import { ChevronDown } from "lucide-vue-next";
import { demo } from "../../api/client";
import {
  createMyOption,
  deleteMyOption,
  findMyOption,
  isCustomValue,
  loadFieldOptions,
  optionsFor,
  updateMyOption,
  type FieldOption,
} from "../../api/fieldOptions";
import { fieldPresets } from "../../service";

const props = withDefaults(
  defineProps<{
    fieldKey: string;
    label: string;
    modelValue: string;
    disabled?: boolean;
    placeholder?: string;
    /** chip：脚本面板/镜头卡胶囊形态；row：整行输入形态。 */
    variant?: "chip" | "row";
  }>(),
  { variant: "row" },
);
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

void loadFieldOptions();

const root = ref<HTMLElement>();
const inputEl = ref<HTMLInputElement>();
const open = ref(false);
const menuStyle = ref<Record<string, string>>({});
const highlight = ref(-1);
const dismissedFor = ref("");
const descDraft = ref("");
const saving = ref(false);
const error = ref("");
const editingId = ref("");
const editValue = ref("");
const editDesc = ref("");
const confirmDeleteId = ref("");

const presets = computed(() => fieldPresets[props.fieldKey] || []);
const mine = computed(() => optionsFor(props.fieldKey));
const value = computed(() => props.modelValue || "");
const isMineValue = computed(() => !!findMyOption(props.fieldKey, value.value.trim()));
const showSaveBar = computed(
  () => !props.disabled && isCustomValue(props.fieldKey, value.value) && dismissedFor.value !== value.value.trim(),
);
const flat = computed(() => [
  ...mine.value.map((o) => o.value),
  ...presets.value,
]);

function place() {
  const el = root.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const width = Math.max(r.width, 260);
  const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
  const below = window.innerHeight - r.bottom;
  const up = below < 300 && r.top > below;
  menuStyle.value = {
    left: left + "px",
    width: width + "px",
    ...(up
      ? { bottom: window.innerHeight - r.top + 6 + "px" }
      : { top: r.bottom + 6 + "px" }),
  };
}
function openMenu() {
  if (props.disabled) return;
  void loadFieldOptions();
  open.value = true;
  highlight.value = flat.value.indexOf(value.value.trim());
  nextTick(place);
}
function closeMenu() {
  open.value = false;
  editingId.value = "";
  confirmDeleteId.value = "";
}
function onFocus() {
  openMenu();
}
function onInput(e: Event) {
  error.value = "";
  emit("update:modelValue", (e.target as HTMLInputElement).value);
  if (!open.value) openMenu();
}
function pick(v: string) {
  emit("update:modelValue", v);
  closeMenu();
  inputEl.value?.focus();
}
function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    closeMenu();
    return;
  }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!open.value) openMenu();
    const n = flat.value.length;
    if (!n) return;
    highlight.value =
      e.key === "ArrowDown"
        ? (highlight.value + 1) % n
        : (highlight.value - 1 + n) % n;
  } else if (e.key === "Enter" && open.value && highlight.value >= 0 && flat.value[highlight.value]) {
    e.preventDefault();
    pick(flat.value[highlight.value]);
  }
}
function onDocPointer(e: PointerEvent) {
  if (!open.value) return;
  const t = e.target as HTMLElement;
  if (root.value?.contains(t) || t.closest(".comboMenu")) return;
  closeMenu();
}
function onScrollResize() {
  if (open.value) place();
}
document.addEventListener("pointerdown", onDocPointer, true);
window.addEventListener("resize", onScrollResize);
window.addEventListener("scroll", onScrollResize, true);
onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocPointer, true);
  window.removeEventListener("resize", onScrollResize);
  window.removeEventListener("scroll", onScrollResize, true);
});

async function saveMine() {
  if (saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    await createMyOption(props.fieldKey, value.value, descDraft.value);
    descDraft.value = "";
  } catch (e) {
    error.value = (e as Error).message || "存为我的选项失败";
  } finally {
    saving.value = false;
  }
}
function startEdit(o: FieldOption) {
  editingId.value = o.id;
  editValue.value = o.value;
  editDesc.value = o.description || "";
  confirmDeleteId.value = "";
}
async function saveEdit(o: FieldOption) {
  error.value = "";
  try {
    await updateMyOption(o.id, editValue.value, editDesc.value);
    // 当前镜头正用旧名时跟随改名，避免值与选项脱节。
    if (value.value.trim() === o.value) emit("update:modelValue", editValue.value.trim());
    editingId.value = "";
  } catch (e) {
    error.value = (e as Error).message || "修改我的选项失败";
  }
}
async function removeMine(o: FieldOption) {
  error.value = "";
  try {
    await deleteMyOption(o.id);
    confirmDeleteId.value = "";
    // 已填镜头保留原值：不改 modelValue。
  } catch (e) {
    error.value = (e as Error).message || "删除我的选项失败";
  }
}
</script>
<template>
  <span ref="root" class="comboField" :class="variant">
    <span class="comboBox" :class="{ mine: isMineValue }">
      <input
        ref="inputEl"
        :value="value"
        :disabled="disabled"
        :placeholder="placeholder || '点选，或直接写自己的…'"
        :aria-label="label + '（可选可写）'"
        role="combobox"
        :aria-expanded="open"
        aria-haspopup="listbox"
        @focus="onFocus"
        @click="openMenu"
        @input="onInput"
        @keydown="onKeydown"
      />
      <ChevronDown class="chev" :size="15" aria-hidden="true" />
    </span>
    <span v-if="showSaveBar" class="saveBar">
      <span class="saveText">「{{ value.trim() }}」是自写表达，存进我的选项后跨镜头、跨项目都能点选。</span>
      <input
        v-model="descDraft"
        class="descInput"
        :aria-label="label + '选项说明'"
        placeholder="给它一句说明，帮生成和助手读懂（可空）"
        @keydown.enter.prevent="saveMine"
      />
      <span class="saveOps">
        <button type="button" class="btnPrimary" :disabled="saving" @click="saveMine">
          {{ saving ? "保存中…" : "存为我的选项" }}
        </button>
        <button type="button" class="btnGhost" @click="dismissedFor = value.trim()">只用这一次</button>
      </span>
      <span v-if="error" class="comboError" role="alert">{{ error }}</span>
    </span>
    <Teleport to="body">
      <div v-if="open" class="comboMenu" role="listbox" :aria-label="label + '选项'" :style="menuStyle">
        <template v-if="mine.length">
          <h4>我的选项 · 跨项目复用</h4>
          <div
            v-for="(o, i) in mine"
            :key="o.id"
            class="opt"
            :class="{ hl: highlight === i, current: o.value === value.trim() }"
            role="option"
            :aria-selected="o.value === value.trim()"
          >
            <template v-if="editingId === o.id">
              <span class="editBox">
                <input v-model="editValue" aria-label="改选项名" @keydown.enter.prevent="saveEdit(o)" />
                <input v-model="editDesc" aria-label="改选项说明" placeholder="说明（可空）" @keydown.enter.prevent="saveEdit(o)" />
                <span class="ops always">
                  <button type="button" @click="saveEdit(o)">保存</button>
                  <button type="button" @click="editingId = ''">取消</button>
                </span>
              </span>
            </template>
            <template v-else>
              <button type="button" class="optMain" @click="pick(o.value)">
                <span class="optName">{{ o.value }}</span>
                <span class="optDesc">{{ o.description }}</span>
                <span class="tag mineTag">我的</span>
              </button>
              <span v-if="confirmDeleteId === o.id" class="ops always">
                <button type="button" class="danger" @click="removeMine(o)">确认删除</button>
                <button type="button" @click="confirmDeleteId = ''">取消</button>
              </span>
              <span v-else class="ops">
                <button type="button" :aria-label="'改我的选项 ' + o.value" @click="startEdit(o)">改</button>
                <button type="button" :aria-label="'删我的选项 ' + o.value" @click="confirmDeleteId = o.id">删</button>
              </span>
            </template>
          </div>
        </template>
        <template v-if="presets.length">
          <h4>系统预置</h4>
          <div
            v-for="(p, i) in presets"
            :key="p"
            class="opt"
            :class="{ hl: highlight === mine.length + i, current: p === value.trim() }"
            role="option"
            :aria-selected="p === value.trim()"
          >
            <button type="button" class="optMain" @click="pick(p)">
              <span class="optName">{{ p }}</span>
              <span class="optDesc"></span>
              <span class="tag">预置</span>
            </button>
          </div>
        </template>
        <h4 class="menuFoot">没有想要的？直接在框里打字写{{ demo ? "（演示模式：我的选项仅本次会话）" : "" }}</h4>
        <p v-if="error" class="comboError" role="alert">{{ error }}</p>
      </div>
    </Teleport>
  </span>
</template>
<style scoped>
.comboField { display: inline-flex; flex-direction: column; gap: 6px; min-width: 0; }
.comboField.row { display: flex; width: 100%; }
.comboField.row .comboBox { flex: 1; width: 100%; }
.comboField.row .comboBox input { flex: 1; }
.comboBox {
  position: relative; display: inline-flex; align-items: center; min-width: 0;
  border: 1px solid #d8deeb; border-radius: 12px; background: #ffffff;
  transition: border-color 180ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.comboBox:focus-within { border-color: #315bdb; box-shadow: 0 0 0 3px #edf2ff; }
.comboBox.mine { border-color: #f3dfba; background: #fff8ec; }
.comboBox input {
  width: 100%; min-width: 72px; padding: 9px 30px 9px 12px; border: 0; outline: none;
  background: transparent; font-size: 14px; line-height: 1.45; color: #242423;
}
.comboBox input::placeholder { color: #8a8f9c; font-size: 13px; }
.chev { position: absolute; right: 9px; color: #8a8f9c; pointer-events: none; flex: none; }
.comboField.chip .comboBox { border-radius: 999px; }
.comboField.chip .comboBox input { padding: 5px 26px 5px 12px; font-size: 13px; }
.saveBar {
  display: flex; flex-direction: column; gap: 7px; min-width: 240px; max-width: 340px;
  padding: 10px 12px; border: 1px solid #f3dfba; border-radius: 12px; background: #fff8ec;
  font-size: 13px; line-height: 1.5; color: #242423;
}
.saveText { font-size: 13px; color: #5f625c; }
.descInput {
  width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #e8d5ae;
  border-radius: 9px; background: #ffffff; font-size: 13px; color: #242423; outline: none;
}
.descInput:focus { border-color: #315bdb; box-shadow: 0 0 0 3px #edf2ff; }
.saveOps { display: flex; gap: 8px; flex-wrap: wrap; }
.btnPrimary {
  min-height: 36px; padding: 0 14px; border: 0; border-radius: 10px;
  background: #315bdb; color: #ffffff; font-size: 13px; font-weight: 600; cursor: pointer;
}
.btnPrimary:disabled { background: #e3e3dc; color: #8f9189; }
.btnGhost {
  min-height: 36px; padding: 0 14px; border: 1px solid #c9d6f5; border-radius: 10px;
  background: #ffffff; color: #315bdb; font-size: 13px; font-weight: 600; cursor: pointer;
}
.comboError { font-size: 12px; color: #b43b30; }
.comboMenu {
  position: fixed; z-index: 200; box-sizing: border-box; max-height: 320px; overflow: auto;
  padding: 6px; border: 1px solid #e3e7f0; border-radius: 14px;
  background: rgba(255, 255, 255, 0.97); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 14px 36px rgba(40, 55, 110, 0.16); color: #242423;
  font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.comboMenu h4 { margin: 8px 8px 4px; font-size: 11px; font-weight: 600; letter-spacing: 0.04em; color: #8a8f9c; }
.comboMenu .menuFoot { margin-bottom: 6px; font-weight: 500; letter-spacing: 0; }
.opt { display: flex; align-items: center; gap: 6px; min-height: 36px; padding: 2px 4px; border-radius: 9px; }
.opt:hover, .opt.hl { background: #edf2ff; }
.opt.current .optName { color: #315bdb; font-weight: 700; }
.optMain {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px;
  min-height: 36px; padding: 4px 6px; border: 0; background: transparent; cursor: pointer; text-align: left;
}
.optName { flex: none; font-size: 14px; color: #242423; white-space: nowrap; }
.optDesc {
  flex: 1; min-width: 0; font-size: 12px; color: #8a8f9c;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.tag { flex: none; padding: 1px 7px; border-radius: 999px; background: #f1f2f5; color: #5b6070; font-size: 11px; }
.mineTag { background: #fff2db; color: #925715; }
.ops { display: none; flex: none; gap: 4px; }
.opt:hover .ops, .ops.always { display: flex; }
.ops button {
  min-height: 28px; padding: 2px 8px; border: 1px solid #d8deeb; border-radius: 7px;
  background: #ffffff; color: #5b6070; font-size: 11px; cursor: pointer; white-space: nowrap;
}
.ops button.danger { border-color: #f0c4bf; color: #b43b30; }
.editBox { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 4px; }
.editBox input {
  width: 100%; box-sizing: border-box; padding: 7px 9px; border: 1px solid #d8deeb;
  border-radius: 8px; background: #ffffff; font-size: 13px; color: #242423; outline: none;
}
.editBox input:focus { border-color: #315bdb; box-shadow: 0 0 0 3px #edf2ff; }
.comboMenu button:focus-visible, .comboField button:focus-visible {
  outline: 2px solid #315bdb; outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .comboField *, .comboMenu * { transition: none !important; }
}
</style>
