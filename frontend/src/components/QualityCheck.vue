<script setup lang="ts">
import { computed, ref, onUnmounted } from "vue";
import { ListChecks } from "lucide-vue-next";
import {
  type Doc,
  type QualityRule as Rule,
  type ReviewConfig,
} from "../service";
import { useStudio } from "../store";
import { sourceScript } from "../services/directions";
import {
  applyPatch,
  builtins,
  custom,
  fieldList,
  genres,
  localCheck,
  preset,
  rule,
  validateRule,
  type Issue,
} from "../services/quality";
import {
  modelContext,
  parseSuggestions,
  parseReport,
  designPrompt,
  checkPrompt,
} from "../services/qualityModel";
import { api, demo } from "../api/client";
import { options, request } from "../services/ai";
import {
  endpoint,
  modelsOf,
  runModelTurn,
  type Catalog,
  type Connection,
} from "../agent/connections";
const { doc, chosen } = defineProps<{ doc: Doc; chosen: string[] }>();
const emit = defineEmits<{ save: []; locate: [id: string] }>();
const store = useStudio(),
  modal = ref<HTMLDialogElement>();
const script = computed(() => sourceScript(doc, store.d.docs));
const copy = (config: ReviewConfig): ReviewConfig =>
  JSON.parse(JSON.stringify(config));
const config = ref(copy(doc.quality ?? preset("通用")));
const fields = computed(() => fieldList(doc));
const enabled = computed(() => config.value.rules.filter((r) => r.enabled));
const proposed = ref<Rule[]>([]),
  editing = ref<Rule>();
const models = ref<Connection[]>([]),
  mode = ref(-2),
  local = ref(options.model);
const busy = ref(""),
  error = ref(""),
  notice = ref(""),
  view = ref("规则");
const issues = ref<Issue[]>([]),
  notes = ref<string[]>([]),
  filter = ref("全部"),
  ran = ref(false),
  scope = ref("全部");
const targets = computed(
  () =>
    new Set(
      doc.shots
        .filter(
          (s) =>
            scope.value === "全部" ||
            (scope.value === "选中"
              ? chosen.includes(s.id)
              : doc.selected === s.id),
        )
        .map((s) => s.id),
    ),
);
const visible = computed(() =>
  issues.value.filter(
    (i) => filter.value === "全部" || filter.value === i.level,
  ),
);
const no = (id: string) => doc.shots.findIndex((s) => s.id === id) + 1;
function shotLabel(id: string) {
  const s = doc.shots[no(id) - 1];
  return s
    ? (s.title || s.desc || s.voice || s.dialogue || "未命名镜头").slice(0, 70)
    : "已移除";
}
const reportInfo = ref("");
const fieldName = (key: string) =>
  fields.value.find((f) => f.key === key)?.name ?? "字段已移除";
const ruleName = (id: string) =>
  config.value.rules.find((r) => r.id === id)?.label ?? "";
const summary = (r: Rule) =>
  [r.field ? fieldName(r.field) : "", r.kind, r.value]
    .filter(Boolean)
    .join(" · ");
const dirty = computed(() => ran.value && signature.value !== stamp.value);
const signature = computed(() =>
  JSON.stringify([
    doc.shots.map((s) => [
      s.id,
      s.locked,
      s.voice,
      s.dialogue,
      s.desc,
      s.camera,
      s.size,
      s.cast,
      s.title,
      s.sound,
      s.sub,
      s.sec,
      s.angle,
      s.cells,
      s.directions,
    ]),
    doc.sourceScriptId,
    doc.columns,
    script.value?.body,
    script.value?.dual,
    script.value?.visual,
    script.value?.directions,
    config.value,
  ]),
);
const stamp = ref("");
let controller: AbortController | undefined;
function cancel() {
  controller?.abort();
}
onUnmounted(cancel);
async function open() {
  if (!ran.value) scope.value = chosen.length ? "选中" : "全部";
  error.value = notice.value = "";
  modal.value?.showModal();
  if (!demo && !models.value.length) {
    try {
      const catalog = await api<Catalog>(endpoint);
      models.value = catalog.connections
        .filter((c) => c.enabled)
        .flatMap((c) => modelsOf(c).map((model) => ({ ...c, model })));
    } catch {
      error.value = "无法读取模型连接，可使用本地规则或 Ollama";
    }
  }
}
function persist() {
  for (const r of enabled.value) validateRule(r, doc);
  if (JSON.stringify(doc.quality) !== JSON.stringify(config.value)) {
    doc.quality = copy(config.value);
    store.touch(doc, "保存质量检查规则");
  }
}
function saveRules() {
  try {
    persist();
    error.value = "";
    notice.value = "规则已保存至当前分镜";
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function setGenre(genre: string) {
  config.value.genre = genre;
  proposed.value = [];
  loadTemplate();
}
function loadTemplate() {
  const next = preset(config.value.genre);
  for (const r of next.rules) {
    const old = config.value.rules.find(
      (o) => o.kind === r.kind && o.label === r.label,
    );
    if (old) old.enabled = r.enabled;
    else config.value.rules.push(r);
  }
  for (const r of config.value.rules)
    if (genres.some((g) => r.label === g + "专项"))
      r.enabled = r.label === next.genre + "专项";
}
function accept(r: Rule) {
  try {
    const x = { ...r, label: r.label.trim() || r.kind };
    validateRule(x, doc);
    if (config.value.rules.some((o) => o.label === x.label && o.id !== x.id))
      throw Error("规则名已存在");
    const idx = config.value.rules.findIndex((o) => o.id === x.id);
    if (idx >= 0) config.value.rules[idx] = x;
    else config.value.rules.push(x);
    proposed.value = proposed.value.filter((o) => o.id !== x.id);
    editing.value = undefined;
    error.value = "";
    notice.value = "已加入规则，保存或运行检查后保留";
  } catch (e) {
    error.value = (e as Error).message;
  }
}
async function ask(instruction: string, data: object, signal: AbortSignal) {
  const connection = models.value[mode.value];
  if (connection) {
    const reply = await runModelTurn(
      connection,
      {
        system: instruction,
        messages: [{ role: "user", content: JSON.stringify(data) }],
        tools: [],
      },
      signal,
    );
    return JSON.parse(
      (reply.text ?? "")
        .trim()
        .replace(/^\x60\x60\x60(?:json)?\s*|\x60\x60\x60$/gi, ""),
    );
  }
  if (mode.value !== -1 || !local.value.trim())
    throw Error("请选择模型并填写模型名称");
  return request(
    "creative-plan",
    { instruction, ...data },
    local.value.trim(),
    signal,
    (x) => x,
    true,
  );
}
async function run(design = false) {
  if (busy.value) return;
  const ctrl = (controller = new AbortController());
  error.value = notice.value = "";
  busy.value = design ? "设计规则中" : "检查中";
  try {
    if (editing.value) throw Error("请先确认或取消正在编辑的规则");
    const cfg = config.value;
    const ids = targets.value;
    const start = signature.value;
    if (!design) {
      if (!enabled.value.length || !ids.size)
        throw Error("请至少启用一条规则并选择检查范围");
      persist();
      const result = localCheck(doc, script.value, cfg, ids);
      issues.value = result.issues;
      reportInfo.value =
        cfg.genre + " · " + scope.value + " " + ids.size + " 镜 · 本地规则";
      notes.value = result.notes;
      filter.value = "全部";
      stamp.value = start;
      ran.value = true;
      view.value = "报告";
      modal.value?.scrollTo(0, 0);
    }
    if (mode.value === -2) return;
    const data = modelContext(doc, script.value, cfg);
    if (design) {
      proposed.value = [];
      const raw = await ask(designPrompt, data, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (start !== signature.value) throw Error("内容已变化，请重新生成");
      proposed.value = parseSuggestions(raw, doc, cfg);
      return;
    }
    data.rules = data.rules.filter(
      (r) => builtins.includes(r.kind) || r.kind === "语义检查",
    );
    if (!data.rules.length) return;
    const aiIssues: Issue[] = [],
      aiNotes: string[] = [];
    const ordered = [...ids];
    for (let i = 0; i < ordered.length; i += 10) {
      const batch = ordered.slice(i, i + 10);
      busy.value =
        "AI 复核 " + Math.min(i + 10, ordered.length) + " / " + ordered.length;
      const raw = await ask(
        checkPrompt,
        { ...data, targetIds: batch },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      if (start !== signature.value) throw Error("分镜已变化，请重新检查");
      const result = parseReport(
        raw,
        doc,
        script.value,
        data.rules,
        new Set(batch),
        new Set(data.fields.map((f) => f.key)),
      );
      aiIssues.push(...result.issues);
      aiNotes.push(...result.notes);
    }
    issues.value.push(...aiIssues);
    notes.value = [
      ...notes.value.filter((n) => !n.endsWith("需使用模型")),
      ...aiNotes.map((n) => "AI · " + n),
    ];
    notice.value = "已完成本地检查与 AI 复核";
    reportInfo.value +=
      " + " + (models.value[mode.value]?.model ?? local.value);
  } catch (e) {
    if (!ctrl.signal.aborted)
      error.value =
        (e instanceof SyntaxError ? "模型返回格式错误" : (e as Error).message) +
        (view.value === "报告" ? "；未完成 AI 复核，保留本地结果。" : "");
  } finally {
    busy.value = "";
  }
}
function locate(id: string) {
  modal.value?.close();
  emit("locate", id);
}
function apply(i: Issue) {
  if (!i.patch || dirty.value || busy.value) return;
  if (
    !confirm(
      "确认只修改第 " +
        no(i.shot) +
        " 镜的「" +
        fieldName(i.patch.key) +
        "」？可通过分镜撤销恢复。",
    )
  )
    return;
  try {
    emit("save");
    applyPatch(doc, script.value, i);
    store.touch(doc, "采纳质量检查建议 · 第 " + no(i.shot) + " 镜");
    notice.value = "已修改，请重新检查";
  } catch (e) {
    error.value = (e as Error).message;
  }
}
</script>
<template>
  <button @click="open"><ListChecks :size="16" />质量检查</button>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="qc"
      aria-label="AI 分镜质量检查"
      @keydown.stop
      @close="cancel"
    >
      <header>
        <strong>分镜质量检查</strong
        ><button @click="modal?.close()">
          {{ busy ? "取消并关闭" : "关闭" }}
        </button>
      </header>
      <div class="bar">
        <button
          v-for="v in ['规则', '报告']"
          :class="{ active: view === v }"
          :disabled="!!busy"
          @click="
            view = v;
            error = notice = '';
          "
        >
          {{ v }}
        </button>
        <small>{{ doc.name }} · {{ doc.shots.length }} 镜</small>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="notice" role="status">{{ notice }}</p>
      <fieldset v-if="view === '规则'" :disabled="!!busy">
        <div class="bar">
          <label
            >题材<select
              :value="config.genre"
              @change="setGenre(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="g in genres">{{ g }}</option>
            </select></label
          >
          <button @click="loadTemplate">重置预设开关</button>
          <label
            >范围<select v-model="scope">
              <option>全部</option>
              <option>当前</option>
              <option :disabled="!chosen.length">选中</option>
            </select></label
          >
        </div>
        <textarea
          v-model="config.constraints"
          rows="2"
          placeholder="题材与限制，如单人短片、只有手机、禁止航拍；说明允许的闪回或换装"
        />
        <p>
          {{ script ? "关联脚本 · " + script.name : "未关联脚本" }} ·
          {{ doc.columns?.length || 0 }} 个动态字段 ·
          {{
            doc.columns?.some((c) => c.purpose === "shootingPlan")
              ? "已接入导演方案"
              : "未添加导演方案"
          }}
        </p>
        <article v-for="r in config.rules" :key="r.id" class="bar rule">
          <label class="grow"
            ><input type="checkbox" v-model="r.enabled" /> {{ r.label
            }}<small v-if="custom.includes(r.kind)">{{
              summary(r)
            }}</small></label
          >
          <select v-model="r.level" :aria-label="r.label + '等级'">
            <option>警告</option>
            <option>建议</option>
          </select>
          <template v-if="custom.includes(r.kind)">
            <button @click="editing = { ...r }">编辑</button>
            <button
              @click="
                config.rules = config.rules.filter((o) => o.id !== r.id);
                editing = undefined;
              "
            >
              移除
            </button>
          </template>
        </article>
        <button v-if="!editing" @click="editing = rule('必填', '', 'desc')">
          ＋ 自定义规则
        </button>
        <section v-if="editing" class="edit">
          <div class="bar">
            <input
              v-model="editing.label"
              maxlength="60"
              placeholder="规则名称"
            />
            <select
              aria-label="检查方式"
              v-model="editing.kind"
              @change="
                editing.value = '';
                editing.field =
                  editing.kind === '语义检查'
                    ? ''
                    : editing.kind.endsWith('值')
                      ? 'sec'
                      : 'desc';
              "
            >
              <option v-for="k in custom">{{ k }}</option>
            </select>
            <select
              v-if="editing.kind !== '语义检查'"
              v-model="editing.field"
              aria-label="检查字段"
            >
              <option
                v-for="f in fields"
                :value="f.key"
                :disabled="editing.kind.endsWith('值') && f.type !== '数字'"
              >
                {{ f.name }}
              </option>
            </select>
          </div>
          <textarea
            v-if="editing.kind === '语义检查'"
            v-model="editing.value"
            maxlength="500"
            placeholder="用自然语言描述检查要求、适用条件和例外，需使用模型"
          />
          <input
            v-else-if="['最大值', '最小值', '禁止包含'].includes(editing.kind)"
            v-model="editing.value"
            placeholder="条件值"
          />
          <div class="bar">
            <button class="active" @click="accept(editing)">确认规则</button
            ><button @click="editing = undefined">取消编辑</button>
          </div>
        </section>
        <h4>检查方式</h4>
        <div class="bar">
          <select v-model="mode" aria-label="检查模型">
            <option :value="-2">本地规则 · 不调用模型</option>
            <option :value="-1">本机 Ollama</option>
            <option v-for="(m, i) in models" :value="i">
              {{ m.name }} · {{ m.model }}
            </option>
          </select>
          <input v-if="mode === -1" v-model="local" aria-label="Ollama 模型" />
          <button :disabled="mode === -2" @click="run(true)">
            AI 推荐规则
          </button>
        </div>
        <p v-if="mode === -2">
          本地比对脚本原句顺序、同角色造型、镜头时长、导演方案与设备限制。剧情因果和自定义语义规则需选择模型。
        </p>
        <p v-else>
          为核对前后镜头，推荐和复核将发送关联脚本、全部镜头文字、设定、可见列、规则引用列及导演方案，不发送图片。每
          10 个目标镜头一批，远程调用可能计费。
        </p>
        <article v-for="r in proposed" :key="r.id" class="bar rule">
          <div class="grow">
            {{ r.label }}<small>{{ summary(r) }}</small>
          </div>
          <button @click="accept(r)">采纳</button>
        </article>
      </fieldset>
      <template v-else>
        <p v-if="!ran">选择适合当前题材的规则后开始检查。</p>
        <template v-else>
          <div class="bar">
            <strong>{{ issues.length }} 条发现</strong
            ><button
              v-for="t in ['全部', '警告', '建议']"
              :class="{ active: filter === t }"
              @click="filter = t"
            >
              {{ t }}
              {{ issues.filter((i) => t === "全部" || i.level === t).length }}
            </button>
          </div>
          <small>{{ reportInfo }}</small>
          <p v-if="dirty" class="warn">
            内容或规则已变化，旧建议已暂停应用，请重新检查。
          </p>
          <p v-if="!issues.length && !busy">
            本次已执行的规则未发现问题。未执行或缺少资料的规则不计入结果。
          </p>
          <article v-for="i in visible" class="finding">
            <div class="bar">
              <b :class="{ warn: i.level === '警告' }"
                >{{ i.level }} · {{ ruleName(i.rule) }}</b
              ><small>{{ i.source }}</small>
              <button v-if="no(i.shot)" @click="locate(i.shot)">
                定位第 {{ no(i.shot) }} 镜
              </button>
              <button
                v-if="i.related && no(i.related)"
                @click="locate(i.related)"
              >
                对照第 {{ no(i.related) }} 镜
              </button>
            </div>
            <small
              >第 {{ no(i.shot) }} 镜 · {{ shotLabel(i.shot)
              }}<template v-if="i.related"
                >　对照第 {{ no(i.related) }} 镜 ·
                {{ shotLabel(i.related) }}</template
              ></small
            >
            <p>{{ i.evidence }}</p>
            <div class="suggest">{{ i.suggestion }}</div>
            <details v-if="i.patch">
              <summary>查看修改 · {{ fieldName(i.patch.key) }}</summary>
              <p>原值　{{ i.patch.before || "空白" }}</p>
              <p>建议　{{ i.patch.after }}</p>
              <button
                class="active"
                :disabled="dirty || !!busy"
                @click="apply(i)"
              >
                应用此修改
              </button>
            </details>
          </article>
          <details v-if="notes.length" open>
            <summary>检查范围与资料不足 · {{ notes.length }}</summary>
            <p v-for="n in notes">{{ n }}</p>
          </details>
        </template>
      </template>
      <footer>
        <button
          v-if="view === '规则'"
          :disabled="!!busy || !!editing"
          @click="saveRules"
        >
          保存规则</button
        ><button
          class="run"
          :disabled="!!busy || !!editing"
          @click="run(false)"
        >
          {{ busy || (view === "规则" ? "开始检查" : "重新检查") }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>
<style scoped>
.qc {
  border: 0;
  border-radius: 18px;
  background: #fafbf8;
  color: #25382f;
  width: min(760px, 96vw);
  margin: auto;
  max-height: 91dvh;
  padding: 0 22px;
  overflow: auto;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.qc::backdrop {
  background: #0e1918a6;
}
header,
footer,
.bar {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}
header,
footer {
  position: sticky;
  z-index: 2;
  background: #fafbf8;
  padding: 14px 0;
  justify-content: space-between;
}
header {
  top: 0;
  border-bottom: 1px solid #dee6df;
  font-size: 17px;
}
footer {
  bottom: 0;
  border-top: 1px solid #dee6df;
  justify-content: flex-end;
}
fieldset {
  border: 0;
  min-width: 0;
  padding: 0;
  margin: 0;
}
.bar {
  margin: 10px 0;
}
.rule {
  border-bottom: 1px solid #e0e6df;
  padding-bottom: 8px;
}
.grow {
  flex: 1;
  min-width: 110px;
}
label small,
.grow small {
  display: block;
  white-space: pre-wrap;
}
p,
small {
  color: #58695e;
  line-height: 1.6;
  white-space: pre-wrap;
}
select,
input:not([type="checkbox"]),
textarea {
  border: 1px solid #d6e0d8;
  background: white;
  padding: 8px;
  border-radius: 8px;
  max-width: 100%;
  min-width: 0;
  font-size: 14px;
}
textarea {
  width: 100%;
  margin-top: 8px;
}
input[type="checkbox"] {
  accent-color: #206649;
}
.active,
.edit,
.suggest {
  background: #e5f2e9;
  color: #175137;
}
.edit,
.suggest {
  border-radius: 10px;
  padding: 11px;
}
.run {
  background: #1c5941;
  color: white;
  padding: 10px 18px;
  border-radius: 10px;
}
.finding {
  margin: 12px 0;
  background: white;
  border: 1px solid #e0e6df;
  border-radius: 14px;
  padding: 14px;
}
.warn,
[role="alert"] {
  color: #a14225;
}
summary {
  cursor: pointer;
}
details {
  margin-top: 10px;
}
</style>
