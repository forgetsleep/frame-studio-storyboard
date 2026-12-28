<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { api } from "../../api/client";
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
};
const hints: Record<string, string> = {
  ollama: "本地运行 · 免费",
  gemini: "云端 · 可能计费",
  deepseek: "云端 · 可能计费",
  openai: "云端 · 可能计费",
  openrouter: "云端聚合 · 可能计费",
};
const saved = computed(() => state.value?.profiles[provider.value]);
function pick(id: string) {
  provider.value = id;
  model.value =
    saved.value?.model ||
    (id === "ollama" ? state.value?.defaultModel || "qwen3:4b" : "");
  key.value = "";
  message.value = "";
}
async function act(kind: string) {
  busy.value = true;
  message.value = "";
  try {
    if (kind === "load") {
      state.value = await api<Data>(root);
      installed.value = await api<string[]>(root + "/installed");
      pick(
        state.value.selected === "default" ? "ollama" : state.value.selected,
      );
      return;
    }
    const payload = {
      provider: provider.value,
      model: model.value,
      key: key.value || undefined,
    };
    if (kind === "test") {
      const r = await api<{ ms: number }>(root + "/test", "POST", payload);
      message.value = "连接成功 · " + (r.ms / 1000).toFixed(2) + " 秒";
    } else if (kind === "save") {
      state.value = await api<Data>(root, "PUT", payload);
      key.value = "";
      message.value = "已启用 " + model.value;
      window.dispatchEvent(new Event("studio-model-change"));
    } else if (confirm("移除该服务商配置和已保存的密钥？")) {
      state.value = await api<Data>(root + "/" + provider.value, "DELETE");
      pick(provider.value);
      message.value = "已移除";
      window.dispatchEvent(new Event("studio-model-change"));
    }
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  dialog.value?.showModal();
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
        @click="images = false; if (!state && !busy) act('load')"><Sparkles :size="15" />文本创作</button>
      <button type="button" role="tab" :aria-selected="images" :class="{ on: images }"
        @click="images = true"><ImageIcon :size="15" />画面生成</button>
    </nav>
    <DrawingSettings v-if="images" />
    <template v-else>
      <div class="mcCurrent"><span>当前模型</span><strong>{{ state?.profiles[state.selected]?.model || state?.defaultModel || "加载中…" }}</strong></div>
      <fieldset :disabled="busy" class="mcForm">
        <label class="mcField">文本服务
          <DesignSelect label="文本服务" :model-value="provider" :disabled="busy"
            :options="Object.entries(names).map(([id, name]) => ({ value: id, label: name, hint: hints[id] }))"
            @change="pick(String($event))" />
        </label>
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
              :placeholder="saved?.hasKey ? '已保存，留空沿用' : '输入该服务商的密钥'" />
          </label>
          <p class="mcNote">测试会发送短请求，启用后创作文本将发送给所选服务商，可能计费。</p>
        </template>
        <div class="mcActions">
          <button type="button" class="mcBtn ghost" :disabled="busy" @click="act('test')">测试连接</button>
          <button type="button" class="mcBtn primary" :disabled="busy" @click="act('save')">保存并启用</button>
          <button v-if="saved" type="button" class="mcBtn danger" :disabled="busy" @click="act('delete')">移除配置</button>
        </div>
      </fieldset>
      <p class="mcStatus" role="status">{{ busy ? "正在处理…" : message }}</p>
    </template>
  </dialog>
</template>
<style scoped>
/* AI 设置中心（2026-12-28 Julian 指定 Google 设计技能重做；功能接口不变）
   gemini-frontend-design 层级：标题/页签/当前模型/表单/动作五段；DESIGN.md ds token
   #315bdb/#edf2ff/#242423/#5f625c；Atmospheric Glass 浅色 rgba(255,255,255,.94)+blur；
   modern-web-guidance 原生 dialog、页签滑动指示 transform、reduced-motion；
   a11y 焦点环、触控≥38px、字号颜色逐个写死 20/15/14/13/12；Responsive 95vw/390 无溢出 */
.modelbox{width:min(95vw,520px);max-height:92vh;overflow-y:auto;padding:22px;border:1px solid #e4e4df;border-radius:20px;background:rgba(255,255,255,.94);backdrop-filter:blur(16px);box-shadow:0 24px 64px rgba(36,36,35,.18);color:#242423;font-size:14px}
.modelbox::backdrop{background:rgba(24,28,40,.38);backdrop-filter:blur(3px)}
.mcHead{display:flex;background:transparent;border:none;padding:0;align-items:flex-start;justify-content:space-between;gap:12px}
.mcTitle{display:flex;gap:12px;align-items:center;min-width:0}
.mcIcon{width:40px;height:40px;border-radius:12px;background:#edf2ff;color:#315bdb;display:grid;place-items:center;flex:none}
.mcTitle h2{margin:0;font-size:20px;line-height:1.25;color:#242423}
.mcTitle p{margin:3px 0 0;font-size:13px;color:#5f625c}
.mcClose{width:38px;height:38px;border:none;border-radius:50%;background:#f0f0ea;color:#3d3f3c;display:grid;place-items:center;flex:none}
.mcClose:hover{background:#e4e4df}
.mcClose:focus-visible,.mcTabs button:focus-visible,.mcBtn:focus-visible,.mcModel:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.mcTabs{position:relative;display:grid;grid-template-columns:1fr 1fr;background:#ececea;border-radius:12px;padding:3px;margin:18px 0 4px}
.mcThumb{position:absolute;top:3px;left:3px;width:calc(50% - 3px);height:calc(100% - 6px);background:#fff;border-radius:9px;box-shadow:0 1px 5px rgba(36,36,35,.14);transition:transform .26s cubic-bezier(.22,1,.36,1)}
.mcThumb.right{transform:translateX(100%)}
.mcTabs button{position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;border:none;background:transparent;color:#5f625c;font-size:15px;font-weight:600;border-radius:9px}
.mcTabs button.on{color:#242423}
.mcCurrent{display:flex;align-items:center;gap:10px;margin:16px 0 4px;padding:12px 14px;border:1px solid #dbe4fb;border-radius:14px;background:#edf2ff}
.mcCurrent span{font-size:13px;color:#5f625c;flex:none}
.mcCurrent strong{font-size:15px;color:#315bdb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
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
@media(max-width:480px){.modelbox{padding:18px}.mcModels{grid-template-columns:1fr}.mcBtn.danger{margin-left:0}}
@media(prefers-reduced-motion:reduce){.mcThumb{transition:none}}
</style>
