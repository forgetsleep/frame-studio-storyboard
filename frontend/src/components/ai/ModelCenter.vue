<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { api, apiStream, demo, ApiError } from "../../api/client";
import DrawingSettings from "./DrawingSettings.vue";
import DesignSelect from "../ui/DesignSelect.vue";
import { X, Check, Sparkles, Image as ImageIcon } from "lucide-vue-next";
import { user } from "../../api/auth";
const props = defineProps<{ drawing?: boolean }>();
const images = ref(!!props.drawing && user.value?.role === "MANAGER");
const emit = defineEmits(["close"]);
const dialog = ref<HTMLDialogElement>(),
  provider = ref("ollama"),
  model = ref(""),
  key = ref(""),
  message = ref(""),
  busy = ref(false),
  installed = ref<string[]>([]);
// 个人连接（2026-12-28 选择性整合第一批）：后端 /api/me/chat-connections，
// 字段以合作者 ChatConnections.View 为准；Key 只写不回，前端永不回显明文。
type Connection = {
  id: string;
  name: string;
  protocol: string;
  baseUrl: string;
  model: string;
  models: string[];
  shared: boolean;
  enabled: boolean;
  quotaNote?: string;
  sharedNote?: string;
};
type Catalog = { connections: Connection[]; allowedBases: string[] };
const connections = ref<Connection[]>([]),
  allowedBases = ref<string[]>([]),
  activeId = ref(""),
  connName = ref(""),
  protocol = ref("openai"),
  baseUrl = ref(""),
  catalogError = ref("");
const connRoot = "/me/chat-connections";
const activeConn = computed(() =>
  connections.value.find((c) => c.id === activeId.value),
);
const SHARED_LABEL = "共享连接·消耗服务端额度";
type Data = {
  selected: string;
  defaultModel: string;
  profiles: Record<string, { model: string; hasKey: boolean }>;
};
const state = ref<Data>(),
  root = "/frame/assistant/settings";
const names: Record<string, string> = {
  ollama: "本机 Ollama",
  gemini: "Google Gemini",
  deepseek: "DeepSeek",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  custom: "自定义连接",
};
const hints: Record<string, string> = {
  ollama: "本地运行 · 免费",
  gemini: "云端 · 可能计费",
  deepseek: "云端 · 可能计费",
  openai: "云端 · 可能计费",
  openrouter: "云端聚合 · 可能计费",
  custom: "自填协议与基础地址",
};
// 服务商预设只填协议/baseUrl 默认值，用户可改；后端按 allowedBases 放行校验。
const presets: Record<string, { protocol: string; baseUrl: string; model: string }> = {
  gemini: {
    protocol: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "",
  },
  deepseek: {
    protocol: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  openai: { protocol: "responses", baseUrl: "https://api.openai.com/v1", model: "" },
  openrouter: {
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "",
  },
  custom: { protocol: "openai", baseUrl: "", model: "" },
};
const protocols: Record<string, string> = {
  openai: "OpenAI 兼容 · Bearer",
  responses: "OpenAI Responses · Bearer",
  anthropic: "Anthropic Messages · x-api-key",
  gemini: "Gemini · x-goog-api-key",
  "api-key": "Chat Completions · api-key",
};
const saved = computed(() => state.value?.profiles[provider.value]);
const currentModel = computed(
  () =>
    activeConn.value?.model ||
    state.value?.profiles[state.value.selected]?.model ||
    state.value?.defaultModel ||
    (demo ? "演示模式不可用" : "加载中…"),
);
function matchProvider(c: Connection) {
  return (
    Object.entries(presets).find(([, p]) => p.baseUrl === c.baseUrl)?.[0] ||
    "custom"
  );
}
function pick(id: string) {
  provider.value = id;
  key.value = "";
  message.value = "";
  if (id === "ollama") {
    model.value =
      saved.value?.model || state.value?.defaultModel || "qwen3:4b";
    return;
  }
  const preset = presets[id];
  protocol.value = preset.protocol;
  baseUrl.value = preset.baseUrl;
  const existing = connections.value.find(
    (c) => !c.shared && c.baseUrl === preset.baseUrl,
  );
  activeId.value = existing?.id || "";
  connName.value = existing?.name || names[id];
  model.value = existing?.model || saved.value?.model || preset.model;
}
function selectConn(c: Connection) {
  provider.value = matchProvider(c);
  protocol.value = c.protocol;
  baseUrl.value = c.baseUrl;
  connName.value = c.name;
  model.value = c.model;
  activeId.value = c.id;
  key.value = "";
  message.value = c.shared
    ? SHARED_LABEL + (c.quotaNote || c.sharedNote ? "：" + (c.quotaNote || c.sharedNote) : "")
    : "已切换到个人连接「" + c.name + "」，Key 已保存不回显";
  try {
    localStorage.setItem("frame:chat-connection", c.id);
  } catch {
    /* 偏好仅本机 */
  }
}
async function loadCatalog() {
  const catalog = await api<Catalog>(connRoot);
  connections.value = catalog.connections || [];
  allowedBases.value = catalog.allowedBases || [];
  catalogError.value = "";
  let remembered = "";
  try {
    remembered = localStorage.getItem("frame:chat-connection") || "";
  } catch {
    /* 忽略 */
  }
  const found = connections.value.find((c) => c.id === remembered);
  if (found) selectConn(found);
}
async function act(kind: string) {
  if (demo) {
    message.value = "演示模式无后端：个人连接保存、测连通与流式对话不可用";
    return;
  }
  busy.value = true;
  message.value = "";
  try {
    if (kind === "load") {
      const errors: string[] = [];
      try {
        state.value = await api<Data>(root);
        installed.value = await api<string[]>(root + "/installed");
      } catch (e) {
        errors.push((e as Error).message);
      }
      try {
        await loadCatalog();
      } catch (e) {
        catalogError.value =
          "个人连接接口不可用：" + (e as Error).message;
      }
      if (!activeConn.value)
        pick(
          state.value && state.value.selected !== "default"
            ? state.value.selected
            : "ollama",
        );
      if (errors.length) message.value = errors.join("；");
      return;
    }
    if (provider.value === "ollama") {
      const payload = { provider: provider.value, model: model.value };
      if (kind === "test") {
        const r = await api<{ ms: number }>(root + "/test", "POST", payload);
        message.value = "连接成功 · " + (r.ms / 1000).toFixed(2) + " 秒";
      } else if (kind === "save") {
        state.value = await api<Data>(root, "PUT", payload);
        activeId.value = "";
        message.value = "已启用 " + model.value;
        window.dispatchEvent(new Event("studio-model-change"));
      } else if (saved.value && confirm("移除该服务商配置？")) {
        state.value = await api<Data>(root + "/" + provider.value, "DELETE");
        pick(provider.value);
        message.value = "已移除";
        window.dispatchEvent(new Event("studio-model-change"));
      }
      return;
    }
    // 云端服务商：存个人连接（Key 加密存服务端，前端不回显）
    const name = connName.value.trim() || names[provider.value];
    const base = baseUrl.value.trim().replace(/\/+$/, "");
    if (kind === "test") {
      const started = performance.now();
      if (key.value.trim()) {
        const r = await api<{ models: string[]; truncated: boolean }>(
          connRoot + "/models",
          "POST",
          { name, protocol: protocol.value, baseUrl: base, model: model.value, apiKey: key.value.trim() },
          undefined,
          70000,
        );
        message.value =
          "连接成功 · 服务商返回 " + r.models.length + " 个模型 · " +
          ((performance.now() - started) / 1000).toFixed(2) + " 秒" +
          (model.value && r.models.length && !r.models.includes(model.value)
            ? "（所填模型不在返回列表中，请核对）"
            : "");
      } else if (activeConn.value) {
        await api(connRoot + "/" + activeConn.value.id + "/test", "POST", {}, undefined, 70000);
        message.value =
          "连接成功 · " + ((performance.now() - started) / 1000).toFixed(2) + " 秒" +
          (activeConn.value.shared ? "（" + SHARED_LABEL + "）" : "");
      } else {
        message.value = "先输入 API Key 测连通，或保存个人连接后再测";
      }
    } else if (kind === "save") {
      if (!model.value.trim()) throw new Error("请填写模型 ID");
      if (!base) throw new Error("请填写基础地址（baseUrl）");
      if (activeConn.value?.shared && !key.value.trim())
        throw new Error(SHARED_LABEL + "，不能改存为个人连接；请填自己的 API Key 再保存");
      let savedConn: Connection;
      if (!key.value.trim() && activeConn.value && !activeConn.value.shared) {
        // 后端 PATCH 只改名称/模型；协议、baseUrl、Key 变更需填 Key 新建
        if (protocol.value !== activeConn.value.protocol || base !== activeConn.value.baseUrl)
          throw new Error("协议或基础地址已变更，请填 API Key 保存为新连接");
        savedConn = await api<Connection>(
          connRoot + "/" + activeConn.value.id,
          "PATCH",
          { name, models: [model.value.trim()] },
        );
      } else {
        if (!key.value.trim())
          throw new Error("先填 API Key 才能保存个人连接");
        savedConn = await api<Connection>(connRoot, "POST", {
          name,
          protocol: protocol.value,
          baseUrl: base,
          model: model.value.trim(),
          models: [model.value.trim()],
          apiKey: key.value.trim(),
        });
      }
      key.value = "";
      await loadCatalog();
      const fresh = connections.value.find((c) => c.id === savedConn.id);
      if (fresh) selectConn(fresh);
      message.value = "已保存并启用个人连接「" + savedConn.name + "」· " + savedConn.model;
      window.dispatchEvent(new Event("studio-model-change"));
    } else if (kind === "delete") {
      if (activeConn.value && !activeConn.value.shared) {
        if (!confirm("移除个人连接「" + activeConn.value.name + "」和已保存的密钥？")) return;
        await api(connRoot + "/" + activeConn.value.id, "DELETE");
        activeId.value = "";
        await loadCatalog();
        pick(provider.value);
        message.value = "已移除个人连接";
        window.dispatchEvent(new Event("studio-model-change"));
      } else if (saved.value && confirm("移除旧版该服务商配置和已保存的密钥？")) {
        state.value = await api<Data>(root + "/" + provider.value, "DELETE");
        pick(provider.value);
        message.value = "已移除";
        window.dispatchEvent(new Event("studio-model-change"));
      }
    }
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
// 流式测试对话（设置页内小区域，不新开入口）：用已存连接走 agent/stream SSE
const chatText = ref("用一句话介绍你自己"),
  chatReply = ref(""),
  chatMsg = ref(""),
  chatBusy = ref(false);
let chatAbort: AbortController | undefined;
let chatStopped = false;
async function sendChat() {
  if (demo) {
    chatMsg.value = "演示模式无后端：流式对话不可用";
    return;
  }
  const conn = activeConn.value;
  if (!conn) {
    chatMsg.value = "先保存个人 Key（保存并启用连接）后再发送测试消息";
    return;
  }
  if (!conn.enabled) {
    chatMsg.value = "此连接的基础地址已被服务端停用，不能发送";
    return;
  }
  if (!chatText.value.trim()) {
    chatMsg.value = "先输入一条测试消息";
    return;
  }
  chatBusy.value = true;
  chatStopped = false;
  chatReply.value = "";
  chatMsg.value = conn.shared ? SHARED_LABEL + "，本次发送消耗服务端额度" : "";
  chatAbort = new AbortController();
  let doneText = "";
  try {
    await apiStream(
      connRoot + "/" + conn.id + "/agent/stream",
      {
        model: conn.model,
        system: "",
        messages: [{ role: "user", content: chatText.value.trim() }],
        tools: [],
      },
      chatAbort.signal,
      (event, data) => {
        let parsed: { delta?: string; text?: string; message?: string } = {};
        try {
          parsed = JSON.parse(data);
        } catch {
          return;
        }
        if (event === "text" && parsed.delta) chatReply.value += parsed.delta;
        else if (event === "done" && typeof parsed.text === "string")
          doneText = parsed.text;
        else if (event === "error")
          throw new ApiError(parsed.message || "模型流式响应出错，请稍后重试", 502);
      },
    );
    if (!chatReply.value && doneText) chatReply.value = doneText;
    if (!chatReply.value) chatMsg.value = "连接已结束，但未收到文本回复";
    else if (!conn.shared) chatMsg.value = "流式回复完成";
  } catch (e) {
    chatMsg.value = chatStopped
      ? "已停止"
      : (e as Error)?.name === "AbortError" || (e as Error)?.name === "TimeoutError"
        ? "流式对话超时或已中止，未收到完整回复"
        : (e as Error).message;
  } finally {
    chatBusy.value = false;
    chatAbort = undefined;
  }
}
function stopChat() {
  chatStopped = true;
  chatAbort?.abort();
}
onMounted(() => {
  dialog.value?.showModal();
  if (demo) {
    message.value = "演示模式无后端：个人连接保存、测连通与流式对话不可用";
    return;
  }
  if (!images.value) act("load");
});
</script>
<template>
  <dialog ref="dialog" class="modelbox" @close="emit('close')" aria-label="AI 设置中心">
    <header class="mcHead">
      <div class="mcTitle"><span class="mcIcon"><Sparkles :size="18" /></span><div><h2>AI 设置中心</h2><p>文本与画面模型，本地优先</p></div></div>
      <button type="button" class="mcClose" aria-label="关闭" @click="dialog?.close()"><X :size="18" /></button>
    </header>
    <nav v-if="user?.role === 'MANAGER'" class="mcTabs" role="tablist" aria-label="AI 设置分类">
      <span class="mcThumb" :class="{ right: images }" aria-hidden="true" />
      <button type="button" role="tab" :aria-selected="!images" :class="{ on: !images }"
        @click="images = false; if (!state && !busy && !demo) act('load')"><Sparkles :size="15" />文本创作</button>
      <button type="button" role="tab" :aria-selected="images" :class="{ on: images }"
        @click="images = true"><ImageIcon :size="15" />画面生成</button>
    </nav>
    <DrawingSettings v-if="images" />
    <template v-else>
      <div class="mcCurrent"><span>当前模型</span><strong>{{ currentModel }}</strong>
        <em v-if="activeConn?.shared" class="mcShared">{{ SHARED_LABEL }}</em></div>
      <p v-if="demo" class="mcDemo" role="status">演示模式无后端：个人连接保存、测连通与流式对话不可用，不会假装成功。</p>
      <p v-else-if="catalogError" class="mcDemo" role="status">{{ catalogError }}；本机 Ollama 设置仍可使用。</p>
      <fieldset :disabled="busy || demo" class="mcForm">
        <label class="mcField">文本服务
          <DesignSelect label="文本服务" :model-value="provider" :disabled="busy || demo"
            :options="Object.entries(names).map(([id, name]) => ({ value: id, label: name, hint: hints[id] }))"
            @change="pick(String($event))" />
        </label>
        <template v-if="provider !== 'ollama'">
          <label class="mcField">连接名称
            <input v-model.trim="connName" placeholder="如 DeepSeek 个人连接" maxlength="60" />
          </label>
          <label class="mcField">协议
            <DesignSelect label="协议" :model-value="protocol" :disabled="busy || demo"
              :options="Object.entries(protocols).map(([id, label]) => ({ value: id, label }))"
              @change="protocol = String($event)" />
          </label>
          <label class="mcField">基础地址（baseUrl）
            <input v-model.trim="baseUrl" list="allowedBases" placeholder="https://…" inputmode="url" />
            <datalist id="allowedBases"><option v-for="b in allowedBases" :key="b" :value="b" /></datalist>
          </label>
          <p v-if="allowedBases.length" class="mcNote">服务端只放行已配置的基础地址，填写未放行地址会被后端拒绝。</p>
        </template>
        <label class="mcField">模型 ID
          <input v-model.trim="model" list="installedModels" placeholder="输入完整模型 ID" />
          <datalist id="installedModels"><option v-for="m in installed" :key="m" :value="m" /></datalist>
        </label>
        <div v-if="provider === 'ollama' && installed.length" class="mcModels" role="listbox" aria-label="本机已安装模型">
          <button v-for="m in installed" :key="m" type="button" role="option" :aria-selected="model === m"
            class="mcModel" :class="{ on: model === m }" @click="model = m">
            <span class="mcModelName">{{ m }}</span><small>本机 Ollama · 已安装</small>
            <span v-if="model === m" class="mcCheck"><Check :size="14" /></span>
          </button>
        </div>
        <template v-else-if="provider !== 'ollama'">
          <label class="mcField">API Key
            <input v-model="key" type="password" autocomplete="new-password"
              :placeholder="activeConn && !activeConn.shared ? '已保存，留空沿用（不回显）' : saved?.hasKey ? '旧版已保存；存个人连接请重新输入' : '输入该服务商的密钥'" />
          </label>
          <p class="mcNote">Key 加密保存在你的个人连接中，保存后只显示已保存状态、不回显明文。测试会发送短请求，启用后创作文本将发送给所选服务商，可能计费。</p>
        </template>
        <div class="mcActions">
          <button type="button" class="mcBtn ghost" :disabled="busy || demo" @click="act('test')">测试连接</button>
          <button type="button" class="mcBtn primary" :disabled="busy || demo" @click="act('save')">保存并启用</button>
          <button v-if="(activeConn && !activeConn.shared) || saved" type="button" class="mcBtn danger" :disabled="busy || demo" @click="act('delete')">移除配置</button>
        </div>
      </fieldset>
      <p class="mcStatus" role="status">{{ busy ? "正在处理…" : message }}</p>
      <section v-if="connections.length" class="mcConns" aria-label="已保存连接">
        <h3>已保存连接</h3>
        <button v-for="c in connections" :key="c.id" type="button" class="mcConn"
          :class="{ on: c.id === activeId }" :aria-pressed="c.id === activeId" @click="selectConn(c)">
          <span class="mcConnMain"><strong>{{ c.name }}</strong><small>{{ c.model }} · {{ c.baseUrl }}</small>
            <small v-if="c.shared && (c.quotaNote || c.sharedNote)">{{ c.quotaNote || c.sharedNote }}</small></span>
          <em v-if="c.shared" class="mcShared">{{ SHARED_LABEL }}</em>
          <em v-else-if="!c.enabled" class="mcOff">网关已停用</em>
          <em v-else-if="c.id === activeId" class="mcOn">当前启用</em>
          <em v-else class="mcOff">个人连接 · Key 已保存</em>
        </button>
      </section>
      <section class="mcChat" aria-label="流式测试对话">
        <h3>测试对话（流式）</h3>
        <p class="mcNote" v-if="!activeConn">先在上方保存个人 Key 并启用连接，再发一条测试消息验证流式回复。</p>
        <p class="mcNote" v-else>使用「{{ activeConn.name }}」· {{ activeConn.model }} 发送一条消息，回复逐字显示。<span v-if="activeConn.shared">{{ SHARED_LABEL }}。</span></p>
        <div class="mcChatRow">
          <input v-model.trim="chatText" :disabled="chatBusy || demo" placeholder="输入测试消息" aria-label="测试消息"
            @keydown.enter="!chatBusy && sendChat()" />
          <button v-if="!chatBusy" type="button" class="mcBtn primary" :disabled="demo" @click="sendChat">发送</button>
          <button v-else type="button" class="mcBtn ghost" @click="stopChat">停止</button>
        </div>
        <p v-if="chatReply" class="mcChatReply" aria-live="polite">{{ chatReply }}</p>
        <p class="mcStatus" role="status">{{ chatBusy ? "正在流式接收…" : chatMsg }}</p>
      </section>
    </template>
  </dialog>
</template>
<style scoped>
/* AI 设置中心（2026-12-28 Julian 指定 Google 设计技能重做；功能接口不变）
   gemini-frontend-design 层级：标题/页签/当前模型/表单/动作五段；DESIGN.md ds token
   #315bdb/#edf2ff/#242423/#5f625c；Atmospheric Glass 浅色 rgba(255,255,255,.94)+blur；
   modern-web-guidance 原生 dialog、页签滑动指示 transform、reduced-motion；
   a11y 焦点环、触控≥38px、字号颜色逐个写死 20/15/14/13/12；Responsive 95vw/390 无溢出
   第一批接线新增连接列表/流式测试区沿用同一 token 与层级，不引入 ModelPicker */
.modelbox{width:min(95vw,520px);max-height:92vh;overflow-y:auto;padding:22px;border:1px solid #e4e4df;border-radius:20px;background:rgba(255,255,255,.94);backdrop-filter:blur(16px);box-shadow:0 24px 64px rgba(36,36,35,.18);color:#242423;font-size:14px}
.modelbox::backdrop{background:rgba(24,28,40,.38);backdrop-filter:blur(3px)}
.mcHead{display:flex;background:transparent;border:none;padding:0;align-items:flex-start;justify-content:space-between;gap:12px}
.mcTitle{display:flex;gap:12px;align-items:center;min-width:0}
.mcIcon{width:40px;height:40px;border-radius:12px;background:#edf2ff;color:#315bdb;display:grid;place-items:center;flex:none}
.mcTitle h2{margin:0;font-size:20px;line-height:1.25;color:#242423}
.mcTitle p{margin:3px 0 0;font-size:13px;color:#5f625c}
.mcClose{width:38px;height:38px;border:none;border-radius:50%;background:#f0f0ea;color:#3d3f3c;display:grid;place-items:center;flex:none}
.mcClose:hover{background:#e4e4df}
.mcClose:focus-visible,.mcTabs button:focus-visible,.mcBtn:focus-visible,.mcModel:focus-visible,.mcConn:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.mcTabs{position:relative;display:grid;grid-template-columns:1fr 1fr;background:#ececea;border-radius:12px;padding:3px;margin:18px 0 4px}
.mcThumb{position:absolute;top:3px;left:3px;width:calc(50% - 3px);height:calc(100% - 6px);background:#fff;border-radius:9px;box-shadow:0 1px 5px rgba(36,36,35,.14);transition:transform .26s cubic-bezier(.22,1,.36,1)}
.mcThumb.right{transform:translateX(100%)}
.mcTabs button{position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;border:none;background:transparent;color:#5f625c;font-size:15px;font-weight:600;border-radius:9px}
.mcTabs button.on{color:#242423}
.mcCurrent{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:16px 0 4px;padding:12px 14px;border:1px solid #dbe4fb;border-radius:14px;background:#edf2ff}
.mcCurrent span{font-size:13px;color:#5f625c;flex:none}
.mcCurrent strong{font-size:15px;color:#315bdb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcShared{margin-left:auto;font-style:normal;font-size:12px;font-weight:700;color:#8a4d0f;background:#fbeed3;border-radius:999px;padding:4px 10px;white-space:nowrap}
.mcDemo{margin:12px 0 0;padding:10px 12px;border:1px solid #f0d9a8;border-radius:11px;background:#fdf6e3;color:#8a4d0f;font-size:13px;line-height:1.6}
.mcForm{border:0;padding:0;margin:0;min-width:0}
.mcField{display:grid;gap:7px;margin:14px 0 0;font-size:14px;font-weight:600;color:#242423}
.mcField input{min-height:44px;padding:10px 13px;border:1px solid #deded9;border-radius:11px;background:#fff;color:#242423;font-size:15px;font-weight:400;width:100%;box-sizing:border-box}
.mcField input:focus-visible{outline:2px solid #315bdb;outline-offset:1px}
.mcField :deep(.design-select){display:flex;width:100%}
.mcField :deep(.design-select-button){flex:1;justify-content:space-between;min-height:44px;font-size:15px;color:#242423;background:#fff}
.mcField :deep(.design-select-menu){width:100%}
.mcModels{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
.mcModel{position:relative;display:grid;justify-items:start;text-align:left;gap:3px;text-align:left;padding:13px 14px;border:1.5px solid #e4e4df;border-radius:14px;background:#fff;color:#242423;min-height:64px}
.mcModel:hover{border-color:#b9c8f2}
.mcModel.on{border-color:#315bdb;background:#edf2ff;box-shadow:0 0 0 1px #315bdb inset}
.mcModelName{font-size:15px;font-weight:700;color:#242423;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:24px}
.mcModel small{font-size:12px;color:#5f625c}
.mcCheck{position:absolute;right:10px;top:10px;width:22px;height:22px;border-radius:50%;background:#315bdb;color:#fff;display:grid;place-items:center}
.mcNote{margin:12px 0 0;font-size:13px;line-height:1.6;color:#5f625c}
.mcActions{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
.mcBtn{min-height:42px;padding:0 18px;border-radius:11px;font-size:15px;font-weight:600}
.mcBtn.primary{border:none;background:#315bdb;color:#fff}
.mcBtn.primary:hover:not(:disabled){background:#2749b8}
.mcBtn.ghost{border:1px solid #deded9;background:#fff;color:#242423}
.mcBtn.ghost:hover:not(:disabled){background:#f4f4f0}
.mcBtn.danger{border:none;background:transparent;color:#b43b30;margin-left:auto}
.mcBtn.danger:hover:not(:disabled){background:#fbe3e0}
.mcBtn:disabled{opacity:.55;cursor:not-allowed}
.mcStatus{min-height:20px;margin:14px 0 0;font-size:13px;color:#5f625c}
.mcConns,.mcChat{margin-top:20px;padding-top:16px;border-top:1px solid #e4e4df}
.mcConns h3,.mcChat h3{margin:0;font-size:15px;color:#242423}
.mcConn{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;margin-top:10px;padding:12px 14px;border:1.5px solid #e4e4df;border-radius:14px;background:#fff;color:#242423;text-align:left}
.mcConn:hover{border-color:#b9c8f2}
.mcConn.on{border-color:#315bdb;background:#edf2ff;box-shadow:0 0 0 1px #315bdb inset}
.mcConnMain{display:grid;gap:3px;min-width:0;flex:1}
.mcConnMain strong{font-size:15px;color:#242423;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcConnMain small{font-size:12px;color:#5f625c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcConn .mcShared{margin-left:0;flex:none}
.mcOn,.mcOff{font-style:normal;font-size:12px;font-weight:700;border-radius:999px;padding:4px 10px;white-space:nowrap;flex:none}
.mcOn{color:#1e7a3c;background:#dff2e4}
.mcOff{color:#5f625c;background:#f0f0ea}
.mcChatRow{display:flex;gap:10px;margin-top:12px}
.mcChatRow input{flex:1;min-width:0;min-height:44px;padding:10px 13px;border:1px solid #deded9;border-radius:11px;background:#fff;color:#242423;font-size:15px;box-sizing:border-box}
.mcChatRow input:focus-visible{outline:2px solid #315bdb;outline-offset:1px}
.mcChatReply{margin:12px 0 0;padding:12px 14px;border:1px solid #dbe4fb;border-radius:14px;background:#edf2ff;color:#242423;font-size:14px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:480px){.modelbox{padding:18px}.mcModels{grid-template-columns:1fr}.mcBtn.danger{margin-left:0}.mcConn{flex-wrap:wrap}.mcShared{margin-left:0}}
@media(prefers-reduced-motion:reduce){.mcThumb{transition:none}}
</style>
