<script setup lang="ts">
import { computed, ref, onUnmounted, nextTick } from "vue";
import GuidePreview from "./GuidePreview.vue";
import { localModel, outline, sketch, recommend } from "../../services/guide";
import { useRouter } from "vue-router";
import {
  Sparkles,
  X,
  ArrowRight,
  Check,
  ArrowLeft,
  FileText,
  PenLine,
} from "lucide-vue-next";
import { useStudio } from "../../store";
import { rights } from "../../api/projectRoles";
import { flush } from "../../api/workspace";
import { demo } from "../../api/client";
import { documentOf, type Shot, type Doc } from "../../service";
import { effectiveDirections } from "../../services/directions";
import {baseline} from "../../services/scriptSync";
import {assetText,linkMentioned} from "../../services/entities";
import {
  styles,
  payload,
  localStory,
  parseStory,
  type Brief,
} from "../../services/storyStarter";
import { options, request, providers,serverJson } from "../../services/ai";
const props = defineProps<{
  projectId: string;
  welcomeName?: string;
  scriptText?: string;
  sourceDoc?: Doc;
}>();
const store = useStudio(),
  router = useRouter();
const assetProject=computed(()=>store.d.projects.find(p=>p.id===props.projectId));
const modal = ref<HTMLDialogElement>(),
  source = ref(""),
  text = ref(""),
  script = ref(false);
const easy = ref(true),
  advanced = ref(false),
  working = ref(false),
  pictures = ref<string[]>([]),
  character = ref(""),
  topic = ref(""),
  cast = ref("");
const savedImages = new Map<string, string>();
const category = ref("全部"),
  selected = ref(styles[0].name),
  drafts = ref<Record<string, string>>({});
const groups = ["全部", ...new Set(styles.map((s) => s.group))];
const filtered = computed(() =>
  styles.filter((s) => category.value === "全部" || category.value === s.group),
);
const style = computed(() => styles.find((s) => s.name === selected.value));
const instruction = computed({
  get: () => drafts.value[selected.value] ?? style.value?.prompt ?? "",
  set: (v) => (drafts.value[selected.value] = v),
});
const platform = ref("抖音"),
  duration = ref(30),
  count = ref(6),
  engine = ref(options.provider === 1 ? 1 : 2),
  model = ref(options.model);
const rows = ref<Shot[]>([]),
  title = ref(""),
  busy = ref(false),
  saving = ref(false),
  error = ref(""),
  preview = ref(false),
  pendingId = ref("");
const total = computed(() =>
  Number(rows.value.reduce((a, r) => a + Number(r.sec), 0).toFixed(2)),
);
const generated = ref<{ style: string; duration: number; ai: boolean; sourceId?:string }>();
const origin = computed(() => (script.value ? text.value : source.value));
let controller: AbortController | undefined;
onUnmounted(() => controller?.abort());
function show() {
  if (!source.value && !text.value && !rows.value.length && props.scriptText) {
    text.value = props.scriptText;
    script.value = true;
  }
  modal.value?.showModal();
}
function close() {
  if (saving.value || working.value) return;
  controller?.abort();
  modal.value?.close();
}
function choose(name: string) {
  selected.value = name;
  error.value = "";
}
async function generate() {
  if (busy.value) return;
  error.value = "";
  if (easy.value) {
    const picked = recommend(origin.value);
    selected.value = picked.name;
    count.value = 6;
    duration.value = 30;
  }
  if (engine.value === 1 && !model.value.trim()) {
    error.value = "请填写模型名称";
    return;
  }
  if (!origin.value.trim()) {
    error.value = "请先填写主题或脚本";
    return;
  }
  if (!style.value && !instruction.value.trim()) {
    error.value = "请填写自定义提示词";
    return;
  }
  if (
    !Number.isInteger(count.value) ||
    count.value < 2 ||
    count.value > 12 ||
    !Number.isInteger(duration.value) ||
    duration.value < count.value ||
    duration.value > 600
  ) {
    error.value = "镜头数需为 2–12，目标时长至少每镜 1 秒，最多 600 秒";
    return;
  }
  if (script.value && text.value.length > 10000) {
    error.value = "请将脚本分段，每次不超过 10000 字";
    return;
  }
  if (rows.value.length && !confirm("重新生成将替换预览中的修改，继续吗？"))
    return;
  const brief: Brief = {
    source: origin.value.trim(),
    script: script.value,
    style: selected.value,
    instruction: [
      easy.value ? style.value?.prompt : instruction.value.trim(),
      character.value.trim(),
      easy.value ? "优先采用单人手机拍摄，写清手机位置、拍摄对象与动作。" : "写清机位、拍摄对象与具体动作。",
      script.value && props.sourceDoc ? effectiveDirections(props.sourceDoc).map(f=>f.name+"："+f.value).join("；") : "",
      script.value&&props.sourceDoc?assetText(assetProject.value,props.sourceDoc).join("；"):"",
    ]
      .filter(Boolean)
      .join("。"),
    look: style.value?.look ?? "",
    platform: platform.value,
    count: count.value,
    duration: duration.value,
  };
  busy.value = true;
  controller = new AbortController();
  try {
    if(engine.value===3&&!confirm("向服务端默认文本模型发送主题、脚本、创作设定与提示词生成分镜？"))return;
    const using = engine.value===3?"server":
      engine.value === 2
        ? await localModel(controller.signal, model.value)
        : engine.value === 1
          ? model.value.trim()
          : "";
    if (controller.signal.aborted) return;
    const result = engine.value===3 ? await serverJson(payload(brief),controller.signal,v=>parseStory(brief,v)) : using
      ? await request(
          "storyboards/generate",
          payload(brief),
          using,
          controller.signal,
          (v) => parseStory(brief, v),
          true,
        )
      : easy.value
        ? outline(brief)
        : localStory(brief);
    topic.value = brief.source.slice(0, 120);
    cast.value =
      character.value.trim() ||
      (brief.style === "旅行纪实"
        ? "同一位主角，深蓝背包、暖色外套，造型一致"
        : "始终保留同一主体的外观、色彩与材质");
    advanced.value = !easy.value;
    savedImages.clear();
    pictures.value = result.map((r, i) => sketch(i, r, brief.style));
    if (controller.signal.aborted) return;
    generated.value = {
      style: brief.style,
      duration: brief.duration,
      ai: !!using,
        sourceId: brief.script ? props.sourceDoc?.id : undefined,
    };
    for(const s of result) linkMentioned(assetProject.value,s);
    rows.value = result;
    title.value = brief.source.split("\n")[0].slice(0, 36);
    preview.value = true;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function save() {
  if (saving.value || working.value) return;
  error.value = "";
  saving.value = true;
  try {
    const project = store.d.projects.find((p) => p.id === props.projectId);
    if (!project || project.archived || !rights(project).edit)
      throw Error("当前项目不可编辑");
    if (!pendingId.value) {
      if (
        !title.value.trim() ||
        rows.value.some(
          (r) =>
            !r.title.trim() ||
            !r.desc.trim() ||
            !(r.sec >= 0.1 && r.sec <= 3600),
        )
      )
        throw Error("请填写名称、镜头标题、画面动作和有效时长");
      const shots = JSON.parse(JSON.stringify(rows.value)) as Shot[];
      for (const [i, r] of shots.entries()) {
        const url = pictures.value[i];
        if (!url) continue;
        let asset = savedImages.get(url);
        if (!asset) {
          const blob = await (await fetch(url)).blob();
          const suffix =
            blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1];
          const kind = r.imageHistory.length ? "AI画面" : "构图示意";
          asset = await store.upload(
            new File([blob], kind + "-" + (i + 1) + "." + suffix, {
              type: blob.type,
            }),
          );
          if (!asset) throw Error("画面保存失败，请重试");
          store.d.catalog[asset].details["画面来源"]=kind;
          savedImages.set(url, asset);
        }
        r.images = [asset];
        r.rev = 0;
        if (r.imageHistory.length) r.imageHistory[0].assetId = asset;
        else r.imageHistory.push({assetId:asset,at:Date.now(),source:"构图示意",prompt:r.prompt,reference:""});
      }
      const board = documentOf(title.value.trim(), project.id, "分镜", shots);
      board.hidden = ["dialogue"];
      const scriptDoc = documentOf(board.name + " · 脚本", project.id, "脚本");
      scriptDoc.dual = true;
      scriptDoc.body = shots
        .map((s) => s.voice.trim().replace(/[\r\n]+/g, " "))
        .join("\n");
      scriptDoc.visual = shots
        .map((s) => s.desc.trim().replace(/[\r\n]+/g, " "))
        .join("\n");
      pendingId.value = board.id;
      board.sourceScriptId = generated.value?.sourceId ?? scriptDoc.id;
      if(!generated.value?.sourceId) board.syncState=baseline(scriptDoc,board);
      store.d.docs.unshift(board, scriptDoc);
      store.log("创建脚本与分镜 · " + board.name);
      await nextTick();
    }
    if (!demo) await flush(store.d);
    else if (store.error) throw Error(store.error);
    modal.value?.close();
    await router.push("/board/" + pendingId.value);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <button
    v-if="welcomeName"
    @click="show"
    :title="'在「' + welcomeName + '」中创建分镜'"
  >
    <b><Sparkles /></b>
    <div>
      <small>01　{{ welcomeName }}</small
      >一句话生成分镜
    </div>
  </button>
  <button v-else class="soft starter" @click="show"><Sparkles />AI 分镜</button>
  <Teleport to="body"
    ><dialog
      ref="modal"
      aria-label="AI 分镜创作"
      @cancel.prevent="close"
      @keydown.stop
    >
      <header>
        <Sparkles /><b>AI 分镜</b
        ><span>{{ preview ? "02　检查脚本与镜头" : "01　创作要求" }}</span
        ><button
          aria-label="关闭创作"
          @click="close"
          :disabled="saving || working"
        >
          <X />
        </button>
      </header>
      <div class="scroll" :key="Number(preview)">
        <fieldset
          v-if="!preview"
          :disabled="busy"
          class="brief"
          :class="{ simple: easy }"
        >
          <div class="line method">
            <b>{{ easy ? "用一句话开始" : "自定义创作要求" }}</b>
            <button
              class="soft"
              @click="
                if (easy && engine === 2) engine = 0;
                else if (!easy && engine === 0) engine = 2;
                easy = !easy;
                error = '';
              "
            >
              {{ easy ? "自选风格与参数" : "返回新手创作" }}
            </button>
          </div>
          <section>
            <div class="seg">
              <button :aria-pressed="!script" @click="script = false">
                <PenLine />从主题开始</button
              ><button :aria-pressed="script" @click="script = true">
                <FileText />粘贴脚本
              </button>
            </div>
            <label v-if="script"
              >已有脚本<textarea
                v-model="text"
                maxlength="10000"
                rows="6"
                placeholder="粘贴脚本或大纲，保留原文顺序拆镜"
              ></textarea>
            </label>
            <label v-else
              >想拍什么？<textarea
                v-model="source"
                maxlength="500"
                rows="4"
                placeholder="例如，跟着第一班列车去海边，记录独自旅行的一天"
              ></textarea>
            </label>
            <template v-if="easy">
              <button
                v-if="!script && !source"
                class="example"
                @click="source = '记录独自旅行的一天'"
              >
                试试「记录独自旅行的一天」
              </button>
              <p class="summary">
                {{
                  origin.trim() ? recommend(origin).name : "自动匹配风格"
                }}　·　6 个镜头　·　30 秒　·　自动配字幕
              </p>
            </template>
            <div v-else class="params">
              <label
                >目标平台<select v-model="platform">
                  <option
                    v-for="p in [
                      '抖音',
                      '小红书',
                      'B 站',
                      '视频号',
                      'YouTube',
                      '通用',
                    ]"
                  >
                    {{ p }}
                  </option>
                </select></label
              >
              <label
                >时长（秒）<input
                  type="number"
                  min="2"
                  max="600"
                  v-model.number="duration"
              /></label>
              <label
                >镜头数<input
                  type="number"
                  min="2"
                  max="12"
                  v-model.number="count"
              /></label>
            </div>
            <details :open="!easy||!demo">
              <summary>模型和主角设置</summary>
              <label
                >主角特征（选填）<input
                  v-model="character"
                  placeholder="例如，短发女生，橙色外套、深蓝背包"
                  maxlength="300"
              /></label>
              <label
                >生成方式<select v-model="engine">
                  <option v-if="!demo" :value="3">服务端默认 · 云端 AI</option><option :value="2">自动 · 优先本机 AI</option>
                  <option :value="0">离线模板</option>
                  <option :value="1">{{ providers[1] }} · 本地模型</option>
                </select></label
              >
              <label v-if="engine === 1"
                >模型名称<input v-model="model"
              /></label>
              <small>{{
                engine===3?"确认后向服务端配置的云端文本模型发送创作内容。":engine
                  ? "主题、脚本和提示词将发送给本机 Ollama，请先启动已安装的模型。"
                  : "离线模式按模板编排，补充要求写入画面提示词，不调用 AI。平台偏好仅用于模型生成。"
              }}</small>
            </details>
            <small v-if="engine===3">使用服务端默认云端模型生成脚本和分镜。</small><small v-else-if="engine === 2"
              >点击生成后优先使用本机 Ollama
              生成脚本，未检测到支持的模型时使用离线示例。</small
            >
            <small v-else-if="easy">{{
              engine
                ? "本机 Ollama 将根据内容编写脚本。"
                : "当前使用离线示例，构图仅示意拍摄距离。可在模型设置中启用本机 AI。"
            }}</small>
          </section>
          <section v-if="!easy">
            <div class="line">
              <b>提示词风格</b
              ><button
                class="custom"
                :aria-pressed="!style"
                @click="choose('自由创作')"
              >
                <PenLine />自己写
              </button>
            </div>
            <nav>
              <button
                v-for="g in groups"
                :aria-pressed="category === g"
                @click="category = g"
              >
                {{ g }}
              </button>
            </nav>
            <div class="cards">
              <button
                v-for="s in filtered"
                :key="s.name"
                :aria-pressed="s.name === selected"
                @click="choose(s.name)"
              >
                <b>{{ s.name }}</b
                ><Check v-if="s.name === selected" /><small>{{ s.look }}</small>
              </button>
            </div>
            <div class="line">
              <b>{{ selected }} · 提示词</b
              ><button v-if="style" @click="instruction = style.prompt">
                恢复模板
              </button>
            </div>
            <textarea
              aria-label="创作提示词"
              v-model="instruction"
              rows="4"
              maxlength="2000"
              placeholder="写下叙事节奏、画面风格、角色或特别要求"
            ></textarea>
          </section>
        </fieldset>
        <fieldset v-else :disabled="saving || !!pendingId">
          <div class="line">
            <label>作品名称<input v-model="title" maxlength="120" /></label
            ><b>{{ rows.length }} 镜 · {{ total }} 秒</b>
          </div>
          <p>
            {{ generated?.ai ? "模型生成" : "离线模板" }} ·
            {{ generated?.style }} · 确认后新建两个文档，原稿保留。{{
              total !== generated?.duration ? "当前合计与目标时长不同。" : ""
            }}
          </p>
          <GuidePreview
            :project="assetProject"
            v-if="!advanced"
            :rows="rows"
            :pictures="pictures"
            :topic="topic"
            :style="generated?.style || ''"
            :character="cast"
            @busy="working = $event"
            @picture="(i, url) => (pictures[i] = url)"
          />
          <button
            class="soft"
            :disabled="working"
            @click="advanced = !advanced"
          >
            {{ advanced ? "查看样片" : "修改脚本与镜头" }}
          </button>
          <template v-if="advanced"
            ><section class="shot" v-for="(r, i) in rows" :key="r.id">
              <b>{{ String(i + 1).padStart(2, "0") }}</b>
              <div>
                <div class="spec">
                  <label>标题<input v-model="r.title" /></label
                  ><label>景别<input v-model="r.size" /></label
                  ><label>运镜<input v-model="r.camera" /></label
                  ><label
                    >秒<input
                      type="number"
                      min=".1"
                      max="3600"
                      step=".1"
                      v-model.number="r.sec"
                  /></label>
                </div>
                <div class="copy">
                  <label
                    >脚本 / 旁白<textarea rows="2" v-model="r.voice" /></label
                  ><label>画面动作<textarea rows="2" v-model="r.desc" /></label>
                </div>
                <details>
                  <summary>画面提示词</summary>
                  <textarea
                    aria-label="画面提示词"
                    v-model="r.prompt"
                    rows="2"
                  />
                </details>
              </div></section
          ></template>
        </fieldset>
      </div>
      <footer>
        <strong v-if="error" role="alert">{{ error }}</strong>
        <button v-if="busy" @click="controller?.abort()">取消生成</button>
        <template v-else-if="preview"
          ><button
            v-if="!pendingId"
            :disabled="working || saving"
            @click="
              preview = false;
              error = '';
            "
          >
            <ArrowLeft />返回调整</button
          ><button class="black" :disabled="saving || working" @click="save">
            {{ saving ? "正在保存…" : pendingId ? "重试保存" : "创建脚本与分镜"
            }}<Check /></button
        ></template>
        <template v-else
          ><button v-if="rows.length" @click="preview = true">上次预览</button
          ><button class="black" @click="generate">
            {{
              (engine === 1 || engine===3)
                ? "AI 生成分镜"
                : easy || engine === 2
                  ? "生成分镜样片"
                  : "预览离线模板"
            }}<ArrowRight /></button
        ></template>
      </footer></dialog
  ></Teleport>
</template>
<style scoped>
dialog {
  padding: 0;
  border: none;
  border-radius: 16px;
  width: min(940px, 96vw);
  max-width: 96vw;
  max-height: 94dvh;
  color: #222320;
  box-shadow: 0 24px 90px #10130f38;
}
dialog[open] {
  display: flex;
  flex-direction: column;
}
dialog::backdrop {
  background: #15171162;
}
header,
footer,
.line,
nav,
.seg {
  display: flex;
  align-items: center;
  gap: 9px;
}
header,
footer {
  padding: 15px 24px;
  border-bottom: 1px solid var(--line);
  flex-wrap: wrap;
}
header b {
  font-size: 17px;
}
header span {
  color: #73746e;
}
header button,
footer .black {
  margin-left: auto;
}
footer {
  border: 0;
  border-top: 1px solid var(--line);
}
footer strong {
  color: #a33916;
  max-width: 100%;
  white-space: normal;
}
.scroll {
  overflow: auto;
  overscroll-behavior: contain;
}
fieldset {
  border: 0;
  margin: 0;
  padding: 24px;
  min-width: 0;
}
.brief,
.cards,
.params,
.copy,
.spec {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.brief {
  gap: 30px;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
}
.seg {
  background: #f1f1ec;
  border-radius: 9px;
  padding: 4px;
}
.seg button {
  flex: 1;
}
.seg button[aria-pressed="true"] {
  background: white;
  box-shadow: 0 2px 6px #2221;
}
label {
  display: block;
  font-weight: 600;
  margin-top: 14px;
}
.line label {
  margin: 0;
  flex: 1;
}
input,
textarea,
select {
  display: block;
  width: 100%;
  border: 1px solid #dadbd6;
  border-radius: 7px;
  background: #fff;
  padding: 10px;
  font-weight: 400;
  margin-top: 6px;
  resize: vertical;
}
small,
p {
  font-size: 12px;
  color: #676963;
  margin: 9px 0;
  white-space: normal;
}
.params {
  grid-template-columns: 1.3fr 1fr 1fr;
}
.line {
  justify-content: space-between;
}
.line b {
  font-size: 14px;
}
nav {
  margin: 6px 0;
  gap: 3px;
  flex-wrap: wrap;
}
nav button[aria-pressed="true"],
.custom[aria-pressed="true"] {
  background: #222;
  color: white;
}
.cards {
  gap: 7px;
  margin: 10px 0;
}
.cards button {
  display: block;
  position: relative;
  text-align: left;
  border: 1px solid #dedfd9;
  padding: 9px 11px;
  white-space: normal;
}
.cards button[aria-pressed="true"] {
  border-color: #373932;
  background: #f4f4ee;
  box-shadow: inset 0 0 0 1px #373932;
}
.cards svg {
  position: absolute;
  right: 9px;
  top: 9px;
}
.cards small {
  margin: 3px 0 0;
  font-size: 11px;
}
.shot {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 16px;
  border-top: 1px solid var(--line);
  padding: 14px 0;
}
.shot > b {
  font-size: 20px;
  color: #878982;
}
.spec {
  grid-template-columns: 2fr 1fr 1fr 80px;
}
.spec label {
  margin: 0;
}
summary {
  cursor: pointer;
  margin-top: 9px;
}
@media (max-width: 740px) {
  fieldset,
  header,
  footer {
    padding: 14px;
  }
  .brief,
  .copy {
    grid-template-columns: 1fr;
  }
  .spec {
    grid-template-columns: 1fr 1fr;
  }
  .shot {
    gap: 6px;
  }
  .starter {
    padding: 4px;
  }
}
fieldset {
  color: #242423;
}
.cards button small {
  line-height: 1.55;
}
.method {
  grid-column: 1/-1;
}
.brief.simple {
  display: block;
  max-width: 650px;
  width: 100%;
  margin: auto;
  padding: 24px 30px;
}
.simple .method {
  margin-bottom: 18px;
}
.method b {
  font-size: 18px;
}
.summary {
  background: #f5f5ef;
  color: #32372e;
  padding: 12px;
  border-radius: 8px;
  font-size: 13px;
}
.example {
  color: #315e81;
  padding-left: 0;
}
.simple textarea {
  font-size: 16px;
}
@media (max-width: 550px) {
  .brief.simple {
    padding: 14px;
  }
  .method b {
    font-size: 15px;
  }
}
</style>
