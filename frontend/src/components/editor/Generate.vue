<script setup lang="ts">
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
const emit = defineEmits<{ use: [key: string] }>();
const store = useStudio(),
  d = store.d,
  tab = defineModel<number>("tab", { default: 0 }),
  model = ref(""),
  busy = ref(false),
  generated = ref<string[]>([]),
  supports = ref(false);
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
const picked = ref(-1);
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
const available = ref<Awaited<ReturnType<typeof listProviders>>>([]);
const discover = new AbortController();
async function models() {
  try {
    available.value = (await listProviders(discover.signal)).filter(
      (p) => p.kind === "image",
    );
    if (!available.value.length) notify("未配置图片模型");
    if (available.value.length) model.value = available.value[0].name;
  } catch (e) {
    notify((e as Error).message);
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
    s.prompt || s.desc || s.title,
    s.cast,
    s.size,
    s.angle,
    s.camera,
    s.style === "自定义风格" ? s.custom : s.style,
    ...linked.value.map((k) => Object.values(d.catalog[k].details).join("，")),
  ]
    .filter(Boolean)
    .join("，"),
);
async function reference(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) s.reference = await store.upload(f);
}
async function dataURL(key: string) {
  const b = await read(key);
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
async function run() {
  if (s.edit && !s.images[s.rev])
    return notify("请先保存当前画面，再进行局部修改");
  if (
    !confirm(
      "将向 " +
        model.value +
        " 发送镜头描述" +
        (s.edit ? "、当前画面" : "") +
        (supports.value ? "和所选参考图" : "") +
        "，生成 1 张图片可能产生费用。继续吗？",
    )
  )
    return;
  busy.value = true;
  controller = new AbortController();
  try {
    const payload = {
      prompt: prompt.value,
      negative: s.negative,
      edit: s.edit,
      ratio,
      count: 1,
      references:
        supports.value &&
        !available.value.some(
          (m) => m.name === model.value && m.references === false,
        )
          ? await Promise.all(refs.value.slice(0, 3).map(dataURL))
          : [],
      image:
        s.edit && s.images[s.rev] ? await dataURL(s.images[s.rev]) : undefined,
    };
    const images = await request(
      s.edit ? "images/refine" : "images/generate",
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
      const b = await (await fetch(url)).blob();
      const bitmap = await createImageBitmap(b);
      bitmap.close();
      const key = store.register(
        await put(b),
        "生成画面 " + new Date().toLocaleTimeString(),
        b,
      );
      d.catalog[key].kind = "AI生成素材";
      d.catalog[key].details["模型"] = model.value;
      generated.value.unshift(key);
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
    <details class="shotText">
      <summary>
        镜头文本　{{
          [s.title, s.voice, s.desc].filter(Boolean).join(" · ") || "添加描述"
        }}
      </summary>
      <label
        v-for="(label, k) in {
          title: '标题',
          desc: '画面',
          voice: '旁白',
          cast: '角色',
        }"
        >{{ label }}<textarea rows="2" v-model="s[k]" />
      </label>
    </details>
    <div class="row switch">
      <button
        v-for="(t, i) in ['画布', '机位', '风格']"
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
      <div class="row settings">
        <label v-for="(values, k) in groups"
          >{{ k === "size" ? "景别" : "运镜"
          }}<select v-model="s[k]" :aria-label="k === 'size' ? '景别' : '运镜'">
            <option value="">未设置</option>
            <option v-for="v in values">{{ v }}</option>
          </select></label
        >
      </div>
      <textarea
        rows="2"
        v-model="s.edit"
        placeholder="补充构图或调整要求（可选）"
      />
    </template>
    <template v-else-if="tab === 2"
      ><div class="row wrap">
        <button
          v-for="v in styles"
          :class="{ active: s.style === v }"
          @click="s.style = v"
        >
          {{ v }}
        </button>
      </div>
      <textarea
        v-if="s.style === '自定义风格'"
        v-model="s.custom"
        placeholder="自定义风格"
      />
    </template>
    <template v-else>
      <div class="row">
        <strong class="grow">画面提示词</strong
        ><button
          v-if="s.images[s.rev]"
          class="soft"
          @click="s.reference = s.images[s.rev]"
        >
          引用当前画面
        </button>
      </div>
      <div class="row wrap presets">
        <button
          v-for="(option, i) in choices"
          :aria-pressed="picked === i"
          @click="picked = picked === i ? -1 : i"
        >
          {{ option[0] }}
        </button>
      </div>
      <div v-if="picked >= 0" class="suggestion">
        {{ choices[picked][1]
        }}<button
          @click="
            s.prompt = [s.prompt, choices[picked][1]].filter(Boolean).join(' ');
            picked = -1;
          "
        >
          ＋ 加到提示词
        </button>
      </div>
      <textarea
        aria-label="画面提示词"
        rows="4"
        v-model="s.prompt"
        placeholder="描述画面，输入 @ 引用角色、场景或素材"
      />
      <div v-if="match !== undefined" class="stack soft">
        <button v-for="k in matches" @click="mention(k)">
          @{{ d.catalog[k].name }}</button
        ><small v-if="!matches.length">请先在素材库上传参考图并命名</small>
      </div>
      <details>
        <summary>调整要求与负面提示词</summary>
        <textarea rows="2" v-model="s.negative" placeholder="负面提示词" />
        <textarea
          rows="2"
          v-model="s.edit"
          placeholder="局部修改描述，填写后使用当前镜头画面"
        />
      </details>
      <div class="row">
        <label class="upload row soft"
          ><Plus />参考图<input
            type="file"
            accept="image/*"
            @change="reference" /></label
        ><button v-if="s.reference" @click="s.reference = ''">移除</button
        ><small>点击镜头选择参考</small>
      </div>
      <div class="strip">
        <button
          v-for="(x, i) in shots"
          :title="'参考镜头 ' + (i + 1)"
          :disabled="!x.images[x.rev]"
          :class="{ chosen: !!s.reference && s.reference === x.images[x.rev] }"
          @click="s.reference = x.images[x.rev]"
        >
          <img v-if="x.images[x.rev]" :src="src(x.images[x.rev])" /><span>{{
            i + 1
          }}</span>
        </button>
      </div>
      <div v-if="refs.length" class="strip">
        <img v-for="k in refs" :src="src(k)" class="picked" />
      </div>
    </template>
    <details class="result">
      <summary>完整提示词 · {{ ratio }}</summary>
      <p>{{ output }}</p>
    </details>
    <details>
      <summary>图片服务设置</summary>
      <div class="row">
        <input
          class="search grow"
          list="models"
          placeholder="点击读取模型"
          v-model="model"
          @input="chooseModel"
        /><button @click="models">读取模型</button
        ><datalist id="models">
          <option v-for="m in available">{{ m.name }}</option></datalist
        ><small>每次生成 1 张</small>
      </div>
      <label
        ><input
          type="checkbox"
          v-model="supports"
          :disabled="
            available.some((m) => m.name === model && m.references === false)
          "
        />允许发送前 3 张参考图</label
      >
      <small>{{
        !model
          ? "未配置图像服务，可上传或从元素选择图片。"
          : !supports
            ? "当前设置不会传递参考图，仅传递描述。"
            : "将向同源代理提交参考图。"
      }}</small>
      <button v-if="busy" @click="controller.abort()">取消生成</button
      ><button
        v-else
        class="black"
        :disabled="!model.trim() || s.locked"
        @click="run"
      >
        {{ generated.length ? "重新生成" : "生成图片" }}
      </button>
      <div class="strip">
        <img v-for="k in generated" :src="src(k)" @click="emit('use', k)" />
      </div>
    </details>
    <button class="copyPrompt" @click="copyText">
      {{ copied === output ? "已复制提示词" : "复制提示词" }}
    </button>
  </section>
</template>
<style scoped>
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
