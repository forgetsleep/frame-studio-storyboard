<script setup lang="ts">
import { progress, cancelUpload, content } from "../../api/assets";
import { api } from "../../api/client";
import { watch } from "vue";
import { computed, ref } from "vue";
import {
  Star,
  Upload,
  LayoutGrid,
  List,
  FolderPlus,
  X,
  Search,
  Trash2,
  Info,
} from "lucide-vue-next";
import { useStudio } from "../../store";
import { src, notify } from "../../storage/media";
const { picker = false } = defineProps<{ picker?: boolean }>();
const emit = defineEmits<{ pick: [key: string] }>();
const store = useStudio(),
  d = store.d,
  c = d.catalog;
const categories = [
  "图片",
  "视频",
  "音频",
  "角色",
  "场景",
  "道具",
  "参考图",
  "AI生成素材",
  "视觉风格",
  "附件",
];
const category = ref("全部"),
  query = ref(""),
  folder = ref(""),
  sort = ref("最新上传"),
  list = ref(false),
  selected = ref<string[]>([]),
  active = ref(""),
  busy = ref(false);
const item = computed(() => c[active.value]);
const visible = computed(() =>
  d.assets
    .filter((k) => {
      const a = c[k];
      return (
        a.trash === (category.value === "回收站") &&
        (!folder.value || folder.value === a.folder) &&
        (["全部", "回收站"].includes(category.value) ||
          category.value === a.kind ||
          (category.value === "收藏" && a.favorite) ||
          (category.value === "最近使用" && a.used) ||
          (category.value === "图片" && a.type.startsWith("image"))) &&
        (a.name + " " + a.tags)
          .toLowerCase()
          .includes(query.value.toLowerCase())
      );
    })
    .sort((a, b) =>
      sort.value === "名称"
        ? c[a].name.localeCompare(c[b].name)
        : sort.value === "最近使用" || category.value === "最近使用"
          ? c[b].used - c[a].used
          : c[b].created - c[a].created,
    ),
);
const groups = computed(() => {
  const groups = new Map<string, string[]>();
  for (const key of visible.value) {
    const asset = c[key];
    const historical =
      !asset.origin &&
      d.docs.find((doc) =>
        doc.shots.some(
          (shot) =>
            shot.images.includes(key) &&
            (d.scenes[key] || /生成画面|构图示意|画布/.test(asset.name)),
        ),
      );
    const id =
      asset.groupOverride ||
      asset.origin?.projectId ||
      (historical && historical.parent) ||
      "uploads";
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(key);
  }
  return [...groups].map(([id, keys]) => ({
    id,
    keys,
    name:
      id === "uploads"
        ? "用户上传"
        : d.projects.find((p) => p.id === id)?.name || "历史项目",
  }));
});
function sourceLabel(key: string) {
  const source = c[key].origin;
  if (!source) {
    const doc = d.docs.find((doc) =>
      doc.shots.some((shot) => shot.images.includes(key)),
    );
    const index =
      doc?.shots.findIndex((shot) => shot.images.includes(key)) ?? -1;
    return doc && index >= 0 ? doc.name + " · 镜头 " + (index + 1) : "";
  }
  const doc = d.docs.find((doc) => doc.id === source.documentId);
  const index = doc?.shots.findIndex((shot) => shot.id === source.shotId) ?? -1;
  return [
    doc?.name,
    index < 0 ? "原镜头" : "镜头 " + (index + 1),
    source.shotLabel,
  ]
    .filter(Boolean)
    .join(" · ");
}
const details = computed(() =>
  item.value.kind === "角色"
    ? ["外观", "服装", "性格"]
    : item.value.kind === "场景"
      ? ["场景描述", "时间", "天气", "光线"]
      : ["描述"],
);
const linksByKey = ref<Record<string, string[]>>({});
async function refreshLinks(key: string) {
  if (!key.startsWith("asset:")) return;
  try {
    linksByKey.value[key] = await api<string[]>(
      "/frame/assets/" + key.slice(6) + "/references",
    );
  } catch {
    linksByKey.value[key] = ["无法核对历史引用，原件将保留"];
  }
}
watch(active, refreshLinks);
function references(key: string) {
  if (linksByKey.value[key]) return linksByKey.value[key];
  return d.docs.flatMap((doc) => [
    ...(doc.tracks || [])
      .filter((t) => t.key === key)
      .map((t) => doc.name + " · " + t.kind),
    ...doc.shots.flatMap((s, i) =>
      s.images.some((k) => k === key || d.sources[k]?.includes(key)) ||
      s.narration?.key === key || s.narrationTakes?.some(take => take.key === key) ||
      s.attachments?.some((x) => x.key === key) ||
      s.reference === key ||
      Object.values(s.mentions || {}).includes(key) ||
      s.prompt.includes("@" + c[key].name)
        ? [doc.name + " · 镜头 " + (i + 1)]
        : [],
    ),
  ]);
}
const retry = ref<File[]>([]);
async function files(files?: FileList | File[] | null, related = false) {
  if (!files) return;
  const target = item.value;
  busy.value = true;
  for (const f of Array.from(files)) {
    const key = await store.upload(f);
    if (!key) {
      retry.value.push(f);
      continue;
    }
    c[key].folder = folder.value;
    if (related) target.refs.push(key);
    else if (
      categories.includes(category.value) &&
      c[key].kind === "图片" &&
      !["视频", "音频"].includes(category.value)
    )
      c[key].kind = category.value;
  }
  busy.value = false;
  category.value = "全部";
  query.value = "";
}
async function batch(action: string, keys = selected.value) {
  if (action === "回收") {
    await Promise.all(keys.map(refreshLinks));
    const links = keys.flatMap(references);
    if (
      !confirm(
        "移入回收站？" +
          (links.length
            ? "将保留以下引用的文件：" + links.join("、")
            : "可随时恢复。"),
      )
    )
      return;
  }
  const name =
    action === "移动" ? prompt("输入文件夹名称，留空移至根目录") : null;
  if (name && !d.folders.includes(name)) d.folders.push(name);
  for (const k of keys) {
    if (action === "收藏") c[k].favorite = true;
    if (action === "移动" && name !== null) c[k].folder = name;
    if (["回收", "恢复"].includes(action)) c[k].trash = action === "回收";
  }
  selected.value = [];
  active.value = "";
}
function pick(k: string) {
  if (!picker || c[k].trash || !c[k].type.startsWith("image")) active.value = k;
  else {
    emit("pick", k);
    c[k].used = Date.now();
  }
}
function addFolder() {
  const name = prompt("新文件夹名称")?.trim();
  if (name) {
    if (!d.folders.includes(name)) d.folders.push(name);
    folder.value = name;
  }
}
</script>
<template>
  <section
    class="library stack"
    @dragover.prevent
    @drop.prevent="files($event.dataTransfer?.files)"
  >
    <div class="row wrap">
      <label class="row grow search"
        ><Search /><input
          class="grow"
          placeholder="搜索名称或标签"
          v-model="query"
      /></label>
      <label class="black upload"
        ><Upload />{{ busy ? "上传中…" : "上传素材"
        }}<input
          type="file"
          multiple
          accept="image/*,video/*,audio/*,.zip,.txt,.pdf"
          @change="
            files(($event.target as HTMLInputElement).files);
            ($event.target as HTMLInputElement).value = '';
          "
      /></label>
    </div>
    <div class="row" v-if="progress >= 0">
      <progress :value="progress" max="100" />{{ progress }}%<button
        @click="cancelUpload"
      >
        取消当前上传
      </button>
    </div>
    <button v-if="retry.length && !busy" @click="files(retry.splice(0))">
      重试 {{ retry.length }} 个文件
    </button>
    <div class="row wrap">
      <select aria-label="分类" v-model="category" @change="selected = []">
        <option
          v-for="t in ['全部', '收藏', '最近使用', ...categories, '回收站']"
        >
          {{ t }}
        </option>
      </select>
      <select v-model="folder">
        <option value="">所有文件夹</option>
        <option v-for="f in d.folders">{{ f }}</option>
      </select>
      <button title="新建文件夹" @click="addFolder"><FolderPlus /></button>
      <span class="grow" /><select v-model="sort">
        <option v-for="t in ['最新上传', '名称', '最近使用']">{{ t }}</option>
      </select>
      <button title="切换视图" @click="list = !list">
        <LayoutGrid v-if="list" /><List v-else />
      </button>
    </div>
    <div v-if="selected.length" class="row wrap soft">
      已选 {{ selected.length }}
      <button
        v-for="t in category === '回收站' ? ['恢复'] : ['移动', '收藏', '回收']"
        @click="batch(t)"
      >
        {{ t }}</button
      ><button @click="selected = []">取消</button>
    </div>
    <small
      >{{ visible.length }} 项 · 拖放文件到这里上传{{
        picker ? "，点击图片使用或拖到镜头" : ""
      }}</small
    >
    <section v-for="group in groups" :key="group.id">
      <h3>
        {{ group.name }} <small>{{ group.keys.length }}</small>
      </h3>
      <div class="cards" :class="{ listing: list }">
        <article
          v-for="k in group.keys"
          :key="k"
          :draggable="!c[k].trash && c[k].type.startsWith('image')"
          @dragstart="$event.dataTransfer?.setData('application/x-frame', k)"
        >
          <button class="preview" @click="pick(k)">
            <img
              v-if="c[k].type.startsWith('image')"
              :src="k.startsWith('asset:') ? content(k, true) : src(k)"
              loading="lazy"
              draggable="false"
            /><span v-else>{{ c[k].kind }}</span>
          </button>
          <div class="row">
            <input type="checkbox" v-model="selected" :value="k" /><button
              class="grow"
              @click="active = k"
              :title="c[k].name"
            >
              {{ c[k].name }}
            </button>
            <button title="收藏" @click="c[k].favorite = !c[k].favorite">
              <Star :fill="c[k].favorite ? '#efba58' : 'none'" />
            </button>
            <button title="素材信息" @click="active = k"><Info /></button>
          </div>
          <small v-if="sourceLabel(k)">{{ sourceLabel(k) }}</small>
        </article>
      </div>
    </section>
    <p class="empty" v-if="!visible.length">
      暂无匹配素材，可上传图片、音频或视频。
    </p>
    <teleport to="body"
      ><div class="veil" v-if="item" @click.self="active = ''">
        <div class="dialog stack assetinfo">
          <div class="row">
            <strong class="grow">素材信息</strong
            ><button title="关闭" @click="active = ''"><X /></button>
          </div>
          <video
            v-if="item.type.startsWith('video')"
            controls
            :src="src(active)"
          /><audio
            v-else-if="item.type.startsWith('audio')"
            controls
            :src="src(active)"
          /><img v-else-if="item.type.startsWith('image')" :src="src(active)" />
          <a
            v-if="active.startsWith('asset:')"
            :href="content(active) + '&download=true'"
            download
            >下载原件</a
          >
          <small
            >{{ item.type }} · {{ Math.ceil(item.bytes / 1024) }} KB ·
            {{ item.folder || "根目录" }}</small
          >
          <div class="row">
            <input aria-label="重命名" v-model="item.name" /><select
              aria-label="素材分组"
              v-model="item.groupOverride"
            >
              <option :value="undefined">自动按来源分组</option>
              <option value="uploads">用户上传</option>
              <option v-for="p in d.projects" :value="p.id">
                {{ p.name }}
              </option>
            </select>
            <select v-model="item.kind">
              <option v-for="t in categories">{{ t }}</option>
            </select>
          </div>
          <input placeholder="标签" v-model="item.tags" />
          <label v-for="t in details"
            >{{ t }}<input v-model="item.details[t]"
          /></label>
          <label class="upload soft"
            >添加参考图 / 多角度图<input
              type="file"
              accept="image/*"
              multiple
              @change="files(($event.target as HTMLInputElement).files, true)"
          /></label>
          <div class="strip" v-if="item.refs.length">
            <img v-for="k in item.refs" :src="src(k)" />
          </div>
          <small>关联镜头　{{ references(active).join("、") || "无" }}</small>
          <div class="row">
            <button @click="batch(item.trash ? '恢复' : '回收', [active])">
              <Trash2 />{{ item.trash ? "恢复" : "移至回收站" }}</button
            ><button class="black" @click="active = ''">完成</button>
          </div>
        </div>
      </div></teleport
    >
  </section>
</template>
<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
  gap: 12px;
}
article {
  min-width: 0;
  background: white;
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
}
.preview {
  width: 100%;
  aspect-ratio: 16/10;
  background: #eeeee9;
  padding: 0;
  cursor: grab;
}
.preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
article .row {
  gap: 0;
  padding: 3px;
}
article .row button {
  padding: 4px;
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}
.listing {
  grid-template-columns: 1fr;
}
.listing article {
  display: flex;
  align-items: center;
}
.listing .preview {
  width: 72px;
}
.listing .row {
  min-width: 0;
  flex: 1;
}
.empty {
  padding: 32px;
  border: 1px dashed #c9c9c2;
  text-align: center;
  color: var(--gray);
}
.assetinfo {
  max-height: 92dvh;
  overflow: auto;
  width: min(520px, 94vw);
}
.assetinfo > img,
video,
audio {
  width: 100%;
  max-height: 30vh;
  object-fit: contain;
}
</style>
