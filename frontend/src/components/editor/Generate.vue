<script setup lang="ts">
import AreaPicker from './AreaPicker.vue'
import {loadImage} from "./drawing"
import {patchImage,tonePreview} from './region'
import {watch} from 'vue'
import { sketch } from "../../services/guide";
import { computed, ref, nextTick, onUnmounted } from "vue";
import { Pencil, Camera, Palette, Plus } from "lucide-vue-next";
import CameraOrbit from "./CameraOrbit.vue";
import type { Shot } from "../../service";
import { useStudio } from "../../store";
import { src, read, put, notify } from "../../storage/media";
import { request, listProviders } from "../../services/ai";
const {
  shot: s,
  ratio,
  shots,
} = defineProps<{ shot: Shot; ratio?: string; shots: Shot[] }>();
const emit = defineEmits<{ use: [key: File] }>();
const store = useStudio(),
  d = store.d,
  tab = defineModel<number>("tab", { default: 0 }),
  model = ref(""),
  busy = ref(false),
  generated = ref<string[]>([]),
  supports = ref(false);
const local = computed(() => model.value === "本机 SDXL");
const changes = ref("");
const strength = ref(80);
const preserveLayout = ref(false);
const choices = computed(() => {
  const subject = s.desc || s.title || s.cast || "画面主体";
  return [
    [
      "场景建立",
      subject +
        "。交代环境、空间层次与光线，前景引导视线，主体与背景关系清晰。",
    ],
    [
      "角色表演",
      (s.cast ? s.cast + "，" : "") +
        subject +
        "。捕捉动作转折、神态和视线方向，保持角色造型一致。",
    ],
    [
      "细节特写",
      subject + "。突出关键道具、表面质感和手部动作，背景柔和虚化。",
    ],
    [
      "电影氛围",
      subject + "。自然侧逆光，克制的色彩，明暗层次分明，保留画面呼吸感。",
    ],
  ];
});

const output = computed(() =>
  [
    prompt.value,
    s.edit && "修改要求：" + s.edit,
    s.negative && "避免：" + s.negative,
    ratio && "画幅：" + ratio,
  ]
    .filter(Boolean)
    .join("\n"),
);
const copied = ref("");
async function copyText() {
  const value = output.value;
  try {
    await navigator.clipboard.writeText(value);
    copied.value = value;
  } catch {
    notify("请展开完整提示词后手动复制");
  }
}
function chooseTab(i: number, e: MouseEvent) {
  tab.value = i;
  const row = (e.currentTarget as HTMLElement).parentElement;
  if (window.innerWidth <= 800 || window.innerHeight <= 580)
    nextTick(() => row?.scrollIntoView({ block: "start" }));
}
const groups = {
  size: ["极远景", "远景", "全景", "中景", "近景", "特写", "大特写"],

  camera: ["固定", "推镜", "拉镜", "摇镜", "移镜", "跟拍", "环绕"],
};
const lookHints = ["轻线条，突出动作轮廓","明暗对比，强调体积","柔和晕染，保留纸张纹理","自然光与真实材质","强调光影层次和色调","清晰描边与平涂色块","立体材质和空间光照","写下期望的色调、材质和笔触"];
const styles = [
  "铅笔分镜",
  "黑白素描",
  "水彩",
  "写实摄影",
  "电影感",
  "动漫插画",
  "3D渲染",
  "自定义风格",
];
import ModelCenter from "../ai/ModelCenter.vue"
import {user} from "../../api/auth"
const configure=ref(false)
window.addEventListener("drawing-model-change",models)
onUnmounted(()=>window.removeEventListener("drawing-model-change",models))
const available = ref<Awaited<ReturnType<typeof listProviders>>>([]);
const discover = new AbortController();
const serviceNote = ref("");
const loadingModels = ref(false);
const broken = ref(new Set<string>());
async function models() {
  loadingModels.value = true;
  try {
    available.value = (await listProviders(discover.signal)).filter(
      (p) => p.kind === "image",
    );
    model.value = available.value[0]?.name || "";
    serviceNote.value = model.value ? "" : "未启用云端绘图";
    chooseModel();
  } catch (e) {
    model.value = "";
    serviceNote.value = (e as Error).message;
  } finally {
    loadingModels.value = false;
  }
}
void models();
async function drawPreview() {
  if (busy.value || s.locked) return;
  if (model.value) return run();
  busy.value = true;
  try {
    if(tab.value===2 && baseImage.value){
      const result=await tonePreview(baseImage.value,s.style,region.value)
      if(!discover.signal.aborted)emit("use",new File([result],"本机调色.png",{type:"image/png"}))
      return
    }
    const blob = await (
      await fetch(sketch(Math.max(0, shots.indexOf(s)), s, prompt.value))
    ).blob();
    if (!discover.signal.aborted)
      emit("use", new File([blob], "构图示意.png", { type: blob.type }));
  } catch (e) {
    notify((e as Error).message);
  } finally {
    busy.value = false;
  }
}
function chooseModel() {
  supports.value = false;
}
const match = computed(() => s.prompt.match(/@([^@\s]*)$/)?.[1]);
const matches = computed(() =>
  d.assets
    .filter(
      (k) =>
        !d.catalog[k].trash &&
        d.catalog[k].type.startsWith("image") &&
        d.catalog[k].name.includes(match.value ?? ""),
    )
    .slice(0, 8),
);
function mention(k: string) {
  const name = d.catalog[k].name;
  (s.mentions ??= {})[name] = k;
  s.prompt = s.prompt.replace(/@[^@\s]*$/, () => "@" + name + " ");
}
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
const prompt = computed(() =>
  [
    s.desc && !s.prompt.includes(s.desc.replace(/[，。；]+$/u, ""))
      ? s.desc
      : "",
    (s.prompt || s.desc || s.title).trim().replace(/[，。；]+$/u, ""),
    s.cast,
    s.size,
    s.angle,
    s.camera,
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
watch([baseImage,tab],()=>{selectArea([]);changes.value=""})
async function run() {
  const area=[...region.value]
  if (local.value && area.length && !changes.value.trim() && tab.value===0)
    return notify("请描述选区里想要的画面")
  if (local.value && !prompt.value.trim() && !changes.value.trim()) return notify("请填写镜头描述")
  const useRefs=supports.value && refs.value.length>0 && !available.value.some(m=>m.name===model.value && m.references===false)

  const source = baseImage.value;
  if (sourceId.value && !source) return notify("请重新选择起始画面");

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
    return;
  busy.value = true;
  controller = new AbortController();
  try {
    const payload = {
      prompt: prompt.value,
      continuity: local.value && !area.length && s.roleProfile
        ? [s.roleProfile.appearance,s.roleProfile.style].filter(Boolean).join("，")
        : undefined,
      negative: s.negative,
      strength: local.value && area.length ? strength.value / 100 : undefined,
      preserveLayout: local.value && !!source && !area.length && tab.value!==1 && preserveLayout.value,
      framing: local.value && !area.length ? s.size : undefined,
      angle: local.value && !area.length ? s.angle : undefined,
      outline: local.value && area.length ? outline.value : undefined,
      area: local.value ? area : undefined,
      edit: local.value && area.length
        ? (tab.value===2 ? [s.style,s.custom,s.desc].filter(Boolean).join("，") : changes.value.trim())
        : [
        s.edit,
        !local.value && source && "延续原图的角色身份、服装和道具，只有明确要求时才改变。",
        useRefs && "对照参考图保持人物五官、发型、服饰配色和场景细节一致。",
        area.length && "保持整图布局、比例和透视，不要裁切。只修改以下矩形内的内容，边缘自然衔接，不画边框。以左上角为原点，横向 "+area[0]+"% 至 "+(100-area[2])+"%，纵向 "+area[1]+"% 至 "+(100-area[3])+"%。",
        tab.value === 1
          ? "根据景别和机位重新构图"
          : tab.value === 2
            ? "保持人物、动作、构图和光源方向，仅变换画面风格为"+(s.custom && s.style==="自定义风格"?s.custom:s.style)+"。"+(lookHints[styles.indexOf(s.style)]||"")
            : "",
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
  } catch (e) {
    notify((e as Error).message);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="stack generate">
    <div class="row switch">
      <button
        v-for="(t, i) in ['画面', '机位', '风格']"
        :class="{ active: i === tab }"
        @click="chooseTab(i, $event)"
      >
        <component :is="[Pencil, Camera, Palette][i]" />{{ t }}
      </button>
    </div>
    <template v-if="tab === 1">
      <CameraOrbit :shot="s" />
      <div class="row switch">
        <button
          v-for="v in ['全景', '中景', '特写']"
          :class="{ active: s.size === v }"
          @click="s.size = v"
        >
          {{ v }}
        </button>
      </div>
      <details>
        <summary>更多景别与运镜 · {{s.size || '默认'}} {{s.camera}}</summary>
        <div class="row settings">
        <label v-for="(values, k) in groups"
          >{{ k === "size" ? "景别" : "运镜"
          }}<select v-model="s[k]" :aria-label="k === 'size' ? '景别' : '运镜'">
            <option value="">未设置</option>
            <option v-for="v in values">{{ v }}</option>
          </select></label
        >
      </div></details>
      <textarea
        rows="2"
        v-model="s.edit"
        placeholder="补充构图或调整要求（可选）"
      />
    </template>
    <template v-else-if="tab === 2"
      ><div class="looks">
        <button
          v-for="(v, i) in styles"
          :title="lookHints[i]" :aria-pressed="s.style === v"
          :class="{ active: s.style === v }"
          @click="s.style = v"
        >
          <img
            :src="'/coast/' + [1, 3, 4, 6, 5, 0, 8, 10][i] + '.svg'"
            alt=""
          /><span>{{ v }}</span>
        </button>
      </div>
      <textarea
        v-if="s.style === '自定义风格'"
        v-model="s.custom"
        :placeholder="model?'自定义风格':'自定义风格需启用绘图服务'"
      />
    </template>
    <template v-else>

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
        <small v-else-if="baseImage">{{ region.length ? "仅重绘选区，保留其余画面" : "默认调整整张画面" }}</small>
      </div>
      <details v-if="local && !region.length && s.roleProfile" class="roleSummary">
        <summary>角色 · {{ s.roleProfile.name }}</summary>
        <p>{{ s.roleProfile.appearance }}</p>
        <small>当前镜头沿用角色特征{{ s.roleProfile.style ? " · "+s.roleProfile.style : "" }}</small>
      </details>
      <textarea v-if="local && region.length" v-model="changes" rows="4" aria-label="局部重绘要求" placeholder="描述选区内的新画面，例如一只明黄色陶瓷杯" />
      <textarea v-else
        aria-label="画面提示词"
        rows="5"
        v-model="s.prompt"
        placeholder="描述想改的地方，输入 @ 引用角色或素材"
      />
      <div v-if="match !== undefined && !region.length" class="stack soft">
        <button v-for="k in matches" @click="mention(k)">
          @{{ d.catalog[k].name }}</button
        ><small v-if="!matches.length">请先在素材库上传参考图并命名</small>
      </div>
      <details v-if="!local || !region.length">
        <summary>构图预设与调整要求</summary>
        <div class="row wrap presets">
          <button
            v-for="option in choices"
            @click="s.prompt = [s.prompt, option[1]].filter(Boolean).join(' ')"
          >
            {{ option[0] }}
          </button>
        </div>
        <textarea rows="2" v-model="s.negative" placeholder="负面提示词" />
        <textarea rows="2" v-model="s.edit" placeholder="补充修改要求" />
      </details>
    </template>
    <AreaPicker v-if="picking && baseImage" title="选择重绘范围" :allow-outline="local" :outline="outline" :image="src(baseImage)" :initial="region.length?region:[0,0,0,0]" @close="picking=false" @apply="selectArea"/>
    <div class="row" v-if="tab===2 && baseImage">
      <button class="soft" :disabled="busy" @click="picking=true">{{region.length?'重选区域':'局部换色'}}</button>
      <button v-if="region.length" :disabled="busy" @click="selectArea([])">恢复整图</button>
      <small>{{s.style || '电影感'}}</small>
    </div>
    <label v-if="local && baseImage && region.length" class="mix8">
      <span>重绘强度 <b>{{strength}}%</b></span>
      <input type="range" min="20" max="100" step="5" v-model.number="strength" aria-label="重绘强度" :disabled="busy"/>
      <small>保留细节</small><small>重新创作</small>
    </label>
    <label v-else-if="local && baseImage && tab!==1" class="row">
      <input type="checkbox" v-model="preserveLayout" :disabled="busy"/> 保留原图构图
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
    <details class="advancedOptions">
      <summary>更多设置</summary>
      <button v-if="user?.role==='MANAGER' && model" @click="configure=true">管理绘图服务</button>
      <details v-if="!local" class="result">
        <summary>完整提示词 · {{ ratio }}</summary>
        <p>{{ output }}</p>
        <button class="soft" @click="copyText">
          {{ copied === output ? "已复制" : "复制到外部工具" }}
        </button>
      </details>
      <details>
        <summary>绘图服务 · {{ model || "本机构图" }}</summary>
        <p>{{ serviceNote }}</p>
        <button class="soft" :disabled="busy || loadingModels" @click="models">
          重新检测
        </button>
      </details>
    </details>
    <ModelCenter v-if="configure" drawing @close="configure=false"/>
    <div class="delivery">
      <button class="soft" v-if="!loadingModels && !model && user?.role==='MANAGER'" @click="configure=true">配置 AI 绘图</button>
      <label v-if="model && !local && refs.length"
        ><input type="checkbox" v-model="supports" :disabled="busy" />
        随请求发送参考图（{{ Math.min(3, refs.length) }} 张）</label
      >
      <small>{{
        loadingModels
          ? "检测绘图服务中…"
          : local
            ? busy ? "本机正在绘制 · 通常需要约 30–60 秒" : "本机 SDXL · 自动整理描述，生成后预览"
          : model
            ? (baseImage
                ? "以已保存的" + sourceLabel + " 为底图"
                : "从空白画布开始") +
              " · " +
              model
            : tab===2 && baseImage ? "本机滤镜只调整色调与对比度，不调用 AI。" : "本机构图示意 · AI 重绘需启用绘图服务。"
      }}</small>
      <button v-if="busy && model" class="soft" @click="controller?.abort()">
        {{ local ? "停止等待" : "取消生成" }}
      </button>
      <button
        v-else
        class="renderAction"
        :disabled="busy || loadingModels || s.locked || (!model && tab===2 && s.style==='自定义风格')"
        @click="drawPreview"
      >
        {{
          s.locked
            ? "画面已锁定"
            : busy
              ? "处理中…"
              : model
                ? tab === 1
                  ? "预览新机位"
                  : tab === 2
                    ? "预览新风格"
                    : baseImage
                      ? local ? region.length ? "重绘选区" : "重绘整张" : "预览重绘"
                      : local ? "生成分镜画面" : "生成预览"
                : tab===2 && baseImage ? "预览本机调色" : "预览构图"
        }}
      </button>
    </div>
  </section>
</template>
<style scoped>
.roleSummary{font-size:13px;padding:10px 12px;border-radius:10px;background:#f6f6f4;margin-block:8px;overflow-wrap:anywhere}.roleSummary summary{cursor:pointer;font-weight:600}.roleSummary p{line-height:1.6;margin:8px 0}
.mix8{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:6px 0}
.mix8 span,.mix8 input{grid-column:1/-1;width:100%;accent-color:#3851a2}
.mix8 b{float:right;font-variant-numeric:tabular-nums}
.mix8 small:last-child{text-align:right}

.delivery {
  display: grid;
  gap: 8px;
  position: sticky;
  bottom: 0;
  background: white;
  padding: 12px 0 16px;
  border-top: 1px solid #e6eaf1;
  z-index: 2;
}
.delivery small {
  line-height: 1.6;
  color: #65728a;
}
.generate .renderAction {
  background: #3456a4;
  color: white;
  justify-content: center;
  padding: 12px;
  border-radius: 10px;
  font-weight: 600;
}
.generate .strip button {
  min-width: 72px;
  min-height: 54px;
  background: #edf1f7;
}
.generate .strip img {
  object-fit: cover;
  aspect-ratio: 16/9;
}

.generate .strip {
  margin: 0;
}
.generate h4 {
  margin: 6px;
}
.generate p small {
  margin-bottom: 5px;
}
.generate button.active {
  background: #eaeae4;
}

.generate {
  padding: 14px 18px 0;
  gap: 14px;
}
.generate .switch {
  width: 100%;
  border: 1px solid #e7e7e2;
  border-radius: 10px;
  padding: 4px;
  gap: 3px;
  background: #fafaf7;
}
.generate .switch button {
  flex: 1;
  justify-content: center;
  min-height: 34px;
  padding: 4px;
  color: #696964;
}
.generate .switch button.active {
  color: #191917;
  box-shadow: none;
  font-weight: 600;
}
.generate summary {
  cursor: pointer;
  color: #55564f;
  font-size: 13px;
  line-height: 30px;
}
.shotText summary {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.generate textarea,
.suggestion,
.settings select {
  border: 1px solid #e6e6e1;
  background: #fafaf7;
  border-radius: 9px;
  padding: 11px;
  width: 100%;
}
.generate textarea {
  display: block;
  line-height: 1.7;
}
.generate details textarea {
  margin: 7px 0;
}
.generate .presets {
  gap: 6px;
}
.presets button {
  border: 1px solid #e1e1da;
  font-size: 12px;
  padding: 6px 9px;
}
.presets [aria-pressed="true"] {
  background: #242420;
  color: #fff;
}
.suggestion button {
  display: block;
  font-weight: 600;
  margin-top: 6px;
}
.generate .strip button {
  position: relative;
  padding: 2px;
  flex: none;
  border: 2px solid transparent;
}
.generate .strip button.chosen {
  border-color: #21211f;
}
.strip button span {
  position: absolute;
  bottom: 4px;
  left: 4px;
  color: white;
  background: #222c;
  border-radius: 4px;
  padding: 1px 5px;
}
.generate .settings label {
  flex: 1;
  color: #676762;
}
.settings select {
  display: block;
  margin-top: 4px;
  color: #222;
}
.result p {
  white-space: pre-wrap;
  user-select: text;
}
.generate .copyPrompt {
  position: sticky;
  bottom: 0;
  justify-content: center;
  padding: 12px;
  background: #f6bf62;
  color: #301e05;
  font-weight: 650;
  border: 1px solid #e3a947;
  border-radius: 9px;
  box-shadow: 0 0 0 8px white;
  z-index: 2;
  margin: 6px 0 12px;
}
@media (max-width: 800px), (max-height: 580px) {
  .generate .copyPrompt {
    position: static;
  }
  .generate .switch {
    padding: 2px;
  }
}
</style>

<style scoped>
.mix8{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:6px 0}
.mix8 span,.mix8 input{grid-column:1/-1;width:100%;accent-color:#3851a2}
.mix8 b{float:right;font-variant-numeric:tabular-nums}
.mix8 small:last-child{text-align:right}

.briefLine {
  border-bottom: 1px solid #eee;
  padding-bottom: 8px;
}
.briefLine summary {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.generate .switch button.active {
  background: #eae9e4;
  border-radius: 7px;
}
.generate textarea[aria-label] {
  background: #fafaf7;
  border: 1px solid #eeeee9;
  line-height: 1.7;
  font-size: 14px;
  padding: 13px;
}
.generate .renderAction {
  background: linear-gradient(110deg, #ffc978, #edac40);
  color: #302109;
  border: 1px solid #ecaa43;
  box-shadow: 0 3px 10px #9b65121c;
}
.generate .strip {
  display: flex;
  overflow-x: auto;
  gap: 6px;
  padding: 7px;
  background: #f5f5f1;
  border-radius: 9px;
}
.generate .strip button {
  width: 29%;
  padding: 0;
  border-radius: 7px;
  overflow: hidden;
}
.generate .strip button.chosen {
  border-color: #d99425;
}
.looks {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px 8px;
}
.looks button {
  display: grid;
  gap: 6px;
  background: white;
  padding: 0;
  color: #62625c;
  font-size: 12px;
}
.looks img {
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: 9px;
  border: 1px solid #ddd;
}
.looks button.active img {
  outline: 3px solid #f5b64c;
  outline-offset: -3px;
}
.looks button.active {
  color: #9b6009;
  font-weight: 600;
  background: white;
}
.looks button:nth-child(1) img {
  filter: grayscale(1) brightness(1.45);
}
.looks button:nth-child(2) img {
  filter: grayscale(1) contrast(1.4);
}
.looks button:nth-child(3) img {
  filter: saturate(0.7) brightness(1.25);
}
.looks button:nth-child(5) img {
  filter: contrast(1.4) sepia(0.35);
}
.looks button:nth-child(6) img {
  filter: saturate(1.8);
}
</style>

<style scoped>
.mix8{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:6px 0}
.mix8 span,.mix8 input{grid-column:1/-1;width:100%;accent-color:#3851a2}
.mix8 b{float:right;font-variant-numeric:tabular-nums}
.mix8 small:last-child{text-align:right}

.refBar {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  gap: 12px;
}
.refBar label {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  border: 1px solid #e6e6df;
  padding: 10px;
  border-radius: 8px;
  background: white;
  font-size: 13px;
}
.refBar input {
  display: none;
}
.refBar img {
  width: 58px;
  height: 38px;
  object-fit: cover;
  border-radius: 5px;
}
.sourcePicker {
  border: 1px solid #e6e6df;
  border-radius: 10px;
  background: #fafaf8;
  overflow: hidden;
}
.sourcePicker summary {
  padding: 5px 10px;
}
.sourcePicker b {
  float: right;
  font-weight: 500;
}
.sourcePicker .strip {
  background: #f1f1ee;
  border-radius: 0;
}
.sourcePicker .strip button {
  aspect-ratio: 16/10;
  min-height: 0;
}
.sourcePicker .strip img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.sourcePicker .emptyFrame {
  background: white;
  color: #73736d;
  justify-content: center;
  font-size: 12px;
}
.advancedOptions > details {
  padding: 6px 12px;
}
</style>
