<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  Check,
  Copy,
  PanelRightOpen,
  Play,
  Square,
} from "lucide-vue-next";
import { MarkdownInline } from "./MarkdownInline";
import {
  buildPreviewDocument,
  canPreview,
  parseMarkdown,
  PREVIEW_HEIGHT_MESSAGE,
  type Align,
  type Block,
} from "./markdown";
import { copyText } from "./clipboard";
defineOptions({ name: "MarkdownView" });
const props = defineProps<{ source?: string; blocks?: Block[] }>();
const emit = defineEmits<{ openCode: [payload: { code: string; lang: string }] }>();
const blocks = computed(() => props.blocks ?? parseMarkdown(props.source || ""));
const openPreview = ref<Record<number, boolean>>({});
const root = ref<HTMLElement | null>(null);
const copied = ref<number | null>(null);
let timer: number | undefined;
function onPreviewHeight(event: MessageEvent) {
  const data = event.data as { type?: unknown; height?: unknown } | null;
  if (!data || data.type !== PREVIEW_HEIGHT_MESSAGE) return;
  const height = Number(data.height);
  if (!Number.isFinite(height)) return;
  const frames = root.value?.querySelectorAll<HTMLIFrameElement>(
    ".code-preview iframe",
  );
  if (!frames) return;
  const size = `${Math.max(140, Math.min(1600, Math.ceil(height)))}px`;
  for (const frame of frames)
    if (event.source === frame.contentWindow) frame.style.height = size;
}
onMounted(() => window.addEventListener("message", onPreviewHeight));
onBeforeUnmount(() => {
  window.removeEventListener("message", onPreviewHeight);
  if (timer) window.clearTimeout(timer);
});
async function copyCode(code: string, index: number) {
  const ok = await copyText(code);
  copied.value = ok ? index : null;
  if (timer) window.clearTimeout(timer);
  if (ok)
    timer = window.setTimeout(() => {
      if (copied.value === index) copied.value = null;
    }, 1500);
}
function togglePreview(index: number) {
  openPreview.value = { ...openPreview.value, [index]: !openPreview.value[index] };
}
function alignStyle(align: Align) {
  return align ? { textAlign: align } : {};
}
</script>
<template>
  <div ref="root" class="md">
    <template v-for="(b, i) in blocks" :key="i">
      <div
        v-if="b.type === 'heading'"
        class="md-heading"
        :class="'md-h' + b.level"
        role="heading"
        :aria-level="b.level"
      >
        <MarkdownInline :nodes="b.children" />
      </div>
      <p v-else-if="b.type === 'paragraph'" class="md-paragraph">
        <MarkdownInline :nodes="b.children" />
      </p>
      <hr v-else-if="b.type === 'hr'" class="md-hr" />
      <div v-else-if="b.type === 'quote'" class="md-quote">
        <MarkdownView :blocks="b.blocks" class="md-quote-inner" />
      </div>
      <div v-else-if="b.type === 'list'" class="md-list">
        <ol v-if="b.ordered" :start="b.start">
          <li
            v-for="(item, li) in b.items"
            :key="li"
            :class="{ 'md-task': item.checked !== undefined }"
          >
            <span v-if="item.checked !== undefined" class="md-check">{{
              item.checked ? "☑" : "☐"
            }}</span>
            <MarkdownInline :nodes="item.children" />
          </li>
        </ol>
        <ul v-else>
          <li
            v-for="(item, li) in b.items"
            :key="li"
            :class="{ 'md-task': item.checked !== undefined }"
          >
            <span v-if="item.checked !== undefined" class="md-check">{{
              item.checked ? "☑" : "☐"
            }}</span>
            <MarkdownInline :nodes="item.children" />
          </li>
        </ul>
      </div>
      <div v-else-if="b.type === 'table'" class="md-table-wrap">
        <table class="md-table">
          <thead>
            <tr>
              <th
                v-for="(cell, ci) in b.head"
                :key="ci"
                :style="alignStyle(b.aligns[ci] || null)"
              >
                <MarkdownInline :nodes="cell" />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, ri) in b.rows" :key="ri">
              <td
                v-for="(cell, ci) in row"
                :key="ci"
                :style="alignStyle(b.aligns[ci] || null)"
              >
                <MarkdownInline :nodes="cell" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div
        v-else-if="b.type === 'code'"
        class="md-codeblock"
        :class="{ 'preview-open': openPreview[i] }"
      >
        <div class="code-head">
          <span class="code-lang">{{ b.lang || "text" }}</span>
          <span class="grow" />
          <button
            type="button"
            class="code-action"
            title="复制代码"
            @click="copyCode(b.code, i)"
          >
            <component :is="copied === i ? Check : Copy" />{{
              copied === i ? "已复制" : "复制"
            }}
          </button>
          <button
            v-if="canPreview(b.lang)"
            type="button"
            class="code-action"
            :title="openPreview[i] ? '收起预览' : '临时渲染预览'"
            :aria-expanded="!!openPreview[i]"
            @click="togglePreview(i)"
          >
            <component :is="openPreview[i] ? Square : Play" />{{
              openPreview[i] ? "收起" : "预览"
            }}
          </button>
          <button
            type="button"
            class="code-action"
            title="在侧栏打开，可编辑并刷新预览"
            @click="emit('openCode', { code: b.code, lang: b.lang })"
          >
            <PanelRightOpen />侧栏
          </button>
        </div>
        <pre v-if="!openPreview[i]" class="code-body"><code>{{ b.code }}</code></pre>
        <div v-if="openPreview[i] && canPreview(b.lang)" class="code-preview">
          <iframe
            :title="`代码预览 ${b.lang}`"
            sandbox="allow-scripts"
            :srcdoc="buildPreviewDocument(b.lang, b.code)"
          />
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
.md {
  font-size: 14px;
  line-height: 1.8;
  overflow-wrap: anywhere;
  white-space: normal;
}
.md-paragraph {
  margin: 0 0 12px;
}
.md > :last-child {
  margin-bottom: 0;
}
.md-heading {
  font-weight: 650;
  line-height: 1.45;
  margin: 18px 0 8px;
  color: #1d1e20;
}
.md-h1 {
  font-size: 1.42em;
}
.md-h2 {
  font-size: 1.25em;
}
.md-h3 {
  font-size: 1.1em;
}
.md-h4,
.md-h5,
.md-h6 {
  font-size: 1em;
}
.md-inline :deep(strong) {
  font-weight: 650;
  color: #1d1e20;
}
.md-inline :deep(em) {
  font-style: italic;
}
.md-inline :deep(del) {
  opacity: 0.65;
}
.md-inline :deep(a) {
  color: #3f5bb0;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.md-inline :deep(.md-inline-code) {
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 0.9em;
  background: #f0f0ec;
  border: 1px solid #e5e5df;
  border-radius: 5px;
  padding: 1px 5px;
}
.md-hr {
  border: 0;
  border-top: 1px solid var(--line);
  margin: 16px 0;
}
.md-list {
  margin: 4px 0 12px;
}
.md-list ul,
.md-list ol {
  margin: 0;
  padding-left: 1.45em;
}
.md-list ul {
  list-style: disc;
}
.md-list ol {
  list-style: decimal;
}
.md-list li {
  margin: 2px 0;
  padding-left: 2px;
}
.md-list li::marker {
  color: #7c7e86;
}
.md-list li.md-task {
  list-style: none;
  margin-left: -1.3em;
  display: flex;
  align-items: flex-start;
  gap: 6px;
}
.md-check {
  flex: none;
  color: #465fa8;
}
.md-quote {
  border-left: 3px solid #d3d8e8;
  margin: 8px 0 12px;
  padding: 2px 0 2px 12px;
  color: #4d5260;
}
.md-quote-inner {
  font-size: inherit;
}
.md-table-wrap {
  overflow-x: auto;
  margin: 8px 0 14px;
  border: 1px solid var(--line);
  border-radius: 9px;
}
.md-table {
  border-collapse: collapse;
  width: 100%;
  font-size: 13px;
}
.md-table th,
.md-table td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}
.md-table th {
  background: #f7f7f4;
  font-weight: 600;
}
.md-table tr:last-child td {
  border-bottom: 0;
}
.md-codeblock {
  border: 1px solid #e2e2dc;
  border-radius: 10px;
  overflow: hidden;
  margin: 10px 0 14px;
  background: #fafaf8;
}
.code-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 8px 5px 12px;
  border-bottom: 1px solid #e8e8e3;
  background: #f3f3ef;
  min-height: 34px;
}
.code-lang {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  color: #6c6f78;
  text-transform: lowercase;
  letter-spacing: 0.2px;
}
.code-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  padding: 3px 7px;
  font-size: 11px;
  color: #555a66;
  border-radius: 5px;
}
.code-action:hover {
  background: #e6e6e0;
}
.code-action svg {
  width: 13px;
  height: 13px;
}
.code-body {
  margin: 0;
  padding: 12px 14px;
  background: #fafaf8;
  overflow-x: auto;
  max-height: 380px;
  overflow-y: auto;
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 12.5px;
  line-height: 1.65;
  color: #25272c;
  white-space: pre;
  tab-size: 2;
}
.code-body code {
  font: inherit;
}
.code-preview {
  border-top: 1px solid #e8e8e3;
  background: white;
  padding: 8px;
}
.md-codeblock.preview-open .code-preview {
  border-top: 0;
}
.code-preview iframe {
  display: block;
  width: 100%;
  height: 260px;
  border: 1px solid #ecece7;
  border-radius: 7px;
  background: white;
}
@media (max-width: 600px) {
  .code-preview iframe {
    height: 200px;
  }
  .code-action {
    padding: 3px 5px;
  }
}
</style>
