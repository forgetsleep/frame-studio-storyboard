<script setup lang="ts">
import { computed, ref, onUnmounted } from "vue";
import { id, type Doc, type Shot, type Direction } from "../service";
import { useStudio } from "../store";
import { sourceScript, suggestions } from "../services/directions";
import {demo} from "../api/client";
import { options, providers, request } from "../services/ai";
const props = defineProps<{ doc: Doc; shot?: Shot; readonly: boolean }>();
const emit = defineEmits<{ beforeChange: [] }>();
const store = useStudio();
const dialog = ref<HTMLDialogElement>();
const scripts = computed(() =>
  store.d.docs.filter(
    (d) => d.type === "脚本" && d.parent === props.doc.parent,
  ),
);
const source = computed(() =>
  props.shot ? sourceScript(props.doc, scripts.value) : props.doc,
);
const fields = computed(() => source.value?.directions ?? []);
const name = ref(""),
  goal = ref(""),
  error = ref(""),
  pending = ref<Direction[]>([]),
  busy = ref(false);
const presets: Record<string, string> = {
  环境: "时间、地点、天气与空间氛围",
  灯光: "光源方向、明暗对比，例：窗边自然侧光",
  背景音乐: "乐器、节奏与进入时机，例：推门后钢琴淡入",
  环境音: "环境底声和关键音效",
  色调: "主色、饱和度和色彩变化",
  节奏: "希望观众何时紧张、何时放松",
  镜头衔接: "例：用相同动作连接前后两镜，或让下一镜的声音提前进入",
};
function add(label: string, value = "") {
  label = label.trim();
  if (props.readonly || props.shot || !label) return;
  if (fields.value.some((f) => f.name === label)) {
    error.value = "已有同名设定";
    return;
  }
  (props.doc.directions ??= []).push({ id: id(), name: label, value });
  name.value = error.value = "";
  pending.value = pending.value.filter((f) => f.name !== label);
  store.touch(props.doc, "添加创作设定");
}
function remove(f: Direction) {
  if (
    props.readonly ||
    props.shot ||
    !confirm(
      "移除「" +
        f.name +
        "」？关联分镜将不再显示此项，重新添加同名字段不会恢复原有覆盖。",
    )
  )
    return;
  props.doc.directions = fields.value.filter((x) => x.id !== f.id);
  store.touch(props.doc, "移除创作设定");
}
function link(e: Event) {
  const select = e.target as HTMLSelectElement;
  if (
    props.readonly ||
    (props.doc.sourceScriptId &&
      !confirm(
        "切换后将按新脚本显示设定。原有逐镜修改仅在重新关联原脚本时生效。",
      ))
  ) {
    select.value = props.doc.sourceScriptId ?? "";
    return;
  }
  props.doc.syncState = undefined;
  props.doc.sourceScriptId = select.value || undefined;
  store.touch(props.doc, "调整关联脚本");
}
let editing = "";
function override(f: Direction, value?: string | null, typing = false) {
  const shot = props.shot;
  if (!shot || props.readonly) return;
  const first = !typing || editing !== f.id;
  if (first) emit("beforeChange");
  editing = typing ? f.id : "";
  // Copy on write because duplicated shots can share nested objects.
  const next = { ...shot.directions };
  if (value === undefined) delete next[f.id];
  else next[f.id] = value;
  shot.directions = next;
  store.touch(props.doc, first ? "调整镜头设定" : "");
}
let controller: AbortController | undefined;
onUnmounted(() => controller?.abort());
async function design() {
  if (busy.value || props.readonly || !options.provider) return;
  const current = (controller = new AbortController());
  busy.value = true;
  error.value = "";
  pending.value = [];
  try {
    const result = await request(
      "creative-plan",
      {
        instruction:
          '根据脚本和用户要求确定全局创作字段的数量和内容，给出可执行建议，省略无关项和已有项。只返回 JSON {"fields":[{"name":"字段名","value":"具体建议"}]}',
        input: goal.value,
        body: props.doc.body,
        visual: props.doc.dual ? props.doc.visual : "",
        existing: fields.value,
      },
      options.model,
      current.signal,
      (v) => suggestions(v, fields.value),
      options.provider === 1,
    );
    if (!current.signal.aborted) pending.value = result;
  } catch (e) {
    if (!current.signal.aborted) error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <button @click="dialog?.showModal()">
    创作设定{{ fields.length ? " · " + fields.length : "" }}
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="directions"
      @close="controller?.abort()"
      @keydown.stop
    >
      <header class="row">
        <strong class="grow"
          >{{ shot ? "镜头 " + (doc.shots.indexOf(shot) + 1) : "脚本" }} ·
          创作设定</strong
        ><button @click="dialog?.close()">完成</button>
      </header>
      <template v-if="shot">
        <label
          >关联脚本
          <select
            :value="doc.sourceScriptId || ''"
            :disabled="readonly"
            @change="link"
          >
            <option value="">不关联</option>
            <option
              v-if="doc.sourceScriptId && !source"
              :value="doc.sourceScriptId"
            >
              原脚本不可用
            </option>
            <option v-for="d in scripts" :key="d.id" :value="d.id">
              {{ d.name }}
            </option>
          </select>
        </label>
        <p>
          {{
            source
              ? fields.length
                ? "沿用项随脚本更新。单独修改和停用只影响当前镜头。"
                : "请在关联脚本的「创作设定」中添加字段。"
              : "可关联同一项目中的脚本，沿用其环境、音乐与灯光等设定。"
          }}
        </p>
      </template>
      <template v-else>
        <p>
          按需添加，全部可选。关联分镜会沿用这些设定，音乐与灯光仅作创作指导。
        </p>
        <div v-if="!readonly" class="choices">
          <template v-for="(_, key) in presets"
            ><button
              v-if="!fields.some((f) => f.name === key)"
              @click="add(key)"
            >
              ＋ {{ key }}
            </button></template
          >
        </div>
        <form v-if="!readonly" class="row" @submit.prevent="add(name)">
          <input
            class="grow"
            maxlength="40"
            placeholder="自定义字段，如产品质感"
            v-model="name"
          /><button :disabled="!name.trim()">添加</button>
        </form>
      </template>
      <section v-for="f in fields" :key="f.id">
        <div class="row">
          <strong class="grow">{{ f.name }}</strong>
          <button v-if="!shot && !readonly" @click="remove(f)">移除</button>
          <select
            v-if="shot"
            :aria-label="f.name + '使用方式'"
            :disabled="readonly"
            :value="
              shot.directions?.[f.id] === undefined
                ? 'inherit'
                : shot.directions[f.id] === null
                  ? 'off'
                  : 'local'
            "
            @change="
              override(
                f,
                ($event.target as HTMLSelectElement).value === 'local'
                  ? f.value
                  : ($event.target as HTMLSelectElement).value === 'off'
                    ? null
                    : undefined,
              )
            "
          >
            <option value="inherit">沿用脚本</option>
            <option value="local">单独修改</option>
            <option value="off">本镜停用</option>
          </select>
        </div>
        <textarea
          v-if="!shot"
          rows="2"
          :aria-label="f.name"
          v-model="f.value"
          :readonly="readonly"
          :placeholder="presets[f.name] || '填写创作要求'"
          @change="store.touch(doc, '修改创作设定')"
        />
        <template v-else>
          <p>脚本 · {{ f.value || "未填写" }}</p>
          <textarea
            v-if="typeof shot.directions?.[f.id] === 'string'"
            rows="2"
            :aria-label="f.name"
            :value="shot.directions[f.id]!"
            :readonly="readonly"
            @input="override(f, ($event.target as HTMLTextAreaElement).value, true)"
            @blur="editing = ''"
          />
        </template>
      </section>
      <details v-if="!shot && !readonly">
        <summary>AI 设计字段与内容</summary>
        <label v-if="!demo">文本服务<select aria-label="创作设定模型" v-model="options.provider"><option v-for="(item,i) in providers" :value="i">{{item}}</option></select></label>
        <p v-if="!options.provider">
          选择文本服务后即可生成建议。也可以直接手动添加。
        </p>
        <template v-else>
          <textarea
            v-model="goal"
            placeholder="例如，只用手机拍摄，帮我设计灯光和环境声"
          />
          <p>
            将发送脚本、已有设定与要求至 {{ providers[options.provider] }}
            {{ options.provider===4?"":" · "+options.model }}，建议需逐条采纳。
          </p>
          <button :disabled="busy" @click="design">
            {{ busy ? "设计中…" : "生成建议" }}
          </button>
        </template>
        <section v-for="f in pending" :key="f.id">
          <strong>{{ f.name }}</strong>
          <p>{{ f.value }}</p>
          <button @click="add(f.name, f.value)">采纳</button>
        </section>
      </details>
      <p role="alert" v-if="error">{{ error }}</p>
    </dialog>
  </Teleport>
</template>
<style scoped>
.directions {
  width: min(560px, 94vw);
  max-height: 82vh;
  margin: auto;
  padding: 0 24px 24px;
  border: none;
  border-radius: 16px;
  color: #252d29;
  overflow: auto;
  overflow-wrap: anywhere;
}
.directions::backdrop {
  background: #101a1866;
}
header {
  position: sticky;
  top: 0;
  background: white;
  padding: 16px 0;
  font-size: 17px;
}
p {
  color: #59665f;
  line-height: 1.65;
  white-space: pre-wrap;
  margin: 8px 0;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.choices button {
  background: #edf5f0;
  color: #23583f;
}
form,
section,
details {
  margin-top: 14px;
}
section,
details {
  border-top: 1px solid #e5eae6;
  padding-top: 12px;
}
input,
textarea,
select {
  border: 1px solid #d7dfda;
  border-radius: 8px;
  padding: 9px;
  min-width: 0;
  max-width: 100%;
}
textarea {
  width: 100%;
  resize: vertical;
  margin-top: 6px;
  line-height: 1.6;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
[role="alert"] {
  color: #a03827;
}
</style>
