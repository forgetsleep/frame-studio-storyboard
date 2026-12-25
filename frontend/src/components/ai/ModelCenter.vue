<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { api } from "../../api/client";
import DrawingSettings from "./DrawingSettings.vue";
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
  <dialog ref="dialog" class="modelbox" @close="emit('close')">
    <header class="row">
      <h2 class="grow">AI 设置中心</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <nav v-if="user?.role === 'MANAGER'" class="row">
      <button
        :class="{ soft: !images }"
        :aria-pressed="!images"
        @click="
          images = false;
          if (!state && !busy) act('load');
        "
      >
        文本创作
      </button>
      <button
        :class="{ soft: images }"
        :aria-pressed="images"
        @click="images = true"
      >
        画面生成
      </button>
    </nav>
    <DrawingSettings v-if="images" />
    <template v-else>
      <p>
        当前模型　<strong>{{
          state?.profiles[state.selected]?.model || state?.defaultModel
        }}</strong>
      </p>
      <fieldset :disabled="busy">
        <label
          >文本服务<select
            :value="provider"
            @change="pick(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="(name, id) in names" :value="id">{{ name }}</option>
          </select></label
        >
        <label
          >模型 ID<input
            v-model.trim="model"
            list="installedModels"
            placeholder="输入完整模型 ID" /><datalist id="installedModels">
            <option v-for="m in installed" :value="m" /></datalist
        ></label>
        <div class="row" v-if="provider === 'ollama'">
          <button v-for="m in installed" @click="model = m">{{ m }}</button>
        </div>
        <template v-else
          ><label
            >API Key<input
              v-model="key"
              type="password"
              autocomplete="new-password"
              :placeholder="
                saved?.hasKey ? '已保存，留空沿用' : '输入该服务商的密钥'
              "
          /></label>
          <p>
            测试会发送短请求，启用后创作文本将发送给所选服务商，可能计费。
          </p></template
        >
        <div class="row">
          <button class="soft" @click="act('test')">测试连接</button
          ><button class="black" @click="act('save')">保存并启用</button
          ><button v-if="saved" @click="act('delete')">移除配置</button>
        </div>
      </fieldset>
      <p role="status">{{ busy ? "正在处理…" : message }}</p>
    </template>
  </dialog>
</template>
<style scoped>
.modelbox {
  width: min(95vw, 480px);
  padding: 24px;
  border: 1px solid #ddd;
  border-radius: 14px;
}
.modelbox::backdrop {
  background: #18233266;
}
.modelbox header,
fieldset {
  border: 0;
  padding: 0;
}
.modelbox label {
  display: grid;
  gap: 4px;
  margin: 14px 0;
}
.modelbox input,
.modelbox select {
  background: #f3f4f2;
  padding: 10px;
  border-radius: 7px;
}
.modelbox p {
  color: #656963;
}
.modelbox fieldset > .row {
  margin: 12px 0;
  flex-wrap: wrap;
}
</style>
