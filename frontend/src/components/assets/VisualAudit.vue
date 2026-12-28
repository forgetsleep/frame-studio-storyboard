<script setup lang="ts">
import { computed, ref, onUnmounted, watch } from "vue";
import type { Doc, Shot } from "../../service";
import type { Project } from "../../api/projectRoles";
import { src } from "../../storage/media";
import { assetText, referencesFor } from "../../services/entities";
import { api, demo } from "../../api/client";
import { checkFrame } from "../../services/vision";
import { useStudio } from "../../store";
const { project, doc, allowed, visible } = defineProps<{
  project: Project;
  doc: Doc;
  allowed: boolean;
  visible: boolean;
}>();
const emit = defineEmits<{ save: []; draw: [s: Shot]; locate: [id: string] }>();
const store = useStudio();
const remote = ref<{ host: string; model: string }>(),
  cloud = ref(false);
watch(
  () => visible,
  async (on) => {
    if (on && !demo && !remote.value) {
      try {
        remote.value = await api("/me/chat-connections/server/vision");
      } catch {
        note.value = "云端视觉服务不可用，可使用本地模型";
      }
    }
  },
);
const model = ref("qwen2.5vl:7b"),
  peer = ref(false),
  selection = ref<string[]>([]),
  filter = ref(""),
  busy = ref(""),
  note = ref("");
type Report = {
  status: string;
  evidence: string;
  fix: string;
  stamp: string;
  done?: string;
};
const reports = ref<Record<string, Report>>({});
const rows = computed(() => {
  const all = doc.shots.flatMap((shot, i) =>
    referencesFor(project, shot).map(({ card, link }) => ({
      shot,
      i,
      card,
      link,
      key: shot.id + "/" + card.id,
      image: shot.images[shot.rev],
      setting: assetText(project, { entityLinks: [link] })[0],
    })),
  );
  const first = new Map<string, typeof all>();
  for (const r of all)
    if (r.image) {
      const pool = first.get(r.card.id) ?? [];
      if (pool.length < 2 && !pool.some((x) => x.image === r.image))
        pool.push(r);
      first.set(r.card.id, pool);
    }
  return all.map((r) => {
    const other = peer.value
      ? first.get(r.card.id)?.find((x) => x.image !== r.image)
      : undefined;
    const stamp = JSON.stringify([
      r.setting,
      r.card.revision,
      r.image,
      r.card.references,
      other?.image,
    ]);
    return {
      ...r,
      other,
      stamp,
      report: reports.value[r.key],
      stale: !!reports.value[r.key] && reports.value[r.key].stamp !== stamp,
    };
  });
});
type Row = (typeof rows.value)[number];
const shown = computed(() =>
  rows.value.filter((r) => !filter.value || r.card.id === filter.value),
);
const chosen = computed(() =>
  shown.value.filter((r) => r.image && selection.value.includes(r.key)),
);
const unlinked = computed(
  () => doc.shots.filter((s) => !referencesFor(project, s).length).length,
);
function select(changed = false) {
  selection.value = shown.value
    .filter((r) => r.image && (!changed || r.card.revision !== r.link.revision))
    .map((r) => r.key);
}
watch(
  () => visible,
  (on) => {
    if (!on) stop();
    else if (!selection.value.length) select();
  },
);
let ctrl: AbortController | undefined;
function stop() {
  ctrl?.abort();
}
onUnmounted(stop);
async function run() {
  if (!allowed || busy.value || !model.value.trim() || !chosen.value.length)
    return;
  const batch = chosen.value,
    name =
      cloud.value && remote.value ? remote.value.model : model.value.trim();
  if (
    !confirm(
      (cloud.value
        ? "向云端 " + remote.value?.host + " 的 "
        : "向本机 Ollama 的 ") +
        name +
        " 发送 " +
        batch.length +
        " 项画面、关联参考图、视觉设定与本镜例外" +
        (peer.value ? "及可用的对照镜头" : "") +
        "？",
    )
  )
    return;
  const signal = (ctrl = new AbortController()).signal;
  note.value = "";
  try {
    for (const [i, r] of batch.entries()) {
      if (
        signal.aborted ||
        !allowed ||
        !store.d.projects.includes(project) ||
        !store.d.docs.includes(doc)
      )
        break;
      if (!rows.value.some((x) => x.key === r.key && x.stamp === r.stamp))
        continue;
      busy.value =
        "检查 " + (i + 1) + " / " + batch.length + " · 镜 " + (r.i + 1);
      try {
        const result = await checkFrame(
          name,
          signal,
          (store.d.catalog[r.image]?.details?.["画面来源"] === "构图示意" ||
          r.shot.imageHistory?.[r.shot.rev]?.source === "构图示意"
            ? "此图为程序构图示意，未绘制的外观细节均返回无法判断。"
            : "") + r.setting,
          r.image,
          [...r.card.references],
          r.other?.image,
          cloud.value,
        );
        if (!signal.aborted)
          reports.value[r.key] = { ...result, stamp: r.stamp };
      } catch (e) {
        if (!signal.aborted)
          reports.value[r.key] = {
            status: "检查失败",
            evidence: (e as Error).message,
            fix: "",
            stamp: r.stamp,
          };
      }
    }
  } finally {
    busy.value = "";
    note.value = signal.aborted
      ? "已停止，保留完成的结果。"
      : "检查结束，请核对可见依据。";
  }
}
function writable(r: Row) {
  return (
    allowed &&
    !r.shot.locked &&
    doc.status !== "已完成" &&
    store.d.projects.includes(project) &&
    store.d.docs.includes(doc) &&
    doc.parent === project.id
  );
}
function applied(r: Row) {
  const field = r.report?.done === "edit" ? "edit" : "prompt";
  return (
    !!r.report &&
    r.shot[field].includes(
      "视觉修正（" +
        r.card.name.replaceAll("@", "＠") +
        "）：" +
        r.report.fix.trim(),
    )
  );
}
function apply(row: Row, refine = false) {
  const r = rows.value.find((x) => x.key === row.key);
  if (
    !r ||
    !writable(r) ||
    r.stale ||
    !r.report?.fix.trim() ||
    (r.report.done && applied(r)) ||
    busy.value
  )
    return;
  const s = r.shot,
    fix = r.report.fix.trim();
  if (fix.includes("@")) {
    note.value = "修正建议不能包含 @ 素材引用";
    return;
  }
  emit("save");
  const field = refine ? "edit" : "prompt";
  s[field] = [
    refine ? s.edit : s.prompt || s.desc || s.title,
    "视觉修正（" + r.card.name.replaceAll("@", "＠") + "）：" + fix,
  ]
    .filter(Boolean)
    .join("\n");
  r.report.done = field;
  store.touch(doc, "应用视觉修正 · 镜 " + (r.i + 1));
  note.value =
    "已追加到镜 " +
    (r.i + 1) +
    (refine ? " 局部修改要求" : " 提示词") +
    "。原图保留，进入绘图页确认后再生成。";
  if (refine) emit("draw", s);
}
</script>
<template>
  <section v-if="visible" class="audit">
    <strong>逐镜核对 · {{ doc.name }}</strong>
    <p>
      {{
        cloud
          ? "使用云端 " + remote?.host + " 的 " + remote?.model
          : "使用本机 Ollama 视觉模型"
      }}。每项发送当前画面、最多 3 张资产参考图及绘图设定，图片长边压缩至 1280
      像素。仅检查已保存的关联，{{ unlinked }}
      个镜头未关联资产。
    </p>
    <div class="tools">
      <select
        v-if="remote?.model"
        aria-label="视觉服务"
        v-model="cloud"
        :disabled="!!busy"
      >
        <option :value="false">本机 Ollama</option>
        <option :value="true">云端 · {{ remote.model }}</option>
      </select>
      <input
        v-if="!cloud"
        aria-label="视觉模型"
        v-model="model"
        :disabled="!!busy"
      />
      <select v-model="filter" :disabled="!!busy" @change="select()">
        <option value="">全部关联资产</option>
        <option v-for="c in project.entities" :value="c.id">
          {{ c.kind }} · {{ c.name }}
        </option>
      </select>
      <label
        ><input
          v-model="peer"
          type="checkbox"
          :disabled="!!busy"
        />加入同资产另一镜对照</label
      >
    </div>
    <div class="tools">
      <button @click="select()">全选有图项</button
      ><button @click="select(true)">仅选受影响项</button
      ><button @click="selection = []">清空</button>
      <button
        class="go"
        v-if="!busy"
        :disabled="!allowed || !chosen.length || (!cloud && !model.trim())"
        @click="run"
      >
        检查所选 · {{ chosen.length }}
      </button>
      <button v-else @click="stop">{{ busy }} · 停止</button>
    </div>
    <p role="status">{{ note }}</p>
    <p v-if="!shown.length">请先在资产页关联本分镜中的角色、场景或道具。</p>
    <article v-for="r in shown" :key="r.key">
      <div class="tools">
        <label
          ><input
            type="checkbox"
            v-model="selection"
            :value="r.key"
            :disabled="!r.image || !!busy"
          />
          镜 {{ r.i + 1 }} · {{ r.card.kind }}「{{ r.card.name }}」 v{{
            r.card.revision
          }}</label
        >
        <small v-if="r.link.revision !== r.card.revision"
          >设定已更新 · 待复核</small
        >
        <button @click="emit('locate', r.shot.id)">定位镜头</button>
        <button v-if="writable(r)" @click="emit('draw', r.shot)">
          前往绘图
        </button>
      </div>
      <div class="frames">
        <figure v-if="r.image">
          <img loading="lazy" :src="src(r.image)" />
          <figcaption>
            {{
              store.d.catalog[r.image]?.details?.["画面来源"] === "构图示意" ||
              r.shot.imageHistory?.[r.shot.rev]?.source === "构图示意"
                ? "构图示意 · 仅供预览"
                : "当前画面"
            }}
          </figcaption>
        </figure>
        <span v-else>尚无画面，生成或导入后可检查</span>
        <figure v-for="(k, i) in r.card.references">
          <img :src="src(k)" />
          <figcaption>参考 {{ i + 1 }}</figcaption>
        </figure>
        <figure v-if="r.other && r.image">
          <img :src="src(r.other.image)" />
          <figcaption>对照 · 镜 {{ r.other.i + 1 }}</figcaption>
        </figure>
      </div>
      <p>{{ r.setting }}</p>
      <template v-if="r.report">
        <strong v-if="r.report.done && !r.stale && applied(r)"
          >已应用修正 · 请前往绘图确认生成</strong
        ><strong v-else-if="r.stale">画面或设定已变动，请重新检查。</strong>
        <div v-else>
          <strong :class="{ warn: r.report.status !== '一致' }">{{
            r.report.status
          }}</strong>
          · {{ r.report.evidence }}
          <template v-if="r.report.status === '偏差' && writable(r)">
            <textarea
              aria-label="修正建议"
              maxlength="500"
              v-model="r.report.fix"
              rows="2"
            />
            <button
              class="go"
              :disabled="!!busy || !r.report.fix.trim()"
              @click="apply(r)"
            >
              追加到本镜提示词
            </button>
            <button
              :disabled="!!busy || !r.report.fix.trim()"
              @click="apply(r, true)"
            >
              追加到局部修改并前往绘图
            </button>
            <p v-if="r.shot.edit">
              该镜头已有局部修改要求，绘图时将使用原图。清空局部修改要求后可整张重新生成。
            </p>
          </template>
        </div>
      </template>
    </article>
  </section>
</template>
<style scoped>
.audit {
  line-height: 1.65;
  padding-bottom: 16px;
}
.tools,
.frames {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  margin: 10px 0;
}
article {
  border: 1px solid #d5e2db;
  background: white;
  padding: 12px 16px;
  border-radius: 12px;
  margin-top: 12px;
}
figure {
  margin: 0;
  flex: 1;
  min-width: 115px;
  max-width: 220px;
  text-align: center;
  color: #547062;
}
img {
  width: 100%;
  height: 115px;
  object-fit: contain;
  background: #eef2ee;
  border-radius: 8px;
}
button,
select,
input:not([type="checkbox"]),
textarea {
  border: 1px solid #ccdbd1;
  border-radius: 8px;
  padding: 7px;
  background: white;
}
textarea {
  display: block;
  width: 100%;
  margin: 9px 0;
  box-sizing: border-box;
}
button.go {
  background: #17553f;
  color: white;
}
button:disabled {
  opacity: 0.5;
}
.warn,
small {
  color: #9a491b;
}
</style>
