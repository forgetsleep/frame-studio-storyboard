<script setup lang="ts">
import { computed, ref, onUnmounted } from "vue";
import VisualAudit from "./VisualAudit.vue";
import AssetHistory from "./AssetHistory.vue";
import { revise, snapshotOf } from "../../services/assetVersions";
import { Boxes } from "lucide-vue-next";
import { useStudio } from "../../store";
import {
  type Doc,
  type Shot,
  type ProjectEntity,
  type EntityKind,
} from "../../service";
import { rights, type Project } from "../../api/projectRoles";
import { src } from "../../storage/media";
import {
  emptyEntity,
  hints,
  kinds,
  normalized,
  referencesFor,
  setLink,
  sources,
  proposals,
  scan,
  extractPrompt,
  type Candidate,
  type Source,
} from "../../services/entities";
import { options, request } from "../../services/ai";
import { api, demo } from "../../api/client";
import {
  endpoint,
  modelsOf,
  runModelTurn,
  type Catalog,
  type Connection,
} from "../../agent/connections";
const { project, doc, shot, readonly } = defineProps<{
  project: Project;
  doc?: Doc;
  shot?: Shot;
  readonly?: boolean;
}>();
const emit = defineEmits<{
  save: [];
  locate: [id: string];
  draw: [shot: Shot];
}>();
const store = useStudio(),
  modal = ref<HTMLDialogElement>();
const allowed = computed(
  () => rights(project).edit && !readonly && !project.archived,
);
const owner = computed(() => shot ?? doc);
const cards = computed(() => project.entities ?? []);
const optionsList = computed(() => sources(store.d.docs, project));
const current = computed(() =>
  optionsList.value.find((r) => r.doc === doc && r.shot === shot),
);
const kind = ref<EntityKind>("角色"),
  query = ref(""),
  view = ref("资产"),
  active = ref("");
const selected = computed(() => cards.value.find((c) => c.id === active.value));
const draft = ref<ProjectEntity>(),
  linked = ref<string[]>([]),
  exceptions = ref<Record<string, string>>({}),
  reviewed = ref<string[]>([]);
const list = computed(() =>
  cards.value.filter(
    (c) =>
      c.kind === kind.value &&
      [c.name, c.description, ...c.fields.map((f) => f.value)]
        .join(" ")
        .includes(query.value.trim()),
  ),
);
const linkedNow = computed(() =>
  owner.value ? referencesFor(project, owner.value) : [],
);
const changed = computed(() =>
  optionsList.value.flatMap((r) =>
    referencesFor(project, r.shot ?? r.doc)
      .filter((x) => x.card.revision !== x.link.revision)
      .map((x) => ({ ...x, r })),
  ),
);
const busy = ref(""),
  error = ref(""),
  notice = ref(""),
  goal = ref(""),
  mode = ref(-2),
  model = ref(options.model),
  models = ref<Connection[]>([]);
const candidates = ref<Candidate[]>([]),
  imageKey = ref("");
const library = computed(() =>
  store.d.assets.filter(
    (k) =>
      !store.d.catalog[k]?.trash &&
      /^image\/(png|jpeg|webp)$/.test(store.d.catalog[k]?.type),
  ),
);
let ctrl: AbortController | undefined;
let original = "";
function signature() {
  return JSON.stringify([
    cards.value,
    optionsList.value.map((r) => [
      r.id,
      r.fixed,
      r.text,
      (r.shot ?? r.doc).entityLinks,
    ]),
  ]);
}
function guard() {
  if (
    !allowed.value ||
    !store.d.projects.includes(project) ||
    signature() !== original
  )
    throw Error("项目内容或权限已变化，请重新打开核对");
}
function cancel() {
  ctrl?.abort();
}
onUnmounted(cancel);
function choose(c?: ProjectEntity) {
  active.value = c?.id ?? "";
  draft.value = c ? snapshotOf(c) : undefined;
  imageKey.value = "";
  error.value = "";
  linked.value = [];
  exceptions.value = {};
  reviewed.value = [];
  if (c)
    for (const r of optionsList.value) {
      const l = (r.shot ?? r.doc).entityLinks?.find((x) => x.id === c.id);
      if (l) {
        linked.value.push(r.id);
        exceptions.value[r.id] = l.override ?? "";
      }
    }
}
function newCard() {
  choose();
  draft.value = emptyEntity(kind.value);
  if (current.value && !current.value.fixed)
    linked.value.push(current.value.id);
}
function switchKind(k: EntityKind) {
  kind.value = k;
  query.value = "";
  choose(list.value[0]);
}
const modalOpen = ref(false);
async function open() {
  modalOpen.value = true;
  original = signature();
  view.value = "资产";
  query.value = "";
  notice.value = "";
  candidates.value = [];
  const first = linkedNow.value[0]?.card ?? cards.value[0];
  kind.value = first?.kind ?? "角色";
  choose(first);
  modal.value?.showModal();
  if (!demo && !models.value.length) {
    try {
      const catalog = await api<Catalog>(endpoint);
      models.value = catalog.connections
        .filter((c) => c.enabled)
        .flatMap((c) => modelsOf(c).map((model) => ({ ...c, model })));
    } catch {
      error.value = "未能读取对话连接，可用本机 Ollama 或按名称匹配";
    }
  }
}
function finish(text: string) {
  project.time = Date.now();
  store.log(text + " · " + project.name);
  original = signature();
  notice.value = text;
  error.value = "";
  candidates.value = [];
}
function save() {
  if (!draft.value) return;
  try {
    guard();
    const card = normalized(draft.value, project),
      old = selected.value;
    const modified =
      old && JSON.stringify(snapshotOf(old)) !== JSON.stringify(card);
    if (modified) revise(old, card);
    const affected = optionsList.value.filter(
      (r) =>
        linked.value.includes(r.id) &&
        (r.shot ?? r.doc).entityLinks?.some((l) => l.id === card.id),
    );
    if (
      modified &&
      affected.length &&
      !confirm(
        "将更新 " +
          affected.length +
          " 处引用。镜头原文、局部例外与已有图片会保留，相关镜头将标记为待复核。",
      )
    )
      return;
    emit("save");
    if (old) Object.assign(old, card);
    else (project.entities ??= []).push(card);
    for (const r of optionsList.value) {
      if (r.fixed) continue;
      const target = r.shot ?? r.doc,
        prior = target.entityLinks?.find((l) => l.id === card.id);
      const add = linked.value.includes(r.id),
        note = exceptions.value[r.id] ?? "",
        ack = !modified && reviewed.value.includes(r.id);
      if (
        !!prior === add &&
        (!add || ((prior?.override ?? "") === note && !ack))
      )
        continue;
      setLink(target, card, add, note, ack);
      store.touch(r.doc);
    }
    finish("已保存" + card.kind + "「" + card.name + "」");
    choose(cards.value.find((c) => c.id === card.id));
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function restoreAsset(version: number) {
  try {
    guard();
    const c = selected.value,
      past = c?.history?.find((v) => v.revision === version);
    if (!c || !past) throw Error("未找到历史版本");
    const next = normalized(snapshotOf(past), project);
    const count = optionsList.value.filter((r) =>
      (r.shot ?? r.doc).entityLinks?.some((x) => x.id === c.id),
    ).length;
    if (
      !confirm(
        "恢复 v" +
          version +
          " 为新版本？将保留历史及原图，" +
          count +
          " 处关联需要复核。未保存的卡片编辑将丢弃。",
      )
    )
      return;
    revise(c, next);
    Object.assign(c, next);
    finish("已恢复 " + c.name + " v" + version + " → v" + c.revision);
    choose(c);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function remove() {
  try {
    guard();
    const old = selected.value;
    if (!old) return;
    if (
      optionsList.value.some((r) =>
        (r.shot ?? r.doc).entityLinks?.some((x) => x.id === old.id),
      )
    )
      throw Error("资产仍有引用，请先解除关联并保存");
    if (!confirm("移除资产卡片及全部历史版本？素材库中的原图会保留。")) return;
    project.entities = cards.value.filter((c) => c.id !== old.id);
    finish("已移除资产卡片");
    choose(list.value[0]);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function attach(k: string) {
  if (!draft.value || !k || draft.value.references.includes(k)) return;
  if (draft.value.references.length >= 3)
    throw Error("一张卡片最多 3 张参考图");
  draft.value.references.push(k);
  imageKey.value = "";
}
async function upload(e: Event) {
  const input = e.target as HTMLInputElement,
    file = input.files?.[0];
  if (!file) return;
  busy.value = "上传参考图";
  error.value = "";
  try {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type))
      throw Error("请选择 PNG、JPEG 或 WebP 图片");
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    const key = await store.upload(file);
    if (!key) throw Error("上传失败，请重试");
    attach(key);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = "";
    input.value = "";
  }
}
async function extract() {
  const controller = (ctrl = new AbortController());
  candidates.value = [];
  notice.value = error.value = "";
  try {
    guard();
    const rows = optionsList.value.filter((r) => !r.fixed && r.text.trim());
    if (!rows.length) throw Error("没有可关联的脚本或镜头文字");
    if (mode.value === -2) candidates.value = scan(rows, project);
    else {
      const entities: unknown[] = [];
      const connection = models.value[mode.value];
      for (let i = 0; i < rows.length; i += 20) {
        busy.value =
          "提取中 " + Math.min(i + 20, rows.length) + " / " + rows.length;
        const group = rows.slice(i, i + 20);
        const data = {
          goal: goal.value,
          existing: cards.value.map((c) => ({ kind: c.kind, name: c.name })),
          sources: group.map(({ id, label, text }) => ({ id, label, text })),
        };
        let raw: unknown;
        if (connection) {
          const reply = await runModelTurn(
            connection,
            {
              system: extractPrompt,
              messages: [{ role: "user", content: JSON.stringify(data) }],
              tools: [],
            },
            controller.signal,
          );
          raw = JSON.parse(
            (reply.text ?? "")
              .trim()
              .replace(/^\x60\x60\x60(?:json)?\s*|\x60\x60\x60$/gi, ""),
          );
        } else {
          if (!model.value.trim()) throw Error("请输入模型名");
          raw = await request(
            "creative-plan",
            { instruction: extractPrompt, ...data },
            model.value.trim(),
            controller.signal,
            (v) => v,
            true,
          );
        }
        if (controller.signal.aborted) return;
        if (!Array.isArray((raw as any)?.entities))
          throw Error("模型未返回有效列表");
        for (const x of (raw as any).entities)
          if (Array.isArray(x?.sources))
            entities.push({
              ...x,
              sources: x.sources.filter((key: string) =>
                group.some((r) => r.id === key),
              ),
            });
      }
      guard();
      candidates.value = proposals({ entities }, rows, project);
    }
    if (!candidates.value.length)
      notice.value = "未匹配到可关联的资产。可手动新建或补充脚本标注。";
  } catch (e) {
    if (!controller.signal.aborted) error.value = (e as Error).message;
  } finally {
    busy.value = "";
  }
}
function accept() {
  try {
    guard();
    const chosen = candidates.value.filter((c) => c.chosen && c.ids.length);
    if (!chosen.length) throw Error("请至少选择一项资产和来源");
    const ready = chosen.map((c) => ({
      card: c.existing ? c.card : normalized(c.card, project),
      ids: c.ids,
      existing: c.existing,
    }));
    emit("save");
    for (const c of ready) {
      if (!c.existing) (project.entities ??= []).push(c.card);
      for (const r of optionsList.value) {
        const target = r.shot ?? r.doc;
        if (
          !r.fixed &&
          c.ids.includes(r.id) &&
          !target.entityLinks?.some((l) => l.id === c.card.id)
        ) {
          setLink(target, c.card, true);
          store.touch(r.doc);
        }
      }
    }
    finish("已处理 " + chosen.length + " 项资产，原有字段与例外保留");
    view.value = "资产";
    kind.value = ready[0].card.kind;
    query.value = "";
    choose(cards.value.find((x) => x.id === ready[0].card.id));
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function linkedTo(r: Source) {
  return (r.shot ?? r.doc).entityLinks?.find((l) => l.id === active.value);
}
function review(card: ProjectEntity, r: Source) {
  view.value = "资产";
  kind.value = card.kind;
  query.value = "";
  choose(card);
  reviewed.value = [r.id];
}
</script>
<template>
  <button @click="open">
    <Boxes :size="16" />项目资产{{
      linkedNow.length ? " · " + linkedNow.length : ""
    }}
  </button>
  <Teleport to="body">
    <dialog
      class="assetsBox"
      ref="modal"
      @close="
        cancel();
        modalOpen = false;
      "
      aria-label="项目资产库"
      @keydown.stop
    >
      <header>
        <strong>项目资产库 · {{ project.name }}</strong
        ><button @click="modal?.close()">
          {{ busy ? "取消并关闭" : "关闭" }}
        </button>
      </header>
      <p role="alert" v-if="error">{{ error }}</p>
      <p v-if="notice">{{ notice }}</p>
      <fieldset :disabled="!!busy">
        <div class="bar">
          <button
            v-for="v in [
              '资产',
              'AI 提取',
              '影响复核',
              ...(doc?.type === '分镜' ? ['AI 视觉检查'] : []),
            ]"
            :disabled="v === 'AI 提取' && !allowed"
            :class="{ active: view === v }"
            @click="
              view = v;
              error = notice = '';
            "
          >
            {{ v }}{{ v === "影响复核" ? " · " + changed.length : "" }}
          </button>
        </div>
        <template v-if="view === '资产'">
          <div class="bar">
            <button
              v-for="k in kinds"
              :class="{ active: k === kind }"
              @click="switchKind(k)"
            >
              {{ k }} · {{ cards.filter((c) => c.kind === k).length }}
            </button>
            <input
              type="search"
              v-model="query"
              placeholder="搜索资产和特征"
            /><button class="primary" v-if="allowed" @click="newCard">
              新建{{ kind }}
            </button>
          </div>
          <div class="split">
            <nav>
              <p v-if="!list.length">
                暂无匹配的{{ kind }}。可从脚本提取，也可手动新建。
              </p>
              <button
                v-for="c in list"
                :key="c.id"
                :class="{ active: active === c.id }"
                @click="choose(c)"
              >
                <img v-if="c.references[0]" :src="src(c.references[0])" /><span
                  >{{ c.name
                  }}<small
                    >v{{ c.revision
                    }}{{
                      linkedNow.some((x) => x.card.id === c.id)
                        ? " · 当前已关联"
                        : ""
                    }}</small
                  ></span
                >
              </button>
            </nav>
            <div v-if="draft">
              <AssetHistory
                v-if="selected"
                :key="selected.id"
                :card="selected"
                :allowed="allowed"
                @restore="restoreAsset"
              />
              <fieldset :disabled="!allowed">
                <label
                  >名称<input
                    v-model="draft.name"
                    maxlength="60"
                    aria-label="资产名称"
                    placeholder="当前项目内的唯一名称"
                /></label>
                <label
                  >视觉设定<textarea
                    v-model="draft.description"
                    rows="3"
                    maxlength="1500"
                    placeholder="写下多个镜头应保持一致的特征"
                  />
                </label>
                <div class="bar">
                  <button
                    v-for="name in hints[kind]"
                    @click="
                      draft.fields.push({ name, value: '', visual: true })
                    "
                  >
                    ＋ {{ name }}</button
                  ><button
                    @click="
                      draft.fields.push({ name: '', value: '', visual: false })
                    "
                  >
                    ＋ 自定义字段
                  </button>
                </div>
                <div class="bar attribute" v-for="(f, i) in draft.fields">
                  <input
                    v-model="f.name"
                    maxlength="40"
                    placeholder="字段名"
                  /><input
                    v-model="f.value"
                    maxlength="500"
                    placeholder="字段值"
                  />
                  <label
                    ><input type="checkbox" v-model="f.visual" />用于绘图</label
                  ><button @click="draft.fields.splice(i, 1)">移除</button>
                </div>
                <h4>参考图 · {{ draft.references.length }} / 3</h4>
                <div class="bar">
                  <button
                    v-for="(key, i) in draft.references"
                    :key="key"
                    title="点击移除参考图"
                    @click="draft.references.splice(i, 1)"
                  >
                    <img :src="src(key)" />{{ i ? "移除" : "主图 ×" }}
                  </button>
                </div>
                <div class="bar" v-if="draft.references.length < 3">
                  <label
                    >上传图片<input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      @change="upload"
                  /></label>
                  <select v-model="imageKey" aria-label="素材库图片">
                    <option value="">从素材库选择</option>
                    <option v-for="k in library" :value="k">
                      {{ store.d.catalog[k].name }}
                    </option>
                  </select>
                  <button :disabled="!imageKey" @click="attach(imageKey)">
                    添加图片
                  </button>
                </div>
                <h4>关联脚本和镜头 · {{ linked.length }}</h4>
                <p>
                  引用共享设定，不改写原文。可针对某一镜补充例外，已完成文档和锁定镜头不能改动关联。
                </p>
                <div class="links">
                  <div
                    v-for="r in optionsList"
                    :key="r.id"
                    :class="{ current: current?.id === r.id }"
                  >
                    <label
                      ><input
                        type="checkbox"
                        v-model="linked"
                        :value="r.id"
                        :disabled="r.fixed"
                      />
                      {{ r.label }} {{ r.fixed ? "· 只读" : "" }}
                      {{ current?.id === r.id ? "· 当前" : "" }}</label
                    >
                    <small>{{ r.text.slice(0, 84) }}</small>
                    <input
                      v-if="r.shot && linked.includes(r.id)"
                      v-model="exceptions[r.id]"
                      :disabled="r.fixed"
                      maxlength="400"
                      placeholder="本镜例外，如改穿雨衣"
                    />
                    <label
                      v-if="
                        linkedTo(r) &&
                        linkedTo(r)?.revision !== selected?.revision
                      "
                      ><input
                        type="checkbox"
                        v-model="reviewed"
                        :value="r.id"
                        :disabled="r.fixed"
                      />
                      核对后采用新版标记</label
                    >
                  </div>
                </div>
                <footer>
                  <button v-if="selected" @click="remove">移除卡片</button
                  ><button class="primary" @click="save">保存资产与关联</button>
                </footer>
              </fieldset>
            </div>
            <p v-else>选择一张卡片查看视觉设定、参考图与镜头引用。</p>
          </div>
        </template>
        <template v-else-if="view === 'AI 提取'">
          <p>
            扫描本项目所有可编辑脚本与镜头。已有同名资产只增加关联，保留手动编辑。
          </p>
          <div class="bar">
            <select aria-label="提取方式" v-model="mode">
              <option :value="-2">本地 · 标签与名称匹配</option>
              <option :value="-1">本机 Ollama</option>
              <option v-for="(m, i) in models" :value="i">
                {{ m.name }} · {{ m.model }}
              </option>
            </select>
            <input
              v-if="mode === -1"
              v-model="model"
              aria-label="Ollama 模型"
            />
          </div>
          <p v-if="mode === -2">
            识别「角色：小林」「场景：教室」「道具：信件」等单行标签，并在其他镜头中查找同名文字。
          </p>
          <template v-else>
            <textarea
              v-model="goal"
              placeholder="如只提取反复出现的角色、场景和道具"
            />
            <p>
              将向所选模型发送脚本文字、创作设定、镜头描述、提示词、可见自定义字段及已有资产名称，不发送图片。每批
              20 条，可能计费。
            </p></template
          >
          <button class="primary" @click="extract">
            {{ busy || "提取并匹配" }}
          </button>
          <article v-for="item in candidates" :key="item.card.id">
            <label
              ><input type="checkbox" v-model="item.chosen" />
              {{ item.card.kind }} · {{ item.card.name }}
              {{ item.existing ? "· 复用已有" : "· 新建" }}</label
            >
            <p>
              {{ item.card.description }}
              {{
                item.card.fields.map((f) => f.name + "：" + f.value).join("，")
              }}
            </p>
            <details>
              <summary>核对来源 · {{ item.ids.length }}</summary>
              <label
                class="source"
                v-for="r in optionsList.filter((r) => !r.fixed)"
                ><input type="checkbox" v-model="item.ids" :value="r.id" />
                {{ r.label }}<small>{{ r.text.slice(0, 120) }}</small></label
              >
            </details>
          </article>
          <footer v-if="candidates.length">
            <button class="primary" @click="accept">建立所选资产与关联</button>
          </footer>
        </template>
        <template v-else-if="view === '影响复核'">
          <p>
            设定更新后，绘图读取最新版本，已有图片不会自动重画。请逐镜核对服装、场景和道具。
          </p>
          <article v-for="x in changed">
            {{ x.card.kind }} · {{ x.card.name }}　v{{ x.link.revision }} → v{{
              x.card.revision
            }}
            <p>{{ x.r.label }} · {{ x.r.text.slice(0, 70) }}</p>
            <button @click="review(x.card, x.r)">查看引用</button>
          </article>
          <p v-if="!changed.length">目前没有待复核的资产变更。</p>
        </template>
      </fieldset>
      <VisualAudit
        v-if="doc?.type === '分镜'"
        :key="doc.id"
        v-show="view === 'AI 视觉检查'"
        :visible="modalOpen && view === 'AI 视觉检查'"
        :project="project"
        :doc="doc"
        :allowed="allowed"
        @save="emit('save')"
        @locate="
          modal?.close();
          emit('locate', $event);
        "
        @draw="
          modal?.close();
          emit('draw', $event);
        "
      />
    </dialog>
  </Teleport>
</template>
<style scoped>
.assetsBox {
  width: min(930px, 96vw);
  margin: auto;
  padding: 0 22px;
  max-height: 90dvh;
  overflow: auto;
  border: none;
  border-radius: 18px;
  color: #24372e;
  background: #fafbf8;
  overflow-wrap: anywhere;
  font-size: 14px;
}
.assetsBox::backdrop {
  background: #13271c99;
}
header,
footer,
.bar,
nav button {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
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
  border-bottom: 1px solid #dee5dc;
  font-size: 17px;
}
footer {
  bottom: 0;
  justify-content: flex-end;
}
.bar {
  margin: 12px 0;
}
fieldset,
nav {
  margin: 0;
  padding: 0;
  min-width: 0;
  border: 0;
}
.split {
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr);
  gap: 18px;
  padding-bottom: 18px;
}
nav {
  max-height: 63vh;
  overflow: auto;
}
nav button {
  width: 100%;
  justify-content: flex-start;
  text-align: left;
  margin-bottom: 6px;
}
img {
  width: 54px;
  height: 54px;
  object-fit: cover;
  border-radius: 8px;
}
small {
  display: block;
  color: #60746a;
  margin-top: 5px;
  white-space: pre-line;
}
p,
small {
  line-height: 1.6;
}
label {
  line-height: 2;
}
input:not([type="checkbox"]),
textarea,
select {
  max-width: 100%;
  min-width: 0;
  padding: 9px;
  border: 1px solid #d6e1d8;
  border-radius: 8px;
  box-sizing: border-box;
}
textarea,
label > input:not([type="checkbox"]) {
  display: block;
  width: 100%;
}
.attribute input {
  flex: 1;
  min-width: 90px;
}
input[type="checkbox"] {
  accent-color: #186448;
}
.active,
.current {
  background: #e1f0e6;
  color: #11583e;
}
.links {
  max-height: 260px;
  overflow: auto;
}
.links > div,
article,
.source {
  display: block;
  padding: 10px;
  border: 1px solid #e0e8e0;
  border-radius: 10px;
  margin-bottom: 7px;
}
.primary {
  background: #17553f;
  color: white;
  padding: 10px 15px;
  border-radius: 9px;
}
summary {
  cursor: pointer;
}
[role="alert"] {
  color: #a23b22;
}
</style>
