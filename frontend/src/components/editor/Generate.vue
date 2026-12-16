<script setup lang="ts">
import { computed, ref, onUnmounted } from "vue";
import { Pencil, Camera, Palette, Plus } from "lucide-vue-next";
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
  tab = ref(0),
  count = ref(1),
  model = ref(""),
  busy = ref(false),
  generated = ref<string[]>([]),
  supports = ref(false);
const groups = {
  size: ["极远景", "远景", "全景", "中景", "近景", "特写", "大特写"],
  angle: ["平视", "俯拍", "仰拍", "鸟瞰", "过肩", "主观视角"],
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
  } catch {
    notify("未配置同源模型代理");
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
    s.prompt || s.desc,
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
  busy.value = true;
  controller = new AbortController();
  try {
    const payload = {
      prompt: prompt.value,
      negative: s.negative,
      edit: s.edit,
      ratio,
      count: count.value,
      references:
        supports.value &&
        !available.value.some(
          (m) => m.name === model.value && m.references === false,
        )
          ? await Promise.all(refs.value.map(dataURL))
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
          arr.length !== count.value ||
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
    <div class="row switch">
      <button
        v-for="(t, i) in ['画布', '机位', '风格']"
        :class="{ active: i === tab }"
        @click="tab = i"
      >
        <component :is="[Pencil, Camera, Palette][i]" />{{ t }}
      </button>
    </div>
    <template v-if="tab === 1"
      ><section v-for="(values, k, i) in groups">
        <h4>{{ ["景别", "拍摄角度", "运镜"][i] }}</h4>
        <div class="row wrap">
          <button
            v-for="v in values"
            :class="{ active: s[k] === v }"
            @click="s[k] = v"
          >
            {{ v }}
          </button>
        </div>
      </section></template
    >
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
      <textarea
        rows="4"
        v-model="s.prompt"
        placeholder="描述画面，输入 @ 引用角色、场景或素材"
      />
      <div v-if="match !== undefined" class="stack soft">
        <button v-for="k in matches" @click="mention(k)">
          @{{ d.catalog[k].name }}</button
        ><small v-if="!matches.length">请先在素材库上传参考图并命名</small>
      </div>
      <textarea rows="2" v-model="s.negative" placeholder="负面提示词" />
      <textarea
        rows="2"
        v-model="s.edit"
        placeholder="局部修改描述，填写后使用当前镜头画面"
      />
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
        <img v-for="k in refs" class="picked" :src="src(k)" /><img
          v-for="x in shots.filter((x) => x.images.length)"
          :src="src(x.images[x.rev])"
          @click="s.reference = x.images[x.rev]"
        />
      </div>
    </template>
    <p>
      <small>结构化提示词 · {{ ratio }}</small
      >{{ prompt }}
    </p>
    <div class="row">
      <input
        class="search grow"
        list="models"
        placeholder="图片代理模型名称"
        v-model="model"
        @input="chooseModel"
      /><button @click="models">读取模型</button
      ><datalist id="models">
        <option v-for="m in available">{{ m.name }}</option></datalist
      ><select v-model="count">
        <option v-for="n in 4" :value="n">{{ n }} 张</option>
      </select>
    </div>
    <label
      ><input
        type="checkbox"
        v-model="supports"
        :disabled="
          available.some((m) => m.name === model && m.references === false)
        "
      />模型支持参考图并允许发送</label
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
  background: #e3e9fc;
}
</style>
