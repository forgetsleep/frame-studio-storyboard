<script setup lang="ts">
import { computed, ref, onUnmounted, watch } from "vue";
import type { Doc, Column, Shot } from "../../service";
import { useStudio } from "../../store";
import {
  cell,
  createColumn,
  kinds,
  normalize,
  parseRows,
  putCell,
} from "../../services/columns";
import { sourceScript, effectiveDirections } from "../../services/directions";
import { options, request } from "../../services/ai";
import { status as saveStatus, failed } from "../../api/workspace";
import { api, demo } from "../../api/client";
import {
  endpoint,
  modelsOf,
  runModelTurn,
  type Catalog,
  type Connection,
} from "../../agent/connections";
import CellInput from "./CellInput.vue";
const { doc, chosen } = defineProps<{ doc: Doc; chosen: string[] }>();
const emit = defineEmits<{ save: []; open: [] }>();
const store = useStudio(),
  dialog = ref<HTMLDialogElement>();
const script = computed(() => sourceScript(doc, store.d.docs));
const columns = computed(() => doc.columns ?? []);
const available = computed(
  () =>
    script.value?.directions?.filter(
      (f) => !columns.value.some((c) => c.directionId === f.id),
    ) ?? [],
);
const tab = ref("管理字段"),
  name = ref(""),
  kind = ref<Column["kind"]>("文本"),
  choices = ref("");
const editing = ref<Column>();
const target = ref(""),
  all = ref(false),
  overwrite = ref(false),
  manual = ref(""),
  action = ref("填写");
const col = computed(() => columns.value.find((c) => c.id === target.value));
const error = ref(""),
  busy = ref(false),
  goal = ref(""),
  proposals = ref<Column[]>([]);
const models = ref<Connection[]>([]),
  modelIndex = ref(-1),
  local = ref(options.model);
let controller: AbortController | undefined;
type Row = {
  s: Shot;
  no: number;
  before: string;
  after: string | null | undefined;
  checked: boolean;
};
const preview = ref<Row[]>([]);
const selected = computed(() => preview.value.filter((r) => r.checked));
const range = computed(() =>
  doc.shots
    .map((s, i) => ({ s, no: i + 1 }))
    .filter(({ s }) => all.value || chosen.includes(s.id)),
);
const eligible = computed(() =>
  range.value.filter(({ s }) => {
    const c = col.value;
    if (!c || s.locked) return false;
    if (
      c.directionId &&
      !script.value?.directions?.some((f) => f.id === c.directionId)
    )
      return false;
    return (
      action.value !== "填写" ||
      overwrite.value ||
      (!cell(s, c, script.value).trim() &&
        !(c.directionId && s.directions?.[c.directionId] !== undefined))
    );
  }),
);
watch([target, action], () => {
  manual.value = "";
  preview.value = [];
  error.value = "";
});
watch(target, () => {
  action.value = "填写";
  overwrite.value = false;
});
watch([all, overwrite, tab, manual], () => {
  preview.value = [];
  error.value = "";
});
async function open(view: string) {
  emit("open");
  tab.value = view;
  all.value = !chosen.length;
  overwrite.value = false;
  preview.value = [];
  error.value = "";
  target.value = col.value?.id ?? columns.value[0]?.id ?? "";
  dialog.value?.showModal();
  if (!demo && !models.value.length) {
    try {
      const catalog = await api<Catalog>(endpoint);
      models.value = catalog.connections
        .filter((c) => c.enabled)
        .flatMap((c) => modelsOf(c).map((model) => ({ ...c, model })));
    } catch {
      error.value = "未能读取对话连接，仍可手动编辑或使用 Ollama";
    }
  }
}
function commit(msg: string, apply: () => void) {
  emit("save");
  apply();
  store.touch(doc, msg);
  error.value = "";
  preview.value = [];
}
function add(data: Partial<Column>) {
  try {
    const c = createColumn(doc, data, script.value);
    commit("添加镜头表字段", () => {
      (doc.columns ??= []).push(c);
    });
    target.value = c.id;
    if (!editing.value) name.value = choices.value = "";
    proposals.value = proposals.value.filter((p) => p.name !== c.name);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function move(i: number, j: number) {
  commit("调整列顺序", () => {
    const a = columns.value;
    a.splice(j, 0, ...a.splice(i, 1));
  });
}
function editColumn(c?: Column) {
  editing.value = c;
  name.value = c?.name ?? "";
  choices.value = c?.options?.join("，") ?? "";
  kind.value = c?.kind ?? "文本";
  error.value = "";
  dialog.value?.scrollTo(0, 0);
}
function saveColumn() {
  const c = editing.value;
  const data = {
    name: name.value,
    kind: kind.value,
    options: choices.value.split(/[,，、]/),
  };
  if (!c) return add(data);
  try {
    const next = createColumn(
      { ...doc, columns: columns.value.filter((x) => x.id !== c.id) },
      data,
    );
    if (!c.directionId) {
      for (const [i, s] of doc.shots.entries()) {
        try {
          normalize(next, cell(s, c));
        } catch {
          throw Error(
            "第 " + (i + 1) + " 镜的值与新类型或选项不兼容，请先调整该值。",
          );
        }
      }
    }
    commit("编辑镜头表字段", () => {
      c.name = next.name;
      c.kind = next.kind;
      c.options = next.options;
    });
    editColumn();
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function remove(c: Column) {
  if (
    !confirm(
      c.directionId
        ? "仅移除关联列，保留脚本设定和单镜修改。"
        : "删除「" + c.name + "」及本列所有值？可在镜头表撤销。",
    )
  )
    return;
  commit("移除镜头表字段", () => {
    doc.columns = columns.value.filter((x) => x.id !== c.id);
    if (!c.directionId) for (const s of doc.shots) putCell(s, c, undefined);
  });
  target.value = columns.value[0]?.id ?? "";
  if (editing.value === c) editColumn();
}
function stage(values: (string | null | undefined)[]) {
  const c = col.value!;
  preview.value = eligible.value.map(({ s, no }, i) => ({
    s,
    no,
    before: cell(s, c, script.value),
    after: values[i],
    checked: true,
  }));
}
function plan() {
  try {
    error.value = "";
    const v =
      action.value === "停用"
        ? null
        : action.value === "填写"
          ? normalize(col.value!, manual.value)
          : undefined;
    if (v === "") throw Error("请先填写内容，清空请使用清空操作");
    stage(eligible.value.map(() => v));
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function apply() {
  const c = col.value;
  if (!c || !selected.value.length) return;
  if (
    selected.value.some(
      (r) =>
        r.s.locked ||
        doc.shots[r.no - 1] !== r.s ||
        cell(r.s, c, script.value) !== r.before,
    )
  ) {
    error.value = "镜头已变化，请重新预览";
    preview.value = [];
    return;
  }
  commit("批量更新 " + c.name + " · " + selected.value.length + " 镜", () => {
    for (const r of selected.value) putCell(r.s, c, r.after);
  });
  dialog.value?.close();
}
function close() {
  editColumn();
  controller?.abort();
  preview.value = [];
  proposals.value = [];
}
onUnmounted(close);
async function ai(design: boolean) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  preview.value = [];
  proposals.value = [];
  const ctrl = (controller = new AbortController());
  try {
    const c = col.value;
    const items = design ? range.value.slice(0, 12) : eligible.value;
    const data = {
      goal: goal.value,
      script: effectiveDirections(script.value ?? doc),
      columns: columns.value,
      target: design ? undefined : c,
      shots: items.map(({ s, no }) => ({
        id: s.id,
        no,
        title: s.title,
        desc: s.desc,
        voice: s.voice,
        dialogue: s.dialogue,
        size: s.size,
        camera: s.camera,
        sec: s.sec,
        settings: effectiveDirections(script.value ?? doc, s),
        cells: columns.value.map((x) => ({
          name: x.name,
          value: cell(s, x, script.value),
        })),
      })),
    };
    const system = design
      ? '根据用户要求和题材决定字段数量，设计不重复的可选分镜字段，避开已有列。仅返回JSON {"fields":[{"name":"拍摄难度","kind":"单选","options":["低","中","高"]}]}。kind仅限' +
        kinds.join("、") +
        "。单选至少两项。"
      : '根据脚本与每镜内容逐镜填写target列。仅返回JSON {"rows":[{"id":"原镜头id","value":"具体值"}]}。每镜恰好一项，使用原id，数字为纯数字，日期YYYY-MM-DD，勾选是或否，单选严格使用options。';
    let result: unknown;
    const connection = models.value[modelIndex.value];
    if (connection) {
      const reply = await runModelTurn(
        connection,
        {
          system,
          messages: [{ role: "user", content: JSON.stringify(data) }],
          tools: [],
        },
        ctrl.signal,
      );
      result = JSON.parse(
        (reply.text ?? "")
          .trim()
          .replace(/^\x60\x60\x60(?:json)?\s*|\x60\x60\x60$/gi, ""),
      );
    } else {
      if (!local.value.trim()) throw Error("请填写 Ollama 模型名");
      result = await request(
        "creative-plan",
        { instruction: system, ...data },
        local.value.trim(),
        ctrl.signal,
        (x) => x,
        true,
      );
    }
    if (ctrl.signal.aborted) return;
    if (design) {
      const raw = (result as { fields?: unknown })?.fields;
      if (!Array.isArray(raw)) throw Error("缺少字段建议");
      const list: Column[] = [];
      for (const f of raw) {
        try {
          const proposal = createColumn(
            { ...doc, columns: [...columns.value, ...list] },
            { name: f?.name, kind: f?.kind, options: f?.options },
          );
          list.push(proposal);
        } catch {
          continue;
        }
      }
      if (!list.length) throw Error("没有符合类型要求的新列，请调整要求后重试");
      proposals.value = list;
    } else {
      if (c !== col.value || items !== eligible.value)
        throw Error("范围已变化，请重新生成");
      stage(
        parseRows(
          result,
          c!,
          items.map((x) => x.s),
        ),
      );
    }
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <button
    class="customFields"
    title="设置分镜表格字段、关联脚本或让 AI 设计字段"
    @click="open('管理字段')"
  >
    自定义列
  </button>
  <button @click="open('批量填写')">批量填写</button>
  <Teleport to="body">
    <dialog ref="dialog" class="tableEdit" @close="close" @keydown.stop>
      <header class="row">
        <strong class="grow">镜头表 · {{ doc.name }}</strong
        ><small v-if="!demo" :class="{ saveError: failed }" role="status">{{
          saveStatus
        }}</small
        ><button @click="dialog?.close()">
          {{ busy ? "取消并关闭" : "完成" }}
        </button>
      </header>
      <fieldset :disabled="busy">
        <nav class="row">
          <button
            v-for="v in ['管理字段', '批量填写']"
            :class="{ black: tab === v }"
            @click="tab = v"
          >
            {{ v }}
          </button>
        </nav>
        <template v-if="tab === '管理字段'">
          <h4>{{ editing ? "编辑列 · " + editing.name : "新增自定义列" }}</h4>
          <form class="row" @submit.prevent="saveColumn">
            <input
              v-model="name"
              maxlength="40"
              class="grow"
              placeholder="字段名，如布光难度"
            />
            <select
              v-model="kind"
              aria-label="字段类型"
              :disabled="!!editing?.directionId"
            >
              <option v-for="k in kinds">{{ k }}</option>
            </select>
            <input
              v-if="kind === '单选'"
              v-model="choices"
              placeholder="选项用逗号分隔"
            />
            <button class="black" :disabled="!name.trim()">
              {{ editing ? "保存字段" : "新增列" }}
            </button>
            <button v-if="editing" type="button" @click="editColumn()">
              取消编辑
            </button>
          </form>
          <h4>脚本设定 · {{ script?.name || "未关联" }}</h4>
          <p v-if="!script">先在「创作设定」关联同项目的脚本。</p>
          <p v-else>
            点击添加关联列。编辑单元格只改当前镜头，随时可恢复沿用脚本。
          </p>
          <div class="row">
            <button
              v-for="f in available"
              @click="add({ name: f.name, kind: '长文本', directionId: f.id })"
            >
              ＋ {{ f.name }}
            </button>
          </div>
          <h4 v-if="columns.length">自定义列 · {{ columns.length }}</h4>
          <div class="row fieldRow" v-for="(c, i) in columns" :key="c.id">
            <strong class="grow">{{ c.name }}</strong
            ><small
              >{{ c.directionId ? "脚本关联" : c.kind }}
              {{ c.options?.join(" / ") }}</small
            >
            <button @click="editColumn(c)">编辑</button>
            <button :disabled="!i" @click="move(i, i - 1)">↑</button
            ><button
              :disabled="i === columns.length - 1"
              @click="move(i, i + 1)"
            >
              ↓
            </button>
            <button @click="commit('调整列显示', () => (c.hidden = !c.hidden))">
              {{ c.hidden ? "显示" : "隐藏" }}
            </button>
            <button @click="remove(c)">移除</button>
          </div>
        </template>
        <template v-else-if="columns.length">
          <h4>目标列与范围</h4>
          <div class="row">
            <select v-model="target" aria-label="目标列">
              <option v-for="c in columns" :value="c.id">
                {{ c.name }} · {{ c.kind }}
              </option>
            </select>
            <select v-model="all" aria-label="填写范围">
              <option :disabled="!chosen.length" :value="false">
                选中 {{ chosen.length }} 镜
              </option>
              <option :value="true">全部 {{ doc.shots.length }} 镜</option>
            </select>
            <label v-if="action === '填写'"
              ><input type="checkbox" v-model="overwrite" />
              包含已有值和停用项</label
            >
          </div>
          <p>
            可填写 {{ eligible.length }} / {{ range.length }} 镜 ·
            跳过锁定镜头。{{
              action === "填写" ? "默认只填空白。" : "本操作包含已有值。"
            }}可在镜头表先选择多镜。
          </p>
          <div class="row" v-if="col">
            <select v-model="action" aria-label="批量操作">
              <option>填写</option>
              <option v-if="!col.directionId">清空</option>
              <template v-else
                ><option>恢复继承</option>
                <option>停用</option></template
              >
            </select>
            <div class="grow" v-if="action === '填写'">
              <CellInput
                :column="col"
                :value="manual"
                @edit="manual = $event"
              />
            </div>
            <button :disabled="!eligible.length" @click="plan">预览修改</button>
          </div>
        </template>
        <p v-else>请先在「管理字段」添加自定义列或脚本关联列。</p>
        <details
          :open="!demo"
          v-if="tab === '管理字段' || (col && action === '填写')"
        >
          <summary>
            AI {{ tab === "管理字段" ? "设计字段" : "逐镜填写" }}
          </summary>
          <div class="row">
            <select v-model="modelIndex" aria-label="AI 连接">
              <option :value="-1">本机 Ollama</option>
              <option v-for="(m, i) in models" :value="i">
                {{ m.name }} · {{ m.model }}
              </option>
            </select>
            <input
              v-if="modelIndex === -1"
              v-model="local"
              aria-label="Ollama 模型"
            />
          </div>
          <textarea
            rows="2"
            v-model="goal"
            placeholder="描述你的要求，如按拍摄复杂度评估每镜难度"
          />
          <p>
            发送要求、脚本设定、列定义与{{
              tab === "管理字段" ? "范围内前 12 镜" : "可填写镜头"
            }}的文本和字段值（含隐藏列），不含图片。远程调用可能计费。
          </p>
          <button
            :disabled="busy || (tab === '批量填写' && !eligible.length)"
            @click="ai(tab === '管理字段')"
          >
            {{ busy ? "正在生成…" : "生成建议" }}
          </button>
          <div
            v-if="tab === '管理字段'"
            v-for="c in proposals"
            class="row fieldRow"
          >
            <strong class="grow"
              >{{ c.name }} · {{ c.kind }} {{ c.options?.join(" / ") }}</strong
            ><button @click="add(c)">采纳</button>
          </div>
        </details>
        <template v-if="preview.length">
          <h4>确认修改 · {{ selected.length }} 镜</h4>
          <label v-for="r in preview" class="diff"
            ><input type="checkbox" v-model="r.checked" /><b>镜 {{ r.no }}</b
            ><span>{{ r.before || "空白" }}</span> →
            <strong>{{
              r.after === null
                ? "本镜停用"
                : (r.after ?? (col?.directionId ? "恢复继承" : "清空"))
            }}</strong></label
          >
          <button class="black" :disabled="!selected.length" @click="apply">
            应用 {{ selected.length }} 镜
          </button>
        </template>
      </fieldset>
      <p role="alert" v-if="error">{{ error }}</p>
    </dialog>
  </Teleport>
</template>
<style scoped>
.customFields {
  color: #17553f;
  background: #e3f1e8;
  font-weight: 600;
}
.saveError {
  color: #ad341e;
}
.tableEdit {
  width: min(680px, 95vw);
  max-height: 86vh;
  padding: 0 24px 22px;
  border: 0;
  margin: auto;
  border-radius: 16px;
  color: #282e29;
  overflow: auto;
  overflow-wrap: anywhere;
}
dialog::backdrop {
  background: #11232166;
}
header {
  padding: 16px 0;
  position: sticky;
  top: 0;
  background: white;
  z-index: 1;
}
fieldset {
  border: none;
  min-width: 0;
  padding: 0;
  margin: 0;
}
.row {
  flex-wrap: wrap;
  gap: 7px;
}
h4 {
  margin: 20px 0 9px;
  font-size: 14px;
}
p,
small {
  font-size: 13px;
  color: #637267;
  line-height: 1.6;
}
.fieldRow,
.diff {
  padding: 9px 0;
  border-top: 1px solid #e3e8e4;
}
.diff {
  display: grid;
  grid-template-columns: auto auto 1fr auto 1fr;
  gap: 10px;
  white-space: pre-wrap;
}
.diff strong {
  color: #27684a;
}
input:not([type="checkbox"]),
select,
textarea {
  padding: 8px;
  border: 1px solid #d8dfda;
  border-radius: 7px;
  min-width: 0;
  max-width: 100%;
}
textarea {
  width: 100%;
  margin-top: 10px;
}
details {
  margin: 18px 0;
  background: #f3f7f4;
  padding: 14px;
  border-radius: 10px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
details[open] summary {
  margin-bottom: 12px;
}
[role="alert"] {
  color: #ad3521;
  position: sticky;
  bottom: 0;
  background: white;
  padding: 8px;
}
</style>
