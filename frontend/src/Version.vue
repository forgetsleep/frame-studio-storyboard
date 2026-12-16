<script setup lang="ts">
import { demo } from "./api/client";
import { versionCommand } from "./api/workspace";
import { src } from "./storage/media";

import { computed, ref } from "vue";
import { History, X, ChevronDown, RotateCcw, Check } from "lucide-vue-next";
import { fields, type Doc } from "./service";
import { useStudio } from "./store";
import { archive, versions, type Snapshot } from "./history";

const { doc, disabled } = defineProps<{ doc: Doc; disabled: boolean }>();
const emit = defineEmits(["restored"]);
const store = useStudio();
const dialog = ref<HTMLDialogElement>();
const history = ref<Snapshot[]>([]);
const selected = ref<Snapshot>();
const note = ref(""),
  error = ref(""),
  busy = ref(false);
const changes = computed(() => {
  const prev = selected.value?.data;
  if (!prev) return [];
  const rows: string[] = [];
  if (prev.name !== doc.name) rows.push("标题已修改");
  if (demo && JSON.stringify(prev.comments) !== JSON.stringify(doc.comments))
    rows.push("文档评论有修改");
  if (JSON.stringify(prev.timeline) !== JSON.stringify(doc.timeline))
    rows.push("播放设置有修改");
  if (prev.type === "脚本") {
    if (prev.body !== doc.body) rows.push("正文有修改");
    if (prev.visual !== doc.visual || prev.dual !== doc.dual)
      rows.push("视听栏有修改");
  } else {
    if (JSON.stringify(prev.tracks || []) !== JSON.stringify(doc.tracks || []))
      rows.push("音轨有修改");
    const oldIds = new Set(prev.shots.map((s) => s.id));
    for (const s of doc.shots)
      if (!oldIds.has(s.id)) rows.push("新增 · " + (s.title || "无标题镜头"));
    prev.shots.forEach((s, i) => {
      const j = doc.shots.findIndex((x) => x.id === s.id),
        now = doc.shots[j];
      const label = "镜头 " + (i + 1);
      if (!now) return rows.push(label + " · 已移除");
      const diff: string[] = prev.order
        .filter((k) => s[k] !== now[k])
        .map((k) => fields[k]);
      if (JSON.stringify(s.attachments) !== JSON.stringify(now.attachments))
        diff.push("关联素材");
      if (i !== j) diff.push("移至第 " + (j + 1) + " 镜");
      if (s.images[s.rev] !== now.images[now.rev]) diff.push("画面");
      if (demo && JSON.stringify(s.comments) !== JSON.stringify(now.comments))
        diff.push("评论");
      if (
        s.prompt !== now.prompt ||
        s.reference !== now.reference ||
        s.camera !== now.camera ||
        s.style !== now.style ||
        s.angle !== now.angle ||
        s.negative !== now.negative
      )
        diff.push("生成设置");
      if (diff.length) rows.push(label + " · " + diff.join("、"));
    });
  }
  return rows;
});
async function show() {
  selected.value = undefined;
  history.value = [];
  note.value = error.value = "";
  busy.value = true;
  dialog.value?.showModal();
  try {
    history.value = await versions(doc.id);
  } catch {
    error.value = !demo
      ? "无法读取服务器历史，请检查登录和网络。"
      : "无法读取本机历史，请检查浏览器存储权限。";
  } finally {
    busy.value = false;
  }
}
async function commit() {
  if (busy.value || disabled) return;
  busy.value = true;
  error.value = "";
  const old = selected.value?.data;
  const next = doc.version + 1;
  try {
    if (!demo) {
      const draft = await versionCommand(
        doc.id,
        note.value.trim() || "手动保存",
        old?.version,
      );
      Object.assign(doc, draft);
      if (old) emit("restored");
      dialog.value?.close();
      return;
    }
    const revision: Doc = old
      ? {
          ...JSON.parse(JSON.stringify(old)),
          parent: doc.parent,
          version: next,
          status: "草稿",
        }
      : { ...doc, version: next };
    await archive(
      doc,
      note.value.trim() || (old ? "恢复前自动保存" : "手动保存"),
      () => store.persistRevision(revision),
    );
    Object.assign(doc, revision);
    if (old) emit("restored");
    store.touch(
      doc,
      old ? "从 v" + old.version + " 恢复为 v" + next : "保存 v" + (next - 1),
    );
    dialog.value?.close();
  } catch (e) {
    error.value = !demo
      ? (e as Error).message
      : e instanceof DOMException && e.name === "ConstraintError"
        ? "该版本已由其他页面保存，请先备份未保存内容并刷新。"
        : "无法写入本机历史，请检查可用空间。当前文档保持原样。";
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <button class="version" :disabled="disabled" title="版本" @click="show">
    v{{ doc.version }} <ChevronDown />
  </button>
  <dialog
    ref="dialog"
    class="history-box"
    aria-label="版本历史"
    @cancel="busy && $event.preventDefault()"
    @keydown.stop
  >
    <div class="row heading">
      <History /><strong class="grow">版本历史</strong>
      <button title="关闭历史" :disabled="busy" @click="dialog?.close()">
        <X />
      </button>
    </div>
    <div class="history-body">
      <div class="revisions">
        <button
          :class="{ active: !selected }"
          @click="selected = undefined"
          :disabled="busy"
        >
          v{{ doc.version }} · 正在编辑
        </button>
        <button
          v-for="v in history"
          :key="v.data.version"
          :disabled="busy"
          :class="{ active: selected === v }"
          @click="selected = v"
        >
          <b>v{{ v.data.version }} · {{ v.note }}</b
          ><small>{{ new Date(v.at).toLocaleString("zh-CN") }}</small>
        </button>
      </div>
      <div class="summary">
        <strong>{{ (selected?.data || doc).name }}</strong>
        <template v-if="selected">
          <p>从 v{{ selected.data.version }} 至当前稿的主要变化</p>
          <div v-for="line in changes" class="delta">{{ line }}</div>
          <small v-if="!changes.length">对比字段无变化</small>
          <div v-if="selected.data.type === '脚本'" class="script-copy">
            {{
              [selected.data.visual, selected.data.body]
                .filter(Boolean)
                .join("\n") || "空白脚本"
            }}
          </div>
          <div
            v-for="(s, i) in selected.data.shots"
            :key="s.id"
            class="shot-copy"
          >
            <img v-if="s.images[s.rev]" :src="src(s.images[s.rev])" alt="" />
            <div>
              <b>{{ i + 1 }}　{{ s.title || "未命名" }} · {{ s.sec }}s</b>
              <div>{{ s.voice || s.desc }}</div>
            </div>
          </div>
        </template>
        <template v-else>
          <p>
            {{ doc.type }} ·
            {{
              doc.type === "脚本"
                ? doc.body.length + " 字"
                : doc.shots.length + " 个镜头"
            }}
            · {{ doc.status }}
          </p>
          <label
            >版本说明<input
              placeholder="例如：客户初审稿"
              v-model="note"
              maxlength="80"
          /></label>
          <p>
            保存当前内容与评论为 v{{ doc.version }}，继续编辑 v{{
              doc.version + 1
            }}。{{
              demo ? "历史仅保存在此浏览器的当前站点。" : "历史由服务器保存。"
            }}
          </p>
        </template>
      </div>
    </div>
    <div v-if="error" role="alert">{{ error }}</div>
    <div class="row actions">
      <small class="grow">{{
        selected
          ? "恢复前自动保存当前稿。内容与评论一并还原，状态回到草稿。"
          : history.length + " 份历史快照"
      }}</small>
      <button class="black" :disabled="busy || disabled" @click="commit">
        <RotateCcw v-if="selected" /><Check v-else />{{
          selected ? "恢复为 v" + (doc.version + 1) : "保存并创建新版"
        }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.history-box {
  width: min(710px, 94vw);
  padding: 0;
  color: #242423;
  border: 0;
  border-radius: 14px;
  box-shadow: 0 20px 80px #17171630;
  font-size: 13px;
  white-space: normal;
}
.history-box::backdrop {
  background: #1e201f59;
}
.heading,
.actions {
  padding: 13px 20px;
  flex-wrap: wrap;
}
.heading {
  font-size: 15px;
}
.actions small {
  flex: 1 1 160px;
}
.history-body {
  display: grid;
  grid-template-columns: 205px 1fr;
  border-block: 1px solid var(--line);
}
.revisions,
.summary {
  padding: 18px;
  overflow: auto;
  max-height: 52vh;
  overflow-wrap: anywhere;
}
.revisions {
  background: #fafaf8;
  padding: 10px;
}
.revisions button {
  width: 100%;
  display: grid;
  justify-content: start;
  text-align: left;
  white-space: normal;
  gap: 3px;
  padding: 10px;
}
.revisions button.active {
  background: #ebeae4;
}
.summary input {
  display: block;
  width: 100%;
  border: 1px solid #ccc;
  border-radius: 6px;
  margin-top: 6px;
  padding: 9px;
}
.summary p {
  color: #62625f;
}
.delta {
  padding: 3px 0;
}
.shot-copy,
.script-copy {
  border-top: 1px solid var(--line);
  padding: 10px 0;
  display: flex;
  gap: 10px;
  margin-top: 8px;
  white-space: pre-wrap;
}
.shot-copy img {
  width: 88px;
  height: 50px;
  object-fit: cover;
  border-radius: 4px;
}
[role="alert"] {
  color: #a42912;
  padding: 10px 20px;
}
@media (max-width: 600px) {
  .history-body {
    display: block;
  }
  .revisions {
    display: flex;
    max-height: 100px;
  }
  .revisions button {
    flex: none;
    width: 145px;
  }
  .summary {
    max-height: 40vh;
  }
}
</style>
