<script setup lang="ts">
import { computed, ref, onUnmounted } from "vue";
import { Clapperboard } from "lucide-vue-next";
import { useStudio } from "../store";
import type { Doc, Shot } from "../service";
import { cell } from "../services/columns";
import { sourceScript } from "../services/directions";
import {
  categories,
  lessons,
  binding,
  type Category,
} from "../services/cinema";
import {
  type Plan,
  type Brief,
  shotData,
  catalog,
  systemPrompt,
  offlinePlan,
  parsePlans,
  planColumn,
  writePlans,
} from "../services/director";
import { options, request } from "../services/ai";
import { api, demo } from "../api/client";
import {
  endpoint,
  modelsOf,
  runModelTurn,
  type Catalog,
  type Connection,
} from "../agent/connections";
import Cinema from "./Cinema.vue";
const { doc, current, chosen } = defineProps<{
  doc: Doc;
  current: Shot;
  chosen: string[];
}>();
const emit = defineEmits<{ save: []; applied: [] }>();
const store = useStudio(),
  modal = ref<HTMLDialogElement>(),
  cinema = ref<InstanceType<typeof Cinema>>();
const script = computed(() => sourceScript(doc, store.d.docs));
const output = computed(() => planColumn(doc));
const range = ref("全部"),
  mode = ref(-2),
  models = ref<Connection[]>([]),
  local = ref(options.model);
const brief = ref<Brief>({ emotion: "", equipment: "", budget: "", notes: "" });
const overwrite = ref(false),
  sync = ref(false),
  error = ref(""),
  busy = ref(false),
  status = ref("");
const rows = ref<{ p: Plan; s: Shot; no: number; checked: boolean }[]>([]);
const checked = computed(() => rows.value.filter((r) => r.checked));
const items = computed(() =>
  doc.shots
    .map((s, i) => ({ s, no: i + 1 }))
    .filter(
      ({ s }) =>
        range.value === "全部" ||
        (range.value === "当前" ? current.id === s.id : chosen.includes(s.id)),
    ),
);
const targets = computed(() =>
  items.value.filter(
    ({ s }) => !s.locked && (overwrite.value || !cell(s, output.value)),
  ),
);
const saved = computed(() =>
  items.value
    .map(({ s, no }) => {
      const text = cell(s, output.value);
      const names = text.split("\n", 1)[0].split(" · ");
      return { no, text, tips: lessons.filter((l) => names.includes(l.name)) };
    })
    .filter((r) => r.text),
);
const context = computed(() => ({
  brief: { ...brief.value },
  script: script.value
    ? {
        name: script.value.name,
        body: script.value.body,
        visual: script.value.dual ? script.value.visual : "",
      }
    : undefined,
  total: doc.shots.length,
  shots: targets.value.map(({ s, no }) => shotData(doc, script.value, s, no)),
}));
let controller: AbortController | undefined,
  stamp = "";
function cancel() {
  controller?.abort();
  rows.value = [];
}
onUnmounted(cancel);
async function open() {
  range.value = chosen.length ? "选中" : "全部";
  sync.value = overwrite.value = false;
  rows.value = [];
  error.value = "";
  modal.value?.showModal();
  if (!demo && !models.value.length) {
    try {
      const list = await api<Catalog>(endpoint);
      models.value = list.connections
        .filter((c) => c.enabled)
        .flatMap((c) => modelsOf(c).map((model) => ({ ...c, model })));
    } catch {
      error.value = "无法读取对话连接，仍可用本机 Ollama 或离线规则。";
    }
  }
}
function show(group: Category, p: Plan) {
  const l = lessons.find(
    (l) => l.group === group && l.name === p.techniques[group],
  );
  if (l) void cinema.value?.preview(l);
}
function previous(s: Shot, g: Category, p: Plan) {
  const l = lessons.find((l) => l.group === g && l.name === p.techniques[g]);
  return l ? binding(doc, script.value, s, l).old : "";
}
async function generate() {
  if (busy.value || !targets.value.length) return;
  const ctrl = (controller = new AbortController());
  error.value = "";
  busy.value = true;
  status.value = "准备方案";
  const input = context.value,
    snapshot = targets.value;
  stamp = JSON.stringify(input);
  try {
    const result: Plan[] = [];
    if (mode.value === -2) {
      for (const s of input.shots)
        result.push(offlinePlan(s, input.brief, s.no === input.total));
    } else {
      const connection = models.value[mode.value];
      if (!connection && !local.value.trim()) throw Error("请输入模型名");
      for (let i = 0; i < input.shots.length; i += 5) {
        const shots = input.shots.slice(i, i + 5);
        status.value =
          "生成第 " +
          (i + 1) +
          "–" +
          (i + shots.length) +
          " 项，共 " +
          input.shots.length +
          " 镜";
        const data = {
          ...input,
          catalog: input.brief.fixed ? { ...catalog, 运镜: ["固定"] } : catalog,
          shots,
        };
        const instruction =
          systemPrompt +
          (input.brief.fixed
            ? "严格固定机位，运镜一律为固定，不移动相机、不变焦。"
            : "");
        let raw: unknown;
        if (connection) {
          const response = await runModelTurn(
            connection,
            {
              system: instruction,
              messages: [{ role: "user", content: JSON.stringify(data) }],
              tools: [],
            },
            ctrl.signal,
          );
          raw = JSON.parse(
            (response.text ?? "")
              .trim()
              .replace(/^\x60\x60\x60(?:json)?\s*|\x60\x60\x60$/gi, ""),
          );
        } else {
          raw = await request(
            "creative-plan",
            { instruction, ...data },
            local.value.trim(),
            ctrl.signal,
            (x) => x,
            true,
          );
        }
        if (ctrl.signal.aborted) return;
        result.push(...parsePlans(raw, shots, input.brief.fixed));
      }
    }
    if (stamp !== JSON.stringify(context.value))
      throw Error("脚本或镜头已变化，请重新生成");
    rows.value = result.map((p, i) => ({ ...snapshot[i], p, checked: true }));
    sync.value = false;
    modal.value?.scrollTo(0, 0);
  } catch (e) {
    if (!ctrl.signal.aborted)
      error.value =
        e instanceof SyntaxError
          ? "模型没有返回有效 JSON，请重试"
          : (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function toggle() {
  const value = checked.value.length !== rows.value.length;
  rows.value.forEach((r) => (r.checked = value));
}
function apply() {
  if (!checked.value.length) return;
  if (
    stamp !== JSON.stringify(context.value) ||
    checked.value.some((r) => doc.shots[r.no - 1] !== r.s || r.s.locked)
  ) {
    error.value = "脚本或镜头已变化，请重新生成";
    return;
  }
  const count = checked.value.length;
  if (
    sync.value &&
    !confirm(
      "将同步 " +
        count +
        " 镜的景别、运镜、灯光与衔接，替换这些镜头的已有值。继续吗？",
    )
  )
    return;
  try {
    emit("save");
    writePlans(
      doc,
      script.value,
      output.value,
      checked.value.map((r) => r.p),
      sync.value,
      brief.value,
    );
    store.touch(doc, "应用拍摄方案 · " + count + " 镜");
    modal.value?.close();
    emit("applied");
  } catch (e) {
    error.value = (e as Error).message;
  }
}
</script>
<template>
  <button @click="open"><Clapperboard :size="16" />AI 拍摄导演</button>
  <Cinema ref="cinema" :doc="doc" readonly preview-only />
  <Teleport to="body">
    <dialog
      class="director"
      ref="modal"
      aria-label="AI 拍摄导演"
      @close="cancel"
      @keydown.stop
    >
      <header>
        <strong>AI 拍摄导演</strong
        ><button @click="modal?.close()">
          {{ busy ? "取消生成" : "关闭" }}
        </button>
      </header>
      <p role="alert" v-if="error">{{ error }}</p>
      <fieldset v-if="!rows.length" :disabled="busy">
        <h3>{{ doc.name }}</h3>
        <p>
          {{
            script
              ? "已关联脚本 · " + script.name
              : "未关联脚本，使用分镜内容。可先在「创作设定」关联脚本。"
          }}
        </p>
        <div class="tags">
          <span v-for="f in script?.directions" :key="f.id"
            >{{ f.name }} · {{ f.value || "未填写" }}</span
          >
        </div>
        <div class="form">
          <label
            >拍摄范围<select v-model="range">
              <option>全部</option>
              <option>当前</option>
              <option :disabled="!chosen.length">选中</option>
            </select></label
          >
          <label
            >生成方式<select v-model="mode">
              <option :value="-2">离线规则 · 不调用模型</option>
              <option :value="-1">本机 Ollama</option>
              <option v-for="(m, i) in models" :value="i">
                {{ m.name }} · {{ m.model }}
              </option>
            </select></label
          >
          <label v-if="mode === -1">Ollama 模型<input v-model="local" /></label>
          <label
            >情绪与节奏<input
              v-model="brief.emotion"
              placeholder="如先平静，结尾突然紧张"
          /></label>
          <label
            >手边设备<input
              v-model="brief.equipment"
              placeholder="如手机、三脚架、窗边自然光"
          /></label>
          <label
            >全片预算<input
              v-model="brief.budget"
              placeholder="如 0 元，只用现有物品"
          /></label>
          <label
            >人员与限制<input
              v-model="brief.notes"
              placeholder="如单人出镜、不能移动机位"
          /></label>
        </div>
        <p>
          留空时参考脚本和逐镜设定。{{
            mode === -2
              ? "离线模式按镜头关键词和常见设备匹配，默认用手机，不采购器材。"
              : "将分批发送关联脚本文字、拍摄条件、镜头文字与可见字段至所选模型，不含素材文件。远程调用可能计费。"
          }}
        </p>
        <label class="constraint"
          ><input type="checkbox" v-model="brief.fixed" /> 仅用固定机位</label
        >
        <label
          ><input type="checkbox" v-model="overwrite" />
          重新生成已有拍摄方案</label
        >
        <footer>
          <span
            >可生成 {{ targets.length }} / {{ items.length }} 镜 ·
            跳过锁定镜头</span
          ><button
            class="primary"
            :disabled="!targets.length || busy"
            @click="generate"
          >
            {{ busy ? status : "生成逐镜方案" }}
          </button>
        </footer>
        <details v-if="saved.length" class="saved">
          <summary>查看已有方案 · {{ saved.length }} 镜</summary>
          <article v-for="r in saved" :key="r.no">
            <strong>第 {{ r.no }} 镜</strong>
            <p>{{ r.text }}</p>
            <div class="tags">
              <button
                v-for="l in r.tips"
                :key="l.name"
                @click="cinema?.preview(l)"
              >
                {{ l.name }} ▷
              </button>
            </div>
          </article>
        </details>
      </fieldset>
      <template v-else>
        <div class="toolsLine">
          <button
            @click="
              rows = [];
              error = '';
            "
          >
            返回调整</button
          ><span
            >{{
              mode === -2
                ? "离线规则"
                : mode === -1
                  ? local
                  : models[mode]?.model
            }}
            · 点击技巧查看演示</span
          ><button @click="toggle">
            {{ checked.length === rows.length ? "全不选" : "全选" }}
          </button>
        </div>
        <article v-for="r in rows" :key="r.s.id">
          <label class="titleLine"
            ><input type="checkbox" v-model="r.checked" />第 {{ r.no }} 镜 ·
            {{ r.s.title || r.s.desc || r.s.voice || "未命名" }} ·
            {{ r.s.sec }} 秒</label
          >
          <div class="tags">
            <template v-for="g in categories"
              ><button v-if="r.p.techniques[g]" @click="show(g, r.p)">
                {{ g }} ·
                {{
                  sync && previous(r.s, g, r.p)
                    ? previous(r.s, g, r.p) + " → "
                    : ""
                }}{{ r.p.techniques[g] }} ▷
              </button></template
            >
          </div>
          <p>{{ r.p.reason }}</p>
          <dl>
            <dt>机位</dt>
            <dd>{{ r.p.setup }}</dd>
            <dt>动作</dt>
            <dd>{{ r.p.action }}</dd>
            <template v-if="r.p.light"
              ><dt>用光</dt>
              <dd>{{ r.p.light }}</dd></template
            >
            <template v-if="r.p.cut"
              ><dt>衔接</dt>
              <dd>{{ r.p.cut }}</dd></template
            >
            <dt>备用</dt>
            <dd>{{ r.p.backup }}</dd>
          </dl>
          <details v-if="cell(r.s, output)">
            <summary>将替换的原方案</summary>
            <p>{{ cell(r.s, output) }}</p>
          </details>
        </article>
        <footer>
          <div>
            <label
              ><input type="checkbox" v-model="sync" />
              同步景别、运镜、灯光和衔接</label
            ><small>拍摄条件和方案会写入「{{ output.name }}」列，可撤销。</small>
          </div>
          <button class="primary" :disabled="!checked.length" @click="apply">
            应用 {{ checked.length }} 镜
          </button>
        </footer>
      </template>
    </dialog>
  </Teleport>
</template>
<style scoped>
.director {
  width: min(760px, 95vw);
  max-height: 90dvh;
  margin: auto;
  padding: 0 24px;
  border: none;
  border-radius: 18px;
  color: #21352c;
  background: #fafbf8;
  overflow: auto;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.director::backdrop {
  background: #0b1a18a6;
}
header,
footer,
.toolsLine,
.tags {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
header,
footer {
  position: sticky;
  background: #fafbf8;
  padding: 14px 0;
  z-index: 1;
}
header {
  top: 0;
  border-bottom: 1px solid #dce5dd;
  font-size: 17px;
}
footer {
  bottom: 0;
  border-top: 1px solid #dce5dd;
}
fieldset {
  margin: 0;
  padding: 0;
  min-width: 0;
  border: 0;
}
.form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(235px, 100%), 1fr));
  gap: 14px;
  margin: 18px 0;
}
.form label,
small {
  display: grid;
  gap: 6px;
}
.form input,
select {
  border: 1px solid #d8e1d9;
  background: white;
  border-radius: 8px;
  padding: 10px;
  min-width: 0;
  width: 100%;
  font-size: 14px;
}
p,
small,
.toolsLine {
  color: #596b61;
  line-height: 1.6;
  white-space: pre-wrap;
}
.tags {
  justify-content: flex-start;
  gap: 6px;
}
.tags button,
.tags span {
  background: #e6f1ea;
  color: #1c6047;
  border-radius: 8px;
  padding: 7px 10px;
  white-space: normal;
  text-align: left;
}
.tags button:hover {
  background: #d1e7d9;
}
.primary {
  color: white;
  background: #17583c;
  border-radius: 9px;
  padding: 10px 15px;
}
article {
  margin: 14px 0;
  background: white;
  border: 1px solid #e1e7e2;
  border-radius: 14px;
  padding: 16px;
}
.titleLine {
  display: block;
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 10px;
}
dl {
  display: grid;
  grid-template-columns: 40px 1fr;
  gap: 8px;
  line-height: 1.65;
  margin-bottom: 0;
}
dt {
  color: #547561;
}
dd {
  margin: 0;
}
input[type="checkbox"] {
  accent-color: #18583e;
}
[role="alert"] {
  color: #9c3624;
}
.constraint {
  margin-right: 18px;
}
.saved {
  padding: 14px 0 22px;
  border-top: 1px solid #dce5dd;
}
summary {
  cursor: pointer;
}
</style>
