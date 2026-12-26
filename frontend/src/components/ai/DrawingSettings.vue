<script setup lang="ts">
import { ref, onMounted } from "vue";
import { api } from "../../api/client";
type Status = { server: boolean; custom: boolean; model: string };
const status = ref<Status>(),
  key = ref(""),
  busy = ref(false),
  message = ref("");
async function update(method: "GET" | "PUT" | "DELETE") {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    status.value = await api<Status>(
      "/ai/images/session",
      method,
      method === "PUT" ? { key: key.value.trim() } : undefined,
    );
    if (method !== "GET") {
      key.value = "";
      message.value =
        method === "PUT"
          ? "模型可访问，尚未验证生图额度。"
          : "已移除本次登录的密钥。";
      window.dispatchEvent(new Event("drawing-model-change"));
    }
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
onMounted(() => update("GET"));
</script>
<template>
  <section>
    <strong>Google Gemini</strong>
    <p>
      {{ status?.model }} ·
      {{
        !status
          ? "待检测"
          : status.custom
            ? "本次登录已启用"
            : status.server
              ? "服务器已启用"
              : "本机构图与调色"
      }}
    </p>
    <p>此模型需要付费额度。验证通过仅表示可以读取模型信息。</p>
    <div class="row"><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">查看密钥和计费项目 ↗</a>
    <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noopener noreferrer">查看额度 ↗</a></div>
    <label
      >绘图 API Key<input
        type="password"
        autocomplete="new-password"
        :disabled="busy"
        v-model="key"
        placeholder="输入新的 Gemini 密钥"
    /></label>
    <p>
      验证时仅向 Google
      查询模型信息。密钥仅保存在服务器当前登录会话中，退出登录后失效。生成前会另行确认，可能产生费用。
    </p>
    <div class="row">
      <button
        class="black"
        :disabled="busy || !key.trim()"
        @click="update('PUT')"
      >
        验证并启用
      </button>
      <button v-if="status?.custom" :disabled="busy" @click="update('DELETE')">
        移除会话密钥
      </button>
    </div>
    <p role="status">{{ busy ? "正在连接…" : message }}</p>
  </section>
</template>
<style scoped>
section {
  padding-top: 16px;
}
p {
  color: #686b70;
  font-size: 13px;
  line-height: 1.65;
}
input {
  display: block;
  margin-top: 8px;
  padding: 10px;
  width: 100%;
  border: 1px solid #ddd;
  border-radius: 8px;
}
</style>
