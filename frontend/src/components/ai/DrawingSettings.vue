<script setup lang="ts">
import { ref, onMounted } from "vue";
import { api, demo } from "../../api/client";
type Status = { server: boolean; custom: boolean; model: string };
const status = ref<Status>(),
  key = ref(""),
  busy = ref(false),
  message = ref("");
async function update(method: "GET" | "PUT" | "DELETE") {
  if (demo) {
    message.value = "演示模式无后端：画面模型密钥验证不可用";
    return;
  }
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
  <section class="drawBox">
    <div class="drawCurrent"><span>画面模型</span><strong>Google Gemini{{ status?.model ? " · " + status.model : "" }}</strong>
      <em>{{ !status ? "待检测" : status.custom ? "本次登录已启用" : status.server ? "服务器已启用" : "本机构图与调色" }}</em></div>
    <p v-if="demo" class="drawDemo" role="status">演示模式无后端：画面模型密钥验证不可用，不会假装成功。</p>
    <p class="drawNote">此模型需要付费额度。验证通过仅表示可以读取模型信息。</p>
    <div class="drawLinks"><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">查看密钥和计费项目 ↗</a>
    <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noopener noreferrer">查看额度 ↗</a></div>
    <label class="drawField">绘图 API Key<input
        type="password" autocomplete="new-password" :disabled="busy || demo" v-model="key" placeholder="输入新的 Gemini 密钥" /></label>
    <p class="drawNote">验证时仅向 Google 查询模型信息。密钥仅保存在服务器当前登录会话中，退出登录后失效。生成前会另行确认，可能产生费用。</p>
    <div class="drawActions">
      <button type="button" class="drawBtn primary" :disabled="busy || demo || !key.trim()" @click="update('PUT')">验证并启用</button>
      <button v-if="status?.custom" type="button" class="drawBtn danger" :disabled="busy" @click="update('DELETE')">移除会话密钥</button>
    </div>
    <p class="drawStatus" role="status">{{ busy ? "正在连接…" : message }}</p>
  </section>
</template>
<style scoped>
/* 画面生成页签与文本页签同口径（2026-12-28 Google 设计技能）：玻璃卡/状态条/按钮层级/字号写死 */
.drawBox{padding-top:16px;color:#242423;font-size:14px}
.drawCurrent{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px;border:1px solid #dbe4fb;border-radius:14px;background:#edf2ff}
.drawCurrent span{font-size:13px;color:#5f625c}
.drawCurrent strong{font-size:15px;color:#315bdb}
.drawCurrent em{margin-left:auto;font-style:normal;font-size:12px;font-weight:700;color:#1e7a3c;background:#dff2e4;border-radius:999px;padding:4px 10px}
.drawDemo{margin:12px 0 0;padding:10px 12px;border:1px solid #f0d9a8;border-radius:11px;background:#fdf6e3;color:#8a4d0f;font-size:13px;line-height:1.6}
.drawNote{margin:12px 0 0;color:#5f625c;font-size:13px;line-height:1.65}
.drawLinks{display:flex;gap:16px;flex-wrap:wrap;margin-top:10px}
.drawLinks a{font-size:14px;font-weight:600;color:#315bdb;text-decoration:none}
.drawLinks a:hover{text-decoration:underline}
.drawField{display:grid;gap:7px;margin-top:16px;font-size:14px;font-weight:600;color:#242423}
.drawField input{min-height:44px;padding:10px 13px;width:100%;box-sizing:border-box;border:1px solid #deded9;border-radius:11px;background:#fff;color:#242423;font-size:15px;font-weight:400}
.drawField input:focus-visible{outline:2px solid #315bdb;outline-offset:1px}
.drawActions{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
.drawBtn{min-height:42px;padding:0 18px;border-radius:11px;font-size:15px;font-weight:600}
.drawBtn.primary{border:none;background:#315bdb;color:#fff}
.drawBtn.primary:hover:not(:disabled){background:#2749b8}
.drawBtn.danger{border:none;background:transparent;color:#b43b30;margin-left:auto}
.drawBtn.danger:hover:not(:disabled){background:#fbe3e0}
.drawBtn:disabled{opacity:.55;cursor:not-allowed}
.drawBtn:focus-visible,.drawLinks a:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.drawStatus{min-height:20px;margin:14px 0 0;font-size:13px;color:#5f625c}
</style>
