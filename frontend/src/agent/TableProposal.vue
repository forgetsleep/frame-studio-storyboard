<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { saveChatsNow } from "./sessions";
import { useStudio } from "../store";
import { flush, pending, failed } from "../api/workspace";
import type { Doc } from "../service";
import type { Connection } from "./connections";
import {
  applyPlan,
  prepareBatches,
  finishTable,
  targetFor,
  stampTarget,
  restoreTarget,
  tableSignature,
  type PendingTable,
  type TableJob,
  type Plan,
} from "./tablePlan";
import CellInput from "../components/storyboard/CellInput.vue";
const props = defineProps<{
  docs: Doc[];
  writable: string[];
  blocked: boolean;
  busy: boolean;
  previous?: string;
  hide?: boolean;
}>();
const emit = defineEmits<{
  result: [message: string, id: string];
  saving: [active: boolean];
}>();
const store = useStudio(),
  modal = ref<HTMLDialogElement>(),
  error = ref(""),
  saving = ref(false);
const draft = defineModel<PendingTable>();
// Inserting a new board makes it ineligible as a fresh target. Keep the
// reviewed plan visible until the workspace write actually finishes.
const applying = shallowRef<Plan>();
const plan = computed<Plan | undefined>(() => {
  if (applying.value) return applying.value;
  const saved = draft.value;
  if (!saved) return;
  const target = restoreTarget(saved, props.docs);
  if (target)
    return {
      target,
      fields: saved.fields,
      locked: saved.locked,
      signature: tableSignature(target),
    };
});
async function verify(proposal: Plan) {
  if (
    (await stampTarget(proposal.target)) !== draft.value?.stamp ||
    proposal.signature !== tableSignature(proposal.target)
  )
    throw Error("脚本或分镜已变化，请取消旧方案后重新生成。");
  guard(proposal.target);
}
const selected = computed(
  () => plan.value?.fields.filter((f) => f.checked) ?? [],
);
const additions = computed(() => selected.value.filter((f) => f.added).length);
const count = computed(() =>
  selected.value.reduce(
    (n, f) => n + f.entries.filter((e) => e.checked).length,
    0,
  ),
);
function guard(t: Plan["target"]) {
  const { board, script, fresh } = t;
  const p = store.d.projects.find((p) => p.id === board.parent);
  if (
    !p ||
    !props.writable.includes(board.parent) ||
    props.blocked ||
    board.status === "已完成" ||
    (!fresh && !props.docs.includes(board)) ||
    (script && !props.docs.includes(script)) ||
    (fresh && props.docs.some((d) => d.sourceScriptId === script?.id))
  )
    throw Error("请检查工作范围的写入权限、文档状态和待确认任务，再重新生成。");
  return p;
}
async function prepare(
  connection: Connection,
  prompt: string,
  source: Doc | undefined,
  signal: AbortSignal,
  spec: Record<string, unknown>,
  saved?: TableJob,
) {
  const current = plan.value;
  const prior = draft.value;
  if (prior && !current)
    throw Error("原文档不可用，请恢复工作范围或取消旧方案。");
  if (current) {
    if (
      source &&
      source !== current.target.board &&
      source !== current.target.script
    )
      throw Error("请先处理当前方案，再切换文档。");
    await verify(current);
  }
  const target = saved
    ? restoreTarget(saved, props.docs)
    : (current?.target ?? targetFor(props.docs, source, props.previous));
  if (!target) throw Error("请恢复原文档的访问权限后继续。");
  if (
    saved &&
    prior &&
    (prior.stamp !== saved.stamp || prior.boardId !== saved.boardId)
  )
    throw Error("原预览已变更，请取消后重试。");
  guard(target);
  return prepareBatches(target, connection, prompt, signal, spec, prior, saved);
}
async function review(saved: TableJob) {
  const target = restoreTarget(saved, props.docs);
  if (!target) throw Error("目标文档不可用，请检查权限。");
  const stamp = await stampTarget(target);
  guard(target);
  if (saved.stamp !== stamp) throw Error("文档已变化，请取消任务并重新生成。");
  if (
    draft.value &&
    (draft.value.stamp !== saved.stamp || draft.value.boardId !== saved.boardId)
  )
    throw Error("待确认方案已变化，请先核对原方案。");
  const next = finishTable(target, saved, draft.value);
  if (next.signature !== tableSignature(target))
    throw Error("文档已变化，请重试");
  draft.value = {
    boardId: target.board.id,
    scriptId: target.script?.id,
    freshBoard: target.fresh ? target.board : undefined,
    stamp,
    fields: next.fields,
    locked: next.locked,
  };
  error.value = "";
  modal.value?.showModal();
  return (
    "已生成「" +
    target.board.name +
    "」的表格预览，涉及" +
    next.fields.map((f) => f.column.name).join("、") +
    "。请核对后确认，尚未修改项目。"
  );
}
defineExpose({ prepare, review });
function defer() {
  modal.value?.close();
  void saveChatsNow();
}
function finish(msg: string, id = "") {
  modal.value?.close();
  draft.value = undefined;
  error.value = "";
  emit("result", msg, id);
}
async function apply() {
  const proposal = plan.value;
  if (!proposal || saving.value || props.busy) return;
  let changed = false;
  try {
    if (pending.value || failed.value)
      throw Error("工作空间尚未保存，请先处理保存状态。");
    const project = guard(proposal.target);
    const { board, fresh } = proposal.target;
    applying.value = proposal;
    saving.value = true;
    emit("saving", true);
    const msg =
      (fresh ? "新建分镜，" : "") +
      "新增 " +
      additions.value +
      " 列，填写 " +
      count.value +
      " 格";
    await verify(proposal);
    applyPlan(proposal, project);
    changed = true;
    if (fresh) store.d.docs.unshift(board);
    store.touch(board, "对话确认 · " + msg);
    await flush(store.d);
    finish("已保存「" + board.name + "」：" + msg + "。", board.id);
  } catch (e) {
    if (changed)
      finish(
        "表格已在本地修改，服务器未确认保存，请检查工作空间保存状态并重试。",
      );
    else error.value = (e as Error).message;
  } finally {
    applying.value = undefined;
    saving.value = false;
    emit("saving", false);
  }
}
</script>
<template>
  <button v-if="plan && !hide" class="proposal" @click="modal?.showModal()">
    核对分镜表 · {{ plan.target.board.name }}
  </button>
  <button
    v-else-if="draft && !hide"
    :disabled="busy"
    @click="finish('已取消失效的表格预览。')"
  >
    原文档不可用 · 取消待确认方案
  </button>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="tableProposal"
      aria-label="分镜表修改预览"
      @cancel.prevent="!saving && defer()"
      @keydown.stop
    >
      <template v-if="plan">
        <header>
          <div>
            <strong>分镜表修改预览</strong>
            <p>
              {{ plan.target.fresh ? "将按脚本段落新建" : "更新已有分镜" }} ·
              {{ plan.target.board.name }} ·
              {{ plan.target.board.shots.length }} 镜
            </p>
          </div>
          <button :disabled="saving" @click="defer">返回对话继续调整</button>
        </header>
        <p>
          来源脚本 ·
          {{ plan.target.script?.name || "未关联，使用当前分镜" }}　跳过
          {{ plan.locked }} 个锁定镜头。已有值默认保留，勾选后才会覆盖。
        </p>
        <fieldset :disabled="saving || busy || blocked">
          <section v-for="f in plan.fields" :key="f.column.id">
            <label class="head"
              ><input type="checkbox" v-model="f.checked" />{{ f.column.name }}
              <small
                >{{ f.added ? "新增" : "已有" }} · {{ f.column.kind }}
                {{ f.column.options?.join(" / ") }}</small
              ></label
            >
            <template v-if="f.checked">
              <div class="line hint" v-if="f.entries.length">
                <span>镜号与内容</span><span>原值</span
                ><span>建议值 · 可编辑</span>
              </div>
              <div class="line" v-for="e in f.entries" :key="e.id">
                <label
                  ><input
                    type="checkbox"
                    v-model="e.checked"
                    :aria-label="f.column.name + ' 镜 ' + e.no"
                  />镜 {{ e.no }}　{{ e.label }}</label
                >
                <span>{{ e.before || "—" }}</span>
                <CellInput
                  :column="f.column"
                  :value="e.value"
                  :disabled="!e.checked"
                  @edit="e.value = $event"
                />
              </div>
            </template>
          </section>
        </fieldset>
        <footer>
          <span role="alert" v-if="error">{{ error }}</span
          ><span>新增 {{ additions }} 列 · 填写 {{ count }} 格</span>
          <button
            :disabled="saving || busy"
            @click="finish('已取消表格预览，项目未修改。')"
          >
            取消修改
          </button>
          <button
            class="black"
            :disabled="saving || busy || blocked || (!additions && !count)"
            @click="apply"
          >
            {{ saving ? "正在保存…" : "确认并保存" }}
          </button>
        </footer>
      </template>
    </dialog></Teleport
  >
</template>
<style scoped>
.tableProposal {
  width: min(900px, 94vw);
  max-height: 86dvh;
  overflow: auto;
  background: #fafbf9;
  color: #24392e;
  border: 0;
  border-radius: 16px;
  padding: 0 20px;
  font-size: 14px;
}
.tableProposal::backdrop {
  background: #10231f77;
}
header,
footer {
  display: flex;
  gap: 12px;
  align-items: center;
  background: #fafbf9;
  position: sticky;
  z-index: 1;
  padding: 16px 0;
  flex-wrap: wrap;
}
header {
  top: 0;
  justify-content: space-between;
  border-bottom: 1px solid #dedfdc;
  font-size: 17px;
}
p {
  font-size: 13px;
  line-height: 1.6;
  margin: 5px 0;
  color: #537063;
}
fieldset {
  border: 0;
  min-width: 0;
  margin: 0;
  padding: 0;
}
section {
  margin: 14px 0;
  border: 1px solid #dce4df;
  border-radius: 9px;
  overflow: hidden;
  background: white;
}
.head {
  display: block;
  background: #e8f2ea;
  padding: 12px;
  font-weight: 600;
}
small {
  margin-left: 10px;
  color: #466758;
  font-weight: 400;
}
.line {
  display: grid;
  grid-template-columns: 1.1fr 0.65fr 1.3fr;
  gap: 12px;
  padding: 10px;
  align-items: center;
  border-top: 1px solid #edf1ed;
  overflow-wrap: anywhere;
}
.hint {
  font-size: 12px;
  color: #65766a;
}
.line :deep(input:not([type="checkbox"])),
.line :deep(textarea),
.line :deep(select) {
  width: 100%;
  min-width: 0;
  padding: 8px;
  border: 1px solid #cedad2;
  border-radius: 6px;
  box-sizing: border-box;
}
footer {
  bottom: 0;
  justify-content: flex-end;
  border-top: 1px solid #dedfdc;
}
[role="alert"] {
  color: #a23924;
  margin-right: auto;
}
</style>
