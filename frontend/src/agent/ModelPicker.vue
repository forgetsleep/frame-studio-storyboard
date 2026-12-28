<script setup lang="ts">
import { ref, computed } from "vue";
import {
  Cable,
  ChevronDown,
  X,
  Plus,
  Trash2,
  Check,
  KeyRound,
  RefreshCw,
} from "lucide-vue-next";
import { api, demo } from "../api/client";
import {
  endpoint,
  defaults,
  protocols,
  modelsOf,
  fetchModels,
  fetchConnectionModels,
  type Connection,
  type Catalog,
  type ModelList,
} from "./connections";
type Mode = "list" | "add" | "edit";
const props = defineProps<{ value?: Connection; disabled: boolean }>();
const emit = defineEmits<{ choose: [value?: Connection] }>();
const listId = "model-options-" + Math.random().toString(36).slice(2, 8);
const dialog = ref<HTMLDialogElement>(),
  list = ref<Connection[]>([]),
  bases = ref<string[]>([]),
  mode = ref<Mode>("list"),
  editingId = ref(""),
  pending = ref(false),
  status = ref(""),
  error = ref(""),
  name = ref(""),
  base = ref(""),
  models = ref<string[]>(["", "", "", ""]),
  protocol = ref("openai"),
  customProtocol = ref(false),
  fetched = ref<ModelList>({ models: [], truncated: false }),
  secret = ref<HTMLInputElement>();
const preset = computed(() => defaults[base.value]);
const isGo = computed(() =>
  base.value.startsWith("https://opencode.ai/inference/go/"),
);
const example = computed(() => preset.value?.[2] || "");
const title = computed(() =>
  mode.value === "add"
    ? "添加个人连接"
    : mode.value === "edit"
      ? "编辑模型"
      : "模型与 API Key",
);
const activeModels = computed(() => [
  ...new Set(models.value.map((m) => m.trim()).filter(Boolean)),
]);
function modelPlaceholder(i: number) {
  return i === 0 && example.value ? `例如 ${example.value}` : "留空";
}
function normalize(c: Connection): Connection {
  const ms = modelsOf(c);
  return { ...c, models: ms, model: c.model || ms[0] || "" };
}
function clearFetched() {
  fetched.value = { models: [], truncated: false };
}
function resetForm() {
  if (secret.value) secret.value.value = "";
  mode.value = "list";
  editingId.value = "";
  customProtocol.value = false;
  models.value = ["", "", "", ""];
  clearFetched();
}
function clear() {
  resetForm();
  status.value = "";
  error.value = "";
}
async function attempt(action: () => Promise<void>) {
  if (pending.value) return;
  pending.value = true;
  error.value = status.value = "";
  try {
    await action();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    pending.value = false;
  }
}
async function refresh() {
  const catalog = await api<Catalog>(endpoint);
  list.value = catalog.connections.map(normalize);
  bases.value = catalog.allowedBases;
  if (props.value) {
    const current = list.value.find(
      (c) => c.id === props.value!.id && c.enabled,
    );
    if (!current || !modelsOf(current).includes(props.value!.model))
      emit("choose", undefined);
  }
}
function open() {
  clear();
  dialog.value?.showModal();
  if (!demo) attempt(refresh);
}
function choose(c?: Connection) {
  emit("choose", c);
  dialog.value?.close();
}
function chooseModel(c: Connection, model: string) {
  choose({ ...c, model });
}
function usePresetProtocol() {
  protocol.value = preset.value?.[1] || "openai";
  customProtocol.value = false;
  clearFetched();
}
function selectBase() {
  name.value = preset.value?.[0] || "第三方网关";
  protocol.value = preset.value?.[1] || "openai";
  models.value = ["", "", "", ""];
  customProtocol.value = false;
  clearFetched();
  if (secret.value) secret.value.value = "";
}
function add() {
  clear();
  mode.value = "add";
  base.value = bases.value[0] || "";
  selectBase();
}
function startEdit(c: Connection) {
  clear();
  mode.value = "edit";
  editingId.value = c.id;
  base.value = c.baseUrl;
  name.value = c.name;
  protocol.value = c.protocol;
  customProtocol.value = !preset.value || preset.value[1] !== c.protocol;
  models.value = [...modelsOf(c), "", "", "", ""].slice(0, 4);
}
function fetchList() {
  if (pending.value) return;
  const apiKey = secret.value?.value.trim() || "";
  if (mode.value === "add" && !apiKey)
    return void (error.value = "请先填写 API Key，再获取模型列表");
  return attempt(async () => {
    const result =
      mode.value === "edit" && editingId.value
        ? await fetchConnectionModels(editingId.value)
        : await fetchModels({
            protocol: protocol.value,
            baseUrl: base.value,
            apiKey,
          });
    fetched.value = { models: result.models, truncated: result.truncated };
    status.value = `已获取 ${result.models.length} 个模型${result.truncated ? "（仅显示前 300 个）" : ""}。点击下方模型框可下拉选择或直接输入。`;
  });
}
function save() {
  if (pending.value) return;
  const chosen = activeModels.value;
  const trimmedName = name.value.trim();
  if (!trimmedName) return void (error.value = "请填写连接名称");
  if (!chosen.length)
    return void (error.value = "请至少填写或选择一个模型 ID");
  if (chosen.length > 4) return void (error.value = "最多保存 4 个模型");
  const valid = chosen.every(
    (m) =>
      /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,159}$/.test(m) &&
      (protocol.value !== "gemini" ||
        /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(m)),
  );
  if (!valid)
    return void (error.value =
      "模型 ID 含不支持的字符或格式不正确，请从获取的列表选择或核对名称");
  const apiKey = secret.value?.value.trim() || "";
  if (mode.value === "add" && !apiKey)
    return void (error.value = "请填写 API Key");
  return attempt(async () => {
    if (mode.value === "edit" && editingId.value) {
      const saved = normalize(
        await api<Connection>(`${endpoint}/${editingId.value}`, "PATCH", {
          name: trimmedName,
          models: chosen,
        }),
      );
      list.value = list.value.map((c) => (c.id === saved.id ? saved : c));
      if (
        props.value?.id === saved.id &&
        !modelsOf(saved).includes(props.value.model)
      )
        emit("choose", undefined);
      resetForm();
      status.value = "已保存修改，可在列表中重新选择模型用于本次对话。";
    } else {
      const saved = normalize(
        await api<Connection>(endpoint, "POST", {
          name: trimmedName,
          baseUrl: base.value,
          protocol: protocol.value,
          models: chosen,
          apiKey,
        }),
      );
      resetForm();
      list.value.push(saved);
      status.value =
        "已加密保存。可选择其中任一模型用于本次对话，或先测试连接。";
    }
  });
}
function test(c: Connection) {
  const first = c.model || modelsOf(c)[0] || "";
  attempt(async () => {
    await api(
      `${endpoint}/${c.id}/test`,
      "POST",
      {},
      new AbortController().signal,
    );
    status.value = `${c.name} · ${first} 已返回文本，连接正常`;
  });
}
function remove(c: Connection) {
  if (
    !confirm(
      `删除个人连接「${c.name}」及保存的密钥？此操作不会撤销服务商的 Key。`,
    )
  )
    return;
  attempt(async () => {
    await api(`${endpoint}/${c.id}`, "DELETE");
    list.value = list.value.filter((x) => x.id !== c.id);
    if (props.value?.id === c.id) emit("choose", undefined);
    status.value = "已删除个人连接";
  });
}
</script>
<template>
  <button
    class="picker"
    :disabled="disabled"
    title="模型与 API Key"
    @click="open"
  >
    <Cable /><span>{{
      value
        ? value.name + (modelsOf(value).length > 1 ? " · " + value.model : "")
        : "本地模拟"
    }}</span
    ><ChevronDown />
  </button>
  <Teleport to="body"
    ><dialog
      class="model-box"
      ref="dialog"
      @close="clear"
      @cancel="
        (e) => {
          if (pending) e.preventDefault();
        }
      "
    >
      <div class="row head">
        <b class="grow">{{ title }}</b
        ><button title="关闭" :disabled="pending" @click="dialog?.close()">
          <X />
        </button>
      </div>
      <p v-if="demo">
        演示版只使用本地模拟。请登录正式版，在「新建对话」顶部管理个人 API Key。
      </p>
      <form
        v-else-if="mode !== 'list'"
        class="form"
        @submit.prevent="save"
        autocomplete="off"
      >
        <div class="body">
          <label
            >服务商 / 网关<select
              v-model="base"
              @change="selectBase"
              :disabled="pending || mode === 'edit'"
            >
              <option v-for="b in bases" :key="b" :value="b">
                {{ defaults[b]?.[0] || "自定义" }} · {{ b }}
              </option>
            </select></label
          >
          <small v-if="mode === 'add'"
            >常见服务商已自动匹配接口格式，更换网关会清空密钥。</small
          >
          <small v-else
            >编辑已有连接不会更换服务商与 API Key；如需更换请删除后重新添加。</small
          >
          <template v-if="preset && !customProtocol">
            <div class="auto-protocol">
              <div>
                <span>接口格式</span><b>{{ protocols[protocol] }}</b>
              </div>
              <button
                v-if="mode === 'add'"
                type="button"
                class="link"
                :disabled="pending"
                @click="customProtocol = true"
              >
                手动指定
              </button>
            </div>
            <small>已根据所选服务商自动识别，通常无需修改。</small>
          </template>
          <template v-else>
            <label
              >{{
                mode === "edit"
                  ? "接口格式（保持不变）"
                  : preset
                    ? "接口格式（手动）"
                    : "接口格式"
              }}<select
                v-model="protocol"
                @change="clearFetched"
                :disabled="pending || mode === 'edit'"
              >
                <option v-for="(item, id) in protocols" :key="id" :value="id">
                  {{ item }}
                </option>
              </select></label
            >
            <small v-if="mode === 'edit'"
              >编辑时保持原有接口格式与 API Key。</small
            >
            <small v-else-if="!preset"
              >此网关未预置，请按服务商文档选择请求格式；不确定时可选 OpenAI
              兼容 · Bearer。</small
            >
            <small v-else
              >已切换为手动指定。<button
                type="button"
                class="link"
                :disabled="pending"
                @click="usePresetProtocol"
              >
                恢复自动识别
              </button></small
            >
          </template>
          <label
            >连接名称<input
              v-model="name"
              maxlength="60"
              required
              :disabled="pending"
          /></label>
          <template v-if="mode === 'add'">
            <label
              >API Key<input
                type="password"
                autocomplete="new-password"
                autocapitalize="off"
                spellcheck="false"
                ref="secret"
                placeholder="粘贴密钥，不需要添加 Bearer"
                required
                :disabled="pending"
            /></label>
            <small
              >请仅向可信网关提交密钥。保存不会调用外部服务。密钥由绘镜后端加密保管，无法在页面回显。</small
            >
          </template>
          <small v-else>API Key 保持不变，无需重新填写。</small>

          <div class="models-head">
            <b class="section-title">可用模型（最多 4 个，至少 1 个）</b>
            <button
              type="button"
              class="link fetch-link"
              :disabled="pending"
              @click="fetchList"
            >
              <RefreshCw />{{
                fetched.models.length ? "重新获取模型列表" : "获取模型列表"
              }}
            </button>
          </div>
          <small v-if="mode === 'add'"
            >点击「获取模型列表」会用当前 API Key
            实际请求服务商，既能拿到接口里的准确模型 ID，也可同时验证 Key
            是否可用；不获取也可以直接手动填写。</small
          >
          <small v-else
            >点击「获取模型列表」会使用已保存的 API Key
            请求服务商，可用于新增或替换当前连接的模型。</small
          >
          <div class="model-slots">
            <input
              v-for="(m, i) in models"
              :key="i"
              v-model="models[i]"
              :list="listId"
              maxlength="160"
              :placeholder="modelPlaceholder(i)"
              :aria-label="'模型 ' + (i + 1)"
              :disabled="pending"
            />
          </div>
          <datalist :id="listId">
            <option v-for="m in fetched.models" :key="m" :value="m" />
          </datalist>
          <small v-if="fetched.models.length"
            >共获取 {{ fetched.models.length }} 个模型{{
              fetched.truncated ? "（仅显示前 300 个）" : ""
            }}。点击任意模型框可下拉选择，可直接修改，留空行会被忽略。</small
          >
          <small v-else
            >默认提供 4
            个空白模型槽，填写几个就保存几个；获取列表后可从下拉中选择或替换。</small
          >
          <small v-if="isGo"
            >OpenCode Go：模型 ID 不要加 opencode-go/ 前缀。</small
          >
          <p v-if="pending" role="status">正在请求，请稍候…</p>
          <p v-else-if="status" role="status" class="success">{{ status }}</p>
          <p class="warning" role="alert" v-if="error">{{ error }}</p>
        </div>
        <div class="row buttons">
          <button type="button" :disabled="pending" @click="clear">
            返回</button
          ><button class="black" :disabled="pending">
            <KeyRound />{{ mode === "edit" ? "保存修改" : "加密保存" }}
          </button>
        </div>
      </form>
      <div v-else class="body">
        <p>
          个人连接跟随账号，不与团队共享。每个连接最多保存 4
          个模型，点击模型名称用于本次对话。
        </p>
        <button class="entry" :disabled="pending" @click="choose()">
          本地模拟<span class="grow" /><Check v-if="!value" />
        </button>
        <div v-for="c in list" :key="c.id" class="conn">
          <div class="row conn-head">
            <div class="grow">
              <strong
                >{{ c.name }} · {{ c.shared ? "服务端共享" : "个人" }}</strong
              >
              <small>{{ protocols[c.protocol] }}</small>
              <small
                >{{ c.baseUrl }}{{ c.enabled ? "" : " · 网关已停用" }}</small
              >
            </div>
            <button
              class="soft"
              :disabled="!c.enabled || pending"
              @click="test(c)"
            >
              测试</button
            ><button
              v-if="!c.shared"
              class="soft"
              :disabled="pending"
              @click="startEdit(c)"
            >
              编辑</button
            ><button
              v-if="!c.shared"
              title="删除连接"
              :disabled="pending"
              @click="remove(c)"
            >
              <Trash2 />
            </button>
          </div>
          <div class="models-pick">
            <button
              v-for="m in modelsOf(c)"
              :key="m"
              class="model-option"
              :class="{
                picked: value?.id === c.id && value.model === m,
              }"
              :disabled="!c.enabled || pending"
              @click="chooseModel(c, m)"
            >
              <span>{{ m }}</span
              ><Check v-if="value?.id === c.id && value.model === m" />
            </button>
          </div>
        </div>
        <button
          class="black add"
          @click="add"
          :disabled="!bases.length || pending"
        >
          <Plus />添加个人连接
        </button>
        <p v-if="pending" role="status">正在请求，请稍候…</p>
        <p v-else-if="status" role="status" class="success">{{ status }}</p>
        <p class="warning" role="alert" v-if="error">{{ error }}</p>
      </div>
    </dialog></Teleport
  >
</template>
<style scoped>
.picker {
  background: #f1f3fd;
  color: #475887;
  font-size: 12px;
  min-width: 60px;
}
.picker span {
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.model-box {
  width: min(520px, 94vw);
  max-height: 90dvh;
  border: 1px solid #dededa;
  border-radius: 16px;
  padding: 22px;
  color: #202022;
  background: white;
}
.model-box[open] {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.model-box .head {
  flex: none;
}
.model-box .body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}
.model-box .form {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.model-box b {
  font-size: 17px;
}
.model-box p,
.model-box small {
  color: #666861;
  line-height: 1.65;
  overflow-wrap: anywhere;
  display: block;
}
.model-box label {
  display: grid;
  gap: 5px;
  margin: 13px 0;
  font-weight: 500;
}
.model-box input,
.model-box select {
  padding: 10px 12px;
  border: 1px solid #d9dbd6;
  border-radius: 8px;
  width: 100%;
  max-width: 100%;
  background: white;
}
.auto-protocol {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 13px 0 4px;
  padding: 10px 12px;
  border: 1px solid #e3e6f3;
  border-radius: 8px;
  background: #f6f7fc;
}
.auto-protocol span {
  display: block;
  color: #666861;
  font-size: 12px;
  line-height: 1.4;
}
.auto-protocol b {
  font-size: 14px;
  font-weight: 500;
  color: #202022;
}
.link {
  border: 0;
  background: none;
  padding: 0;
  color: #475887;
  font-size: 12px;
  text-decoration: underline;
  cursor: pointer;
  white-space: nowrap;
}
.link:disabled {
  opacity: 0.5;
}
.models-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin: 16px 0 4px;
}
.model-box .section-title {
  font-size: 14px;
  font-weight: 600;
}
.fetch-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  text-decoration: none;
  border: 1px solid #d9dbe8;
  border-radius: 7px;
  padding: 5px 9px;
  background: #f6f7fc;
}
.fetch-link svg {
  width: 13px;
  height: 13px;
}
.model-slots {
  display: grid;
  gap: 8px;
  margin: 10px 0 8px;
}
.entry {
  width: 100%;
  border-bottom: 1px solid #eee;
  padding: 11px 0;
  justify-content: flex-start;
}
.conn {
  border-bottom: 1px solid #eee;
  padding: 11px 0;
}
.conn-head {
  align-items: flex-start;
  gap: 6px;
}
.conn-head strong {
  display: block;
}
.conn-head small {
  font-size: 11px;
}
.conn-head button {
  flex: none;
}
.models-pick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.model-option {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 9px;
  border: 1px solid #d9dbd6;
  border-radius: 7px;
  background: #fff;
  font-size: 12px;
  color: #202022;
  max-width: 100%;
  overflow-wrap: anywhere;
  text-align: left;
}
.model-option svg {
  width: 13px;
  height: 13px;
  flex: none;
}
.model-option:disabled {
  opacity: 0.5;
}
.model-option.picked {
  border-color: #475887;
  background: #f1f3fd;
  color: #475887;
}
.buttons,
.add {
  margin-top: 18px;
  justify-content: flex-end;
}
.model-box .form .buttons {
  flex: none;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #eee;
  background: white;
}
.model-box .warning {
  color: #ab331c;
}
.model-box .success {
  color: #12735c;
}
@media (max-width: 600px) {
  .picker span {
    max-width: 70px;
  }
  .model-box {
    padding: 14px;
  }
  .picker {
    gap: 2px;
    padding: 5px;
  }
  .entry {
    gap: 2px;
  }
}
</style>
