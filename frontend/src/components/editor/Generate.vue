<script setup lang="ts">
import AreaPicker from './AreaPicker.vue'
import {loadImage} from "./drawing"
import {patchImage} from './region'
import {watch} from 'vue'
import { sketch } from "../../services/guide";
import { computed, ref, nextTick, onUnmounted } from "vue";
import { Plus, Send } from "lucide-vue-next";
import type { Shot } from "../../service";
import { useStudio } from "../../store";
import { src, read } from "../../storage/media";
import { request, listProviders } from "../../services/ai";
import ModelCenter from "../ai/ModelCenter.vue"
import {user} from "../../api/auth"
import { describeFieldValue, loadFieldOptions } from "../../api/fieldOptions";
void loadFieldOptions();
const {
  shot: s,
  ratio,
  shots,
} = defineProps<{ shot: Shot; ratio?: string; shots: Shot[] }>();
const emit = defineEmits<{ use: [key: File] }>();
const store = useStudio(),
  d = store.d,
  model = ref(""),
  busy = ref(false),
  supports = ref(false);
const local = computed(() => model.value === "本机 SDXL");
const strength = ref(80);
const configure=ref(false)
window.addEventListener("drawing-model-change",models)
onUnmounted(()=>window.removeEventListener("drawing-model-change",models))
const available = ref<Awaited<ReturnType<typeof listProviders>>>([]);
const discover = new AbortController();
const loadingModels = ref(false);
const broken = ref(new Set<string>());
async function models() {
  loadingModels.value = true;
  try {
    available.value = (await listProviders(discover.signal)).filter(
      (p) => p.kind === "image",
    );
    model.value = available.value[0]?.name || "";
    supports.value = false;
  } catch {
    model.value = "";
  } finally {
    loadingModels.value = false;
  }
}
void models();
const linked = computed(() => {
  const result = new Set<string>();
  for (const [name, k] of Object.entries(s.mentions || {}))
    if (s.prompt.includes("@" + name) && d.catalog[k]) result.add(k);
  for (const k of d.assets) {
    const name = d.catalog[k].name;
    if (name && s.prompt.includes("@" + name) && !s.mentions?.[name])
      result.add(k);
  }
  return [...result];
});
const refs = computed(() => [
  ...new Set(
    [
      s.reference,
      ...linked.value.flatMap((k) => [k, ...d.catalog[k].refs]),
    ].filter(Boolean),
  ),
]);
// 画面描述作为上下文自动带给 AI，用户只在聊天框里说改动。
const prompt = computed(() =>
  [
    s.desc && !s.prompt.includes(s.desc.replace(/[，。；]+$/u, ""))
      ? s.desc
      : "",
    (s.prompt || s.desc || s.title).trim().replace(/[，。；]+$/u, ""),
    s.cast,
    // 景别/运镜自写选项带说明进生成 prompt（第三批），预置只写值。
    describeFieldValue("size", s.size),
    s.angle,
    describeFieldValue("camera", s.camera),
    // 自定义单选字段值+说明同样进 prompt。
    ...((d.docs.find((doc) => doc.shots.some((x) => x.id === s.id))?.customFields || [])
      .map((f) => {
        const v = s.customValues?.[f.id];
        return v ? f.name + "：" + describeFieldValue("custom:" + f.name.trim(), v) : "";
      })),
    s.style === "自定义风格" ? s.custom : s.style,
    ...linked.value.map((k) => Object.values(d.catalog[k].details).join("，")),
  ]
    .filter(Boolean)
    .join("，")
    .replace(/。 ，|。，/g, "，")
    .split("，")
    .map((v) => v.trim())
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .join("，"),
);
async function reference(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) s.reference = await store.upload(f);
}
async function dataURL(key: string) {
  const b = await read(key);
  if(!["image/png","image/jpeg","image/webp"].includes(b.type)){
    const image=await loadImage(key)
    const canvas=document.createElement("canvas")
    canvas.width=image.width
    canvas.height=image.height
    canvas.getContext("2d")!.drawImage(image,0,0,canvas.width,canvas.height)
    return canvas.toDataURL("image/png")
  }
  return new Promise<string>((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result));
    reader.onerror = fail;
    reader.readAsDataURL(b);
  });
}
let controller: AbortController;
onUnmounted(() => {
  controller?.abort();
  discover.abort();
});
const sourceId = ref(s.images[s.rev] ? s.id : "");
const baseFrame = computed(() => shots.find((x) => x.id === sourceId.value));
const baseImage = computed(() => baseFrame.value?.images[baseFrame.value.rev]);
const sourceLabel = computed(() =>
  baseFrame.value
    ? "镜头 " + (shots.indexOf(baseFrame.value) + 1) + " / " + shots.length
    : "空白画布",
);
const picking=ref(false)
const region=ref<number[]>([])
const outline=ref<number[]>([])
function selectArea(v:number[],path:number[]=[]){
  outline.value=path
  region.value=v.some(Boolean)||path.length?v:[]
  picking.value=false
}
watch(baseImage,()=>selectArea([]))

// ---- AI 聊天：消息即修改要求，生成预览后由用户在画布上确认应用 ----
type ChatMessage = { id: number; role: "user" | "ai" | "error"; text: string; retry?: string };
const messages = ref<ChatMessage[]>([]);
const draft = ref("");
const chatBox = ref<HTMLElement>();
let messageSeq = 0;
function pushMessage(role: ChatMessage["role"], text: string, retry?: string) {
  messages.value.push({ id: ++messageSeq, role, text, retry });
  void nextTick(() => chatBox.value?.scrollTo({ top: chatBox.value.scrollHeight }));
  return messages.value[messages.value.length - 1];
}
async function send(retryText?: string) {
  const instruction = (retryText ?? draft.value).trim();
  if (!instruction || busy.value || s.locked) return;
  if (!retryText) draft.value = "";
  pushMessage("user", instruction);
  const status = pushMessage("ai", "已收到，正在按你的要求生成预览…");
  try {
    const outcome = model.value ? await run(instruction) : await sketchPreview(instruction);
    status.text = outcome === "cancelled"
      ? "已取消发送，没有生成。"
      : "预览已生成，在画布上确认后应用；不满意可以继续告诉我怎么改。";
  } catch (e) {
    const text = (e as Error).message || "生成失败";
    messages.value = messages.value.filter((m) => m.id !== status.id);
    pushMessage("error", controller?.signal.aborted ? "已取消生成。" : "生成失败：" + text, instruction);
  }
}
async function sketchPreview(instruction: string) {
  busy.value = true;
  try {
    const blob = await (
      await fetch(sketch(Math.max(0, shots.indexOf(s)), s, [prompt.value, instruction].filter(Boolean).join("。")))
    ).blob();
    if (!discover.signal.aborted)
      emit("use", new File([blob], "构图示意.png", { type: blob.type }));
    return "done" as const;
  } finally {
    busy.value = false;
  }
}
async function run(instruction: string) {
  const area=[...region.value]
  if (!prompt.value.trim() && !instruction) throw Error("请先填写镜头描述")
  const useRefs=supports.value && refs.value.length>0 && !available.value.some(m=>m.name===model.value && m.references===false)

  const source = baseImage.value;
  if (sourceId.value && !source) throw Error("请重新选择起始画面");

  if (
    !local.value && !confirm(
      "将向 " +
        model.value +
        " 发送镜头描述" +
        (source ? "、已保存的" + sourceLabel.value + "画面" : "") +
        (useRefs ? "和所选参考图" : "") + (area.length ? "（发送整张底图，仅合成框内结果）" : "") +
        "，生成 1 张图片可能产生费用。继续吗？",
    )
  )
    return "cancelled" as const;
  busy.value = true;
  controller = new AbortController();
  try {
    const payload = {
      prompt: [prompt.value, instruction && "修改要求：" + instruction].filter(Boolean).join("。"),
      continuity: local.value && !area.length && s.roleProfile
        ? [s.roleProfile.appearance,s.roleProfile.style].filter(Boolean).join("，")
        : undefined,
      negative: s.negative,
      strength: local.value && area.length ? strength.value / 100 : undefined,
      preserveLayout: false,
      framing: local.value && !area.length ? s.size : undefined,
      angle: local.value && !area.length ? s.angle : undefined,
      outline: local.value && area.length ? outline.value : undefined,
      area: local.value ? area : undefined,
      edit: local.value && area.length
        ? instruction
        : [
        instruction,
        s.edit,
        !local.value && source && "延续原图的角色身份、服装和道具，只有明确要求时才改变。",
        useRefs && "对照参考图保持人物五官、发型、服饰配色和场景细节一致。",
        area.length && "保持整图布局、比例和透视，不要裁切。只修改以下矩形内的内容，边缘自然衔接，不画边框。以左上角为原点，横向 "+area[0]+"% 至 "+(100-area[2])+"%，纵向 "+area[1]+"% 至 "+(100-area[3])+"%。",
      ]
        .filter(Boolean)
        .join("。"),
      ratio,
      count: 1,
      references: local.value ? (!area.length && s.reference ? [await dataURL(s.reference)] : []) :
        supports.value &&
        !available.value.some(
          (m) => m.name === model.value && m.references === false,
        )
          ? await Promise.all(refs.value.slice(0, 3).map(dataURL))
          : [],
      image: source ? await dataURL(source) : undefined,
    };
    const images = await request(
      source ? "images/refine" : "images/generate",
      payload,
      model.value,
      controller.signal,
      (v) => {
        const arr = (v as { images: string[] }).images;
        if (
          !Array.isArray(arr) ||
          arr.length !== 1 ||
          arr.some((url) => !/^data:image\/(png|jpeg|webp);base64,/.test(url))
        )
          throw Error();
        return arr;
      },
    );
    for (const url of images) {
      const result = await (await fetch(url)).blob();
      const b = source && area.length && !local.value ? await patchImage(source,result,area) : result;
      const bitmap = await createImageBitmap(b);
      bitmap.close();
      if (!discover.signal.aborted)
        emit(
          "use",
          new File([b], "生成画面-" + Date.now() + "." + b.type.split("/")[1], {
            type: b.type,
          }),
        );
    }
    return "done" as const;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="stack generate">
    <div class="refBar">
      <button v-if="model && baseImage" class="soft" :disabled="busy" @click="picking=true">{{region.length?'重选区域':'局部重绘'}}</button>
      <button v-if="region.length" :disabled="busy" @click="selectArea([])">恢复整图</button>
      <label v-if="!local || (!region.length && !s.reference)" class="upload soft"
        ><Plus />{{local ? "角色参考" : "参考图"}}<input
          type="file"
          accept="image/*"
          @change="reference"
      /></label>
      <template v-if="s.reference && !region.length"
        ><img :src="src(s.reference)" alt="参考图" /><button
          @click="s.reference = ''"
        >
          移除
        </button></template
      >
      <small v-else-if="!local">可选，用于保持人物或场景一致</small>
      <small v-else-if="baseImage">{{ region.length ? "仅重绘选区，保留其余画面" : "在下方告诉 AI 想怎么改" }}</small>
    </div>
    <details v-if="local && !region.length && s.roleProfile" class="roleSummary">
      <summary>角色 · {{ s.roleProfile.name }}</summary>
      <p>{{ s.roleProfile.appearance }}</p>
      <small>当前镜头沿用角色特征{{ s.roleProfile.style ? " · "+s.roleProfile.style : "" }}</small>
    </details>
    <AreaPicker v-if="picking && baseImage" title="选择重绘范围" :allow-outline="local" :outline="outline" :image="src(baseImage)" :initial="region.length?region:[0,0,0,0]" @close="picking=false" @apply="selectArea"/>
    <label v-if="local && baseImage && region.length" class="mix8">
      <span>重绘强度 <b>{{strength}}%</b></span>
      <input type="range" min="20" max="100" step="5" v-model.number="strength" aria-label="重绘强度" :disabled="busy"/>
      <small>保留细节</small><small>重新创作</small>
    </label>
    <details open class="sourcePicker">
      <summary>
        起始画面 <b>{{ sourceId===s.id ? '当前镜头' : sourceLabel }}</b>
      </summary>
      <small v-if="sourceId && sourceId!==s.id">仅借用此图，结果仍在当前镜头预览。</small>
      <div class="strip">
        <button
          class="emptyFrame"
          :class="{ chosen: !sourceId }"
          @click="sourceId = ''"
          :disabled="busy"
        >
          空白
        </button>
        <button
          v-for="(x, i) in shots"
          :title="'从镜头 ' + (i + 1) + ' 开始'"
          :disabled="busy || !x.images[x.rev] || broken.has(x.images[x.rev])"
          :class="{
            chosen: sourceId === x.id,
          }"
          @click="sourceId = x.id"
        >
          <img
            v-if="x.images[x.rev] && !broken.has(x.images[x.rev])"
            :src="src(x.images[x.rev])"
            @error="broken.add(x.images[x.rev])"
          /><small v-else>暂无预览</small><span>{{ i + 1 }}</span>
        </button>
      </div>
    </details>
    <ModelCenter v-if="configure" drawing @close="configure=false"/>
    <div class="chatDock">
      <div ref="chatBox" class="chatMessages" aria-live="polite" aria-label="与 AI 的对话">
        <p v-if="!messages.length" class="chatHint">告诉 AI 想怎么改，例如「把背景换成黄昏，人物位置不变」。画面描述会自动作为上下文，生成后先预览、确认才应用。</p>
        <div v-for="m in messages" :key="m.id" class="chatRow" :class="m.role">
          <p>{{ m.text }}</p>
          <button v-if="m.role==='error' && m.retry" class="soft" :disabled="busy" @click="send(m.retry)">重试</button>
        </div>
      </div>
      <label v-if="model && !local && refs.length" class="chatRefs"
        ><input type="checkbox" v-model="supports" :disabled="busy" />
        随请求发送参考图（{{ Math.min(3, refs.length) }} 张）</label
      >
      <div class="chatInput">
        <textarea
          v-model="draft"
          rows="2"
          aria-label="告诉 AI 想怎么改"
          :placeholder="s.locked ? '画面已锁定' : region.length ? '描述选区里想要的画面…' : '告诉 AI 想怎么改…'"
          :disabled="busy || s.locked"
          @keydown.enter.exact.prevent="send()"
        />
        <button v-if="busy && model" class="soft" @click="controller?.abort()">
          {{ local ? "停止等待" : "取消生成" }}
        </button>
        <button
          v-else
          class="chatSend"
          :disabled="busy || loadingModels || s.locked || !draft.trim()"
          @click="send()"
        >
          <Send />发送
        </button>
      </div>
      <div class="chatMeta">
        <small>{{
          loadingModels
            ? "检测绘图服务中…"
            : local
              ? busy ? "本机正在绘制 · 通常需要约 30–60 秒" : "本机 SDXL · 生成后预览确认"
              : model
                ? (baseImage ? "以已保存的" + sourceLabel + " 为底图" : "从空白画布开始") + " · " + model
                : "未启用绘图服务 · 将生成构图示意预览"
        }}</small>
        <button class="soft" v-if="!loadingModels && !model && user?.role==='MANAGER'" @click="configure=true">配置 AI 绘图</button>
      </div>
    </div>
  </section>
</template>
<style scoped>
.roleSummary{font-size:13px;padding:10px 12px;border-radius:10px;background:#f6f6f4;margin-block:8px;overflow-wrap:anywhere}.roleSummary summary{cursor:pointer;font-weight:600}.roleSummary p{line-height:1.6;margin:8px 0}
.mix8{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:6px 0}
.mix8 span,.mix8 input{grid-column:1/-1;width:100%;accent-color:#3851a2}
.mix8 b{float:right;font-variant-numeric:tabular-nums}
.mix8 small:last-child{text-align:right}
.generate{padding:14px 18px 0;gap:14px;display:flex;flex-direction:column;min-height:100%;box-sizing:border-box}
.generate summary{cursor:pointer;color:#55564f;font-size:13px;line-height:30px}
.refBar{flex-wrap:wrap;display:flex;align-items:center;gap:12px}
.refBar label{display:flex;align-items:center;gap:6px;cursor:pointer;border:1px solid #e6e6df;padding:10px;border-radius:8px;background:white;font-size:13px}
.refBar input{display:none}
.refBar img{width:58px;height:38px;object-fit:cover;border-radius:5px}
.sourcePicker{border:1px solid #e6e6df;border-radius:10px;background:#fafaf8;overflow:hidden}
.sourcePicker summary{padding:5px 10px}
.sourcePicker b{float:right;font-weight:500}
.sourcePicker .strip{background:#f1f1ee;border-radius:0;display:flex;overflow-x:auto;gap:6px;padding:7px}
.sourcePicker .strip button{position:relative;flex:none;width:29%;aspect-ratio:16/10;min-height:0;padding:0;border:2px solid transparent;border-radius:7px;overflow:hidden;background:#edf1f7}
.sourcePicker .strip button.chosen{border-color:#d99425}
.sourcePicker .strip img{width:100%;height:100%;object-fit:cover}
.strip button span{position:absolute;bottom:4px;left:4px;color:white;background:#222c;border-radius:4px;padding:1px 5px}
.sourcePicker .emptyFrame{background:white;color:#73736d;justify-content:center;font-size:12px}
.chatDock{position:sticky;bottom:0;margin-top:auto;background:white;border-top:1px solid #e6eaf1;padding:10px 0 14px;z-index:2;display:grid;gap:8px}
.chatMessages{max-height:190px;overflow-y:auto;display:grid;gap:8px;padding-right:2px}
.chatHint{margin:0;color:#7a7d75;font-size:13px;line-height:1.6}
.chatRow{display:flex;gap:8px;align-items:flex-start}
.chatRow p{margin:0;padding:8px 11px;border-radius:12px;font-size:13.5px;line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap}
.chatRow.user{justify-content:flex-end}
.chatRow.user p{background:#3456a4;color:white;border-bottom-right-radius:4px;max-width:88%}
.chatRow.ai p{background:#f3f4f0;color:#2c2d29;border-bottom-left-radius:4px;max-width:92%}
.chatRow.error p{background:#fdf0ec;color:#93331d;border-bottom-left-radius:4px;max-width:92%}
.chatRefs{font-size:13px;color:#55564f}
.chatInput{display:flex;gap:8px;align-items:stretch}
.chatInput textarea{flex:1;border:1px solid #dddcd4;background:#fafaf7;border-radius:10px;padding:10px 12px;line-height:1.6;font-size:14px;resize:vertical;min-height:44px}
.chatInput textarea:focus{outline:2px solid #3456a455;border-color:#3456a4}
.chatSend{display:inline-flex;align-items:center;gap:6px;background:#3456a4;color:white;border-radius:10px;padding:0 16px;font-weight:600;justify-content:center}
.chatSend:disabled{opacity:.45}
.chatMeta{display:flex;align-items:center;justify-content:space-between;gap:10px}
.chatMeta small{color:#7a7d75;font-size:12.5px;line-height:1.5}
</style>
