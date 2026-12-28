<script setup lang="ts">
import { compare } from "./comparison";
import VersionCompare from "./VersionCompare.vue";
import { demo } from "./api/client";
import { conflict, versionCommand } from "./api/workspace";
import { src } from "./storage/media";

import { user } from "./api/auth";
import { roster } from "./api/spaces";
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
const comparing = ref(false);
const name = ref(""),
  query = ref("");
function author(v: Snapshot) {
  return (
    v.authorName ||
    (v.authorId && v.authorId === user.value?.id
      ? user.value.displayName
      : roster.value.find((m) => m.id === v.authorId)?.displayName) ||
    "未记录"
  );
}
function label(v: Snapshot) {
  return v.name || v.note || "版本 " + v.data.version;
}
const filtered = computed(() =>
  history.value.filter((v) =>
    ["v" + v.data.version, label(v), author(v), v.note]
      .join(" ")
      .toLowerCase()
      .includes(query.value.trim().toLowerCase()),
  ),
);
const view = computed(() => selected.value?.data ?? doc);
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
    if (JSON.stringify(prev.directions) !== JSON.stringify(doc.directions)) rows.push("创作设定有修改");
    if (prev.body !== doc.body) rows.push("正文有修改");
    if (prev.visual !== doc.visual || prev.dual !== doc.dual)
      rows.push("视听栏有修改");
  } else {
    if (JSON.stringify(prev.quality) !== JSON.stringify(doc.quality)) rows.push("质量检查规则有修改");
    if (JSON.stringify(prev.columns) !== JSON.stringify(doc.columns)) rows.push("镜头表字段有修改");
    if (prev.sourceScriptId !== doc.sourceScriptId) rows.push("关联脚本有修改");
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
      if (JSON.stringify(s.directions) !== JSON.stringify(now.directions)) diff.push("创作设定");
      if (JSON.stringify(s.cells) !== JSON.stringify(now.cells)) diff.push("自定义字段");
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
const confirmation = ref<number>();
const receipt = ref("");
const rollback = computed(() => {
  const latest = history.value.find((v) => v.data.version === doc.version - 1);
  if (!latest?.restoredFrom || latest.backupVersion !== doc.version - 2) return;
  return history.value.find((v) => v.data.version === latest.backupVersion);
});
const impact = computed(() =>
  selected.value
    ? compare(doc, selected.value.data).filter((r) => r.kind !== "未变")
    : [],
);
function prepare(target?: Snapshot) {
  if (disabled || busy.value || !target) return;
  selected.value = target;
  error.value = "";
  confirmation.value = doc.version;
}
function cancel() {
  confirmation.value = undefined;
  error.value = "";
}
function escape(e: Event) {
  if (busy.value || confirmation.value !== undefined) e.preventDefault();
  if (!busy.value) cancel();
}
async function show() {
  cancel();
  receipt.value = "";
  comparing.value = false;
  selected.value = undefined;
  history.value = [];
  query.value = name.value = note.value = error.value = "";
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
  if (selected.value && confirmation.value !== doc.version) {
    error.value = "当前稿已经变化，请返回历史重新核对。";
    return;
  }
  busy.value = true;
  error.value = "";
  const old = selected.value?.data;
  const next = doc.version + 1;
  try {
    if (!demo) {
      const draft = await versionCommand(
        doc.id,
        note.value.trim(),
        old?.version,
        name.value.trim(),
      );
      Object.assign(doc, {entityLinks:undefined,syncState:undefined, sourceScriptId:undefined, directions:undefined, columns:undefined, quality:undefined}, draft);
      if (old) {
        emit("restored");
        cancel();
        receipt.value =
          "已从 v" +
          old.version +
          " 恢复到草稿 v" +
          draft.version +
          "，恢复前的内容保存在 v" +
          (next - 1) +
          "。";
        selected.value = undefined;
        name.value = note.value = query.value = "";
        history.value = [];
        try {
          history.value = await versions(doc.id);
        } catch {
          error.value = "恢复已完成，重新打开版本历史可查看备份。";
        }
      } else dialog.value?.close();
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
      old ? "恢复前自动保存" : note.value.trim(),
      () => store.persistRevision(revision),
      Date.now(),
      old ? "恢复前自动保存" : name.value.trim() || "版本 " + doc.version,
    );
    Object.assign(doc, {entityLinks:undefined,syncState:undefined, sourceScriptId:undefined, directions:undefined, columns:undefined, quality:undefined}, revision);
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
  <button class="version" title="版本" @click="show">
    v{{ doc.version }} · 版本 <ChevronDown />
  </button>
  <dialog
    ref="dialog"
    class="history-box"
    aria-label="版本历史"
    @cancel="escape"
    @keydown.stop
  >
    <div class="row heading">
      <History /><strong class="grow">版本历史</strong>
      <button
        v-if="history.length && confirmation === undefined"
        class="toggle-compare"
        @click="comparing = !comparing"
        :disabled="busy"
      >
        {{ comparing ? "返回历史" : "版本比较" }}
      </button>
      <button title="关闭历史" :disabled="busy" @click="dialog?.close()">
        <X />
      </button>
    </div>
    <VersionCompare
      v-if="comparing"
      :doc="doc"
      :history="history"
      :initial="selected?.data.version ?? history[0].data.version"
    />
    <section
      class="restore-check"
      v-if="confirmation !== undefined && selected"
    >
      <small>恢复确认 · {{ doc.name }}</small>
      <h2>恢复到 v{{ selected.data.version }} · {{ label(selected) }}？</h2>
      <p>
        先把当前稿保存为 v{{ confirmation }}，保留已有历史。{{
          demo
            ? "本机演示版将一并恢复快照中的评论。"
            : "评论单独保存，不随版本回滚。"
        }}
      </p>
      <ol>
        <li>v{{ confirmation }} · 恢复前自动备份</li>
        <li v-if="!demo">
          v{{ confirmation + 1 }} · 记录从 v{{
            selected.data.version
          }}
          恢复的内容
        </li>
        <li>v{{ confirmation + (demo ? 1 : 2) }} · 继续编辑，状态重置为草稿</li>
      </ol>
      <strong>内容变化 · {{ impact.length }} 项</strong>
      <p v-if="!impact.length">所比较的字段没有变化，确认后仍会创建新版本。</p>
      <div v-for="r in impact" :key="r.title" class="impact">
        {{ r.kind }} · {{ r.title
        }}<small>{{ r.values.map((v) => v.label).join("、") }}</small>
      </div>
    </section>
    <div
      v-if="
        !comparing &&
        confirmation === undefined &&
        !selected &&
        (receipt || rollback)
      "
      class="receipt"
      role="status"
    >
      <span>{{
        receipt ||
        "最近一次恢复前的内容保存在 v" + rollback?.data.version + "。"
      }}</span>
      <button
        v-if="rollback && !disabled"
        :disabled="busy"
        @click="prepare(rollback)"
      >
        撤回上次恢复
      </button>
    </div>
    <div v-show="!comparing && confirmation === undefined" class="history-body">
      <div class="revisions">
        <button
          :class="{ active: !selected }"
          @click="selected = undefined"
          :disabled="busy"
        >
          v{{ doc.version }} · 当前稿
        </button>
        <input
          v-if="history.length"
          type="search"
          aria-label="搜索历史版本"
          placeholder="搜索名称、说明或创建人"
          v-model="query"
        />
        <small v-if="busy">处理中…</small>
        <small v-else-if="!filtered.length">{{
          history.length ? "没有匹配的版本" : "还没有保存过版本"
        }}</small>
        <button
          v-for="v in filtered"
          :key="v.data.version"
          :disabled="busy"
          :class="{ active: selected === v }"
          @click="selected = v"
        >
          <b>v{{ v.data.version }} · {{ label(v) }}</b>
          <small
            >{{ author(v) }} ·
            {{ new Date(v.at).toLocaleString("zh-CN") }}</small
          >
        </button>
      </div>
      <section class="summary" :key="view.version">
        <div class="row">
          <strong class="grow">{{ view.name }}</strong
          ><span class="badge">{{
            selected
              ? "历史版本 · 只读"
              : disabled
                ? "当前稿 · 只读"
                : "正在编辑"
          }}</span>
        </div>
        <p>
          {{ view.type }} ·
          {{
            view.type === "脚本"
              ? view.body.length + " 字"
              : view.shots.length +
                " 个镜头 · " +
                Number(
                  view.shots.reduce((t, x) => t + Number(x.sec), 0).toFixed(2),
                ) +
                " 秒"
          }}
          · {{ view.status }}
        </p>
        <template v-if="selected">
          <h3>v{{ view.version }} · {{ label(selected) }}</h3>
          <small
            >{{ selected.imported ? "导入人" : "创建人" }}
            {{ author(selected) }}　{{
              new Date(selected.at).toLocaleString("zh-CN")
            }}</small
          >
          <p
            v-if="selected.note && selected.note !== label(selected)"
            class="notes"
          >
            {{ selected.note }}
          </p>
          <details>
            <summary>与当前稿的变化 · {{ changes.length }} 项</summary>
            <div v-for="line in changes" class="delta">{{ line }}</div>
            <small v-if="!changes.length">对比字段无变化</small>
          </details>
        </template>
        <template v-else-if="!disabled">
          <label
            >版本名称<input
              v-model="name"
              maxlength="80"
              :disabled="busy"
              :placeholder="'版本 ' + doc.version"
          /></label>
          <label
            >修改说明<textarea
              v-model="note"
              maxlength="1000"
              :disabled="busy"
              rows="3"
              placeholder="例如，调整开场节奏，补充产品特写"
            />
          </label>
          <p>
            保存为 v{{ doc.version }} 后，继续编辑 v{{ doc.version + 1 }}。{{
              demo ? "仅保存在当前浏览器。" : "评论独立保存，不随快照回滚。"
            }}
          </p>
        </template>
        <div v-if="view.type === '脚本'" class="script-copy">
          <div v-if="view.dual || view.visual">
            <b>画面</b>
            <p>{{ view.visual || "暂无画面" }}</p>
          </div>
          <div>
            <b>正文</b>
            <p>{{ view.body || "空白脚本" }}</p>
          </div>
        </div>
        <article v-for="(s, i) in view.shots" :key="s.id" class="shot-copy">
          <img
            v-if="s.images[s.rev]"
            :src="src(s.images[s.rev])"
            loading="lazy"
            :alt="'镜头 ' + (i + 1)"
          />
          <div v-else class="empty">暂无画面</div>
          <div>
            <b>{{ i + 1 }}　{{ s.title || "未命名" }} · {{ s.sec }} 秒</b>
            <template v-for="(title, k) in fields"
              ><div v-if="k !== 'title' && k !== 'sec' && s[k]">
                <small>{{ title }}　</small>{{ s[k] }}
              </div></template
            >
            <div v-if="s.angle"><small>机位　</small>{{ s.angle }}</div>
            <details v-if="s.prompt">
              <summary>画面提示词</summary>
              {{ s.prompt }}
            </details>
          </div>
        </article>
      </section>
    </div>
    <div v-if="error" role="alert">{{ error }}</div>
    <div v-if="confirmation !== undefined" class="row actions">
      <button :disabled="busy" @click="cancel">取消</button>
      <button
        class="black"
        :disabled="busy || (!demo && conflict) || disabled"
        @click="commit"
      >
        {{ busy ? "恢复中…" : "确认恢复" }}
      </button>
    </div>
    <div v-else v-show="!comparing" class="row actions">
      <small class="grow">{{
        selected && !disabled
          ? demo
            ? "恢复前自动保存当前稿。"
            : "恢复前会自动保存当前稿，评论保持不变。"
          : history.length + " 份历史快照"
      }}</small>
      <button
        v-if="!disabled"
        class="black"
        :disabled="busy"
        @click="selected ? prepare(selected) : commit()"
      >
        <RotateCcw v-if="selected" /><Check v-else />{{
          selected
            ? "从 v" + selected.data.version + " 恢复为新稿"
            : "保存并创建新版"
        }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.restore-check {
  padding: 20px 24px;
  overflow: auto;
  overflow-wrap: anywhere;
  line-height: 1.7;
  border-block: 1px solid var(--line);
}
.restore-check h2 {
  font-size: 19px;
  margin: 6px 0;
}
.restore-check ol {
  background: #f5f5f1;
  padding: 14px 32px;
  border-radius: 9px;
}
.impact {
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}
.impact small {
  display: block;
  color: #63655f;
}
.receipt {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  background: #ebf6ef;
  color: #265835;
}
.receipt button {
  font-weight: 600;
  text-decoration: underline;
}
.history-box {
  width: min(940px, 95vw);
  max-height: 92dvh;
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
.history-box[open] {
  display: flex;
  flex-direction: column;
}
.heading,
.actions {
  padding: 14px 20px;
  flex-wrap: wrap;
}
.toggle-compare {
  background: #edeef0;
  padding: 8px 12px;
  border-radius: 7px;
  font-size: 13px;
}
.heading {
  font-size: 16px;
}
.actions small {
  flex: 1 1 160px;
}
.history-body {
  display: grid;
  grid-template-columns: 245px minmax(0, 1fr);
  border-block: 1px solid var(--line);
  height: 64dvh;
  min-height: 0;
}
.revisions,
.summary {
  overflow: auto;
  overflow-wrap: anywhere;
  min-height: 0;
}
.revisions {
  background: #f8f8f5;
  padding: 12px;
}
.revisions button {
  display: grid;
  width: 100%;
  text-align: left;
  justify-content: start;
  gap: 5px;
  white-space: normal;
  padding: 12px;
  margin-bottom: 4px;
  border-radius: 8px;
}
.revisions button.active {
  background: #e7e8e2;
  font-weight: 600;
}
.revisions small,
.summary small {
  color: #696b66;
}
.summary {
  padding: 20px;
}
.summary label {
  display: block;
  font-weight: 600;
  margin: 15px 0;
}
.history-box input,
.summary textarea {
  display: block;
  width: 100%;
  border: 1px solid #deded9;
  background: white;
  border-radius: 7px;
  padding: 10px;
  margin: 6px 0 14px;
  font-weight: 400;
}
.summary textarea {
  resize: vertical;
}
.badge {
  padding: 4px 8px;
  font-size: 12px;
  background: #f1f2ed;
  border-radius: 7px;
}
.summary p {
  color: #63655f;
  white-space: pre-wrap;
}
.summary summary {
  cursor: pointer;
  color: #456086;
  padding: 6px 0;
}
.shot-copy,
.script-copy {
  border-top: 1px solid var(--line);
  padding: 14px 0;
  display: flex;
  gap: 14px;
  margin-top: 10px;
  white-space: pre-wrap;
  line-height: 1.8;
}
.shot-copy small {
  display: inline;
  color: #676861;
}
.shot-copy > div {
  min-width: 0;
  overflow-wrap: anywhere;
}
.shot-copy img,
.empty {
  flex: none;
  width: 38%;
  aspect-ratio: 16/9;
  object-fit: contain;
  align-self: flex-start;
  border-radius: 7px;
  background: #f4f4f0;
}
.empty {
  display: grid;
  place-items: center;
  color: #85857e;
}
.script-copy > div {
  flex: 1;
  min-width: 0;
}
[role="alert"] {
  color: #a42912;
  padding: 8px 16px;
}
@media (max-width: 650px) {
  .history-body {
    display: flex;
    flex-direction: column;
    height: 68dvh;
  }
  .revisions {
    max-height: 21dvh;
    flex: none;
    padding: 7px;
  }
  .revisions button {
    padding: 7px;
  }
  .summary {
    padding: 12px;
  }
  .shot-copy {
    flex-direction: column;
  }
  .shot-copy img,
  .empty {
    width: 100%;
    max-height: 170px;
  }
  .heading,
  .actions {
    padding: 9px 12px;
  }
}
</style>
