<script setup lang="ts">
import StoryStarter from "./StoryStarter.vue";
import { effectiveDirections, sourceScript } from "../../services/directions";
import { ref, computed, onUnmounted, watch } from "vue";
import { Sparkles } from "lucide-vue-next";
import { type Doc, blank, documentOf } from "../../service";
import { archive } from "../../history";
import { notify } from "../../storage/media";
import { useStudio } from "../../store";
import { options, providers, calls, request } from "../../services/ai";
import { actions, candidates, type Change } from "../../services/suggestions";
const { doc, chosen = [] } = defineProps<{ doc: Doc; chosen?: string[] }>();
const emit = defineEmits(["applied"]);
const store = useStudio(),
  d = store.d,
  script = doc.type === "脚本";
const scope = ref(script ? "当前脚本" : "当前分镜"),
  task = ref(script ? 1 : 3),
  input = ref(""),
  rows = ref<Change[]>([]),
  busy = ref(false),
  error = ref("");
const scopes = computed(() => [
  "整个项目",
  script ? "当前脚本" : "当前分镜",
  ...(script ? [] : ["当前镜头", "选中镜头"]),
]);
let controller: AbortController | undefined,
  round = 0;
const chosenRows = computed(() => rows.value.filter((r) => r.checked));
onUnmounted(() => controller?.abort());
watch([scope, task, () => options.provider], () => {
  rows.value = [];
});
function infer() {
  const tests = [
    /创作方案/,
    /生成脚本|抖音/,
    /拆分|拆镜/,
    /旁白|小红书/,
    /动作|描述/,
    /远景|中景|近景|特写|航拍/,
    /运镜/,
    /音乐|音效/,
    /秒|节奏/,
    /提示词/,
  ];
  const match = tests.map((t) => t.test(input.value)).lastIndexOf(true);
  if (!script && /当前镜头/.test(input.value)) scope.value = "当前镜头";
  if (match >= 0) task.value = script && match > 3 ? 1 : match;
}
async function generate() {
  error.value = "";
  busy.value = true;
  controller = new AbortController();
  try {
    const docs =
      scope.value === "整个项目"
        ? d.docs.filter(
            (a) =>
              a.parent === doc.parent &&
              (task.value < 3 || a.type === "分镜" || script),
          )
        : [doc];
    const ids =
      scope.value === "选中镜头"
        ? chosen
        : scope.value === "当前镜头"
          ? [doc.selected]
          : [];
    if (scope.value === "选中镜头" && !ids.length) throw Error("请先勾选镜头");
    const changes = docs.flatMap((a) =>
      candidates(
        a,
        ids.length
          ? ids
          : /第一镜/.test(input.value) && a.shots.length
            ? [a.shots[0].id]
            : [],
        task.value,
        input.value,
        round,
      ),
    );
    if (!changes.length) throw Error("当前范围没有可修改的内容");
    if (options.provider) {
      const payload = {
        instruction:
          '按要求逐条改写，返回 JSON 对象 {"values":["建议内容"]}，与 fields 等长，sec 仅数字。',
        task: actions[task.value],
        input: input.value,
        previous: rows.value.map((r) => r.after),
        fields: changes.map(({ label, field, before }) => ({
          label,
          field,
          before,
        })),
        context: docs.map((a) => ({
          name: a.name,
          body: a.body,
          directions: effectiveDirections(a),
          shots: a.shots
            .filter((s) => changes.some((c) => c.shot === s.id || !c.shot))
            .map(s => ({
              title:s.title, voice:s.voice, desc:s.desc, camera:s.camera,
              directions: effectiveDirections(sourceScript(a,d.docs) ?? a,s),
            })),
        })),
      };
      const path =
        ["creative-plan", "scripts/generate", "storyboards/generate"][
          task.value
        ] || (task.value === 9 ? "prompts/generate" : "shots/refine");
      const result = await request(
        path,
        payload,
        options.model,
        controller.signal,
        (v) => {
          const arr = (v as { values: string[] }).values;
          if (
            !Array.isArray(arr) ||
            arr.length !== changes.length ||
            arr.some(
              (x, i) =>
                typeof x !== "string" ||
                !x.trim() ||
                (changes[i].field === "sec" && !(+x >= 0.1 && +x <= 3600)),
            )
          )
            throw Error();
          return arr;
        },
        options.provider === 1,
      );
      changes.forEach((r, i) => (r.after = result[i]));
    }
    rows.value = changes;
    round++;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function apply() {
  busy.value = true;
  error.value = "";
  try {
    const copy = JSON.parse(JSON.stringify(chosenRows.value)) as Change[];
    const docs = d.docs.filter((a) => copy.some((c) => c.doc === a.id));
    for (const a of docs) {
      const group = copy.filter((c) => c.doc === a.id);
      const next: Doc = JSON.parse(JSON.stringify(a));
      const added: Doc[] = [];
      const split = group.filter((c) => c.field === "split");
      if (split.length)
        added.push(
          documentOf(
            a.name + " · 拆镜",
            a.parent,
            "分镜",
            split.map((c) => ({ ...blank(), voice: c.after })),
          ),
        );
      for (const c of group) {
        const k = c.field;
        if (!c.after.trim()) throw Error("建议内容不能为空");
        if (k === "split") continue;
        if (k === "plan" || k === "script") {
          added.push({
            ...documentOf(
              a.name + " · " + (k === "plan" ? "方案" : "脚本"),
              a.parent,
              "脚本",
            ),
            body: c.after,
          });
          continue;
        }
        if (k === "body") {
          if (next.body !== c.before) throw Error("原稿已变更，请重新生成");
          next.body = c.after;
          continue;
        }
        const s = next.shots.find((s) => s.id === c.shot);
        if (!s || String(s[k]) !== c.before)
          throw Error("镜头已更改，请重新生成");
        if (k === "sec") {
          if (!(+c.after >= 0.1 && +c.after <= 3600))
            throw Error("时长需在 0.1–3600 秒之间");
          s.sec = +c.after;
        } else s[k] = c.after;
      }
      next.version++;
      const original = JSON.stringify(a);
      await archive(a, "创作助手应用前", () => {
        if (JSON.stringify(a) !== original)
          throw Error("文档已变更，请重新生成");
        store.persistRevision(next, added);
      });
      Object.assign(a, next);
      d.docs.unshift(...added);
      rows.value = rows.value.filter((r) => r.doc !== a.id);
      store.touch(a, "应用创作建议");
    }
    emit("applied");
    notify("已应用，原稿保留在版本历史中");
  } catch (e) {
    error.value = "应用中断：" + (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="stack assistant">
    <StoryStarter :project-id="doc.parent" :source-doc="script ? doc : undefined" :script-text="script ? doc.body : undefined" />
    <div class="row wrap">
      <select aria-label="作用范围" v-model="scope" :disabled="busy">
        <option v-for="s in scopes">{{ s }}</option>
      </select>
      <select aria-label="创作任务" v-model="task" :disabled="busy">
        <option v-for="(t, i) in actions" v-show="!script || i < 4" :value="i">
          {{ t }}
        </option>
      </select>
    </div>
    <select aria-label="文本服务" v-model="options.provider" :disabled="busy">
      <option v-for="(p, i) in providers" :value="i">{{ p }}</option>
    </select>
    <small v-if="!options.provider"
      >离线规则示例，仅识别部分指令，可编辑后应用。</small
    >
    <details v-else open>
      <summary>模型参数 · 将向所选服务发送创作文本</summary>
      <input v-if="options.provider!==4" v-model="options.model" aria-label="模型" />
      <div class="row">
        <label
          >温度<input
            type="number"
            min="0"
            max="2"
            step=".1"
            v-model="options.temperature" /></label
        ><label>超时秒<input type="number" v-model="options.timeout" /></label
        ><label
          >重试<input type="number" min="0" max="2" v-model="options.retries"
        /></label>
      </div>
      <small v-for="r in calls.slice(0, 4)"
        >{{ r.at }} · {{ r.model }} · {{ r.status }}</small
      >
    </details>
    <textarea
      rows="4"
      v-model="input"
      placeholder="例如：将第一镜修改为航拍远景"
      @input="infer"
      :disabled="busy"
    />
    <button v-if="busy" @click="controller?.abort()">处理中 · 取消请求</button>
    <button v-else class="black" @click="generate">
      <Sparkles />{{ rows.length ? "重新生成" : "生成建议" }}
    </button>
    <strong role="alert" v-if="error">{{ error }}</strong>
    <div v-for="r in rows" class="stack field">
      <label
        ><input type="checkbox" v-model="r.checked" />{{ r.label }} ·
        {{ actions[task] }}</label
      >
      <small>原稿　{{ r.before || "空白 / 新建" }}</small
      ><textarea rows="2" v-model="r.after" />
    </div>
    <div v-if="rows.length" class="row save">
      <button :disabled="busy" @click="rows = []">放弃</button
      ><button
        class="black"
        :disabled="busy || !chosenRows.length"
        @click="apply"
      >
        应用 {{ chosenRows.length }} 项修改
      </button>
    </div>
  </section>
</template>
<style scoped>
.assistant input:not([type="checkbox"]) {
  width: 100%;
  border: 1px solid var(--line);
  padding: 6px;
}
.assistant .field {
  margin: 0;
}
.assistant small {
  white-space: pre-wrap;
}
.assistant select {
  flex: 1;
}
</style>
