<script setup lang="ts">
import { ref, computed, nextTick, onUnmounted } from "vue";
import { ArrowUp, RotateCcw, Sparkles } from "lucide-vue-next";
import { src } from "../../storage/media";
import { api } from "../../api/client";
import type { Doc } from "../../service";
import { user } from "../../api/auth";
import { active } from "../../api/spaces";

const props = defineProps<{ doc: Doc; chosen: string[] }>();
type Message = { role: "user" | "assistant"; text: string; failed?: boolean };
const key = ["board-chat", user.value?.id, active.value?.id, props.doc.id].join(".");
const messages = ref<Message[]>([]);
try {
  const saved = JSON.parse(sessionStorage.getItem(key) || "[]");
  if (Array.isArray(saved)) messages.value = saved.filter(m =>
    ["user", "assistant"].includes(m.role) && typeof m.text === "string"
  ).slice(-40);
} catch { /* Keep the conversation available when browser storage is blocked. */ }
const input = ref("");
const scope = ref<"shot" | "all">("shot");
const currentIndex = computed(() => Math.max(0, props.doc.shots.findIndex(s => s.id === props.doc.selected)));
const current = computed(() => props.doc.shots[currentIndex.value]);
function cycleShot() {
  if (!props.doc.shots.length) return;
  const next = props.doc.shots[(currentIndex.value + 1) % props.doc.shots.length];
  props.doc.selected = next.id;
  nextTick(() => document.querySelector(".board .frame.selected")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
}
const busy = ref(false);
const bottom = ref<HTMLElement>();
let alive = true;
onUnmounted(() => { alive = false; });
function persist() {
  try { sessionStorage.setItem(key, JSON.stringify(messages.value.slice(-40))); } catch {}
  nextTick(() => bottom.value?.scrollIntoView({ block: "nearest" }));
}
async function send(retry = false) {
  if (busy.value) return;
  const question = retry ? messages.value.at(-2)?.text || "" : input.value.trim();
  if (!question) return;
  if (retry) messages.value.splice(-2);
  messages.value.push({ role: "user", text: question });
  input.value = "";
  busy.value = true;
  persist();
  try {
    const result = await api<{ reply: string }>("/frame/assistant/tools", "POST", {
      task: "创作对话",
      instruction: "你是绘镜的创作伙伴。结合对话历史和当前分镜，用中文自然回答用户。可以讨论创意、旁白、拍摄和剪辑，也可以回答普通问题。不执行操作，不声称已经修改文档。仅返回 JSON 对象，reply 为给用户的完整回答字符串。",
      history: messages.value.filter(m => !m.failed).slice(-10).map(m => ({
        role: m.role, content: m.text.slice(0, 1200),
      })),
      context: {
        title: props.doc.name,
        selected: scope.value === "all" ? props.doc.shots.map(s => s.id) : props.chosen.length ? props.chosen : [props.doc.selected],
        shots: props.doc.shots.slice(0, 20).map(s => ({
          title: s.title.slice(0, 80), voice: s.voice.slice(0, 140),
          desc: s.desc.slice(0, 140), camera: s.camera, seconds: s.sec,
        })),
      },
    });
    if (!alive) return;
    if (typeof result?.reply !== "string" || !result.reply.trim())
      throw Error("模型未返回有效回复，请重试。");
    messages.value.push({ role: "assistant", text: result.reply.trim() });
  } catch (e) {
    if (alive) messages.value.push({ role: "assistant", text: (e as Error).message, failed: true });
  } finally {
    if (alive) { busy.value = false; persist(); }
  }
}
</script>
<template>
  <section class="boardChat" aria-label="绘镜助手对话">
    <div class="chatHead">
      <div class="mark" aria-hidden="true">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><path d="m14.3 8.2-1.6 5.6M9.7 15.8l1.6-5.6M8.2 9.7l5.6 1.6M15.8 14.3l-5.6-1.6" /></svg>
      </div>
      <div class="headMain">
        <h3>绘镜助手</h3>
        <p>{{ props.doc.name }}</p>
      </div>
      <span class="shotCount">共 {{ props.doc.shots.length }} 镜</span>
    </div>
    <div class="context" v-if="current">
      <img v-if="current.images?.[0]" class="thumb" :src="src(current.images[0])" alt="" />
      <div v-else class="thumb thumbFallback" aria-hidden="true"></div>
      <div class="context-main">
        <b>镜头 {{ String(currentIndex + 1).padStart(2, "0") }} · {{ current.title || "未命名" }}</b>
        <small v-if="props.chosen.length">已勾选 {{ props.chosen.length }} 个镜头</small>
        <small v-else>{{ current.size || "未设景别" }} · {{ current.camera || "固定" }} · {{ current.sec }} 秒</small>
      </div>
      <button class="switchShot" :disabled="props.doc.shots.length < 2" @click="cycleShot">切换镜头</button>
    </div>
    <div class="messages" role="log" aria-live="polite">
      <div v-if="!messages.length" class="chatWelcome">
        <strong>有什么想一起讨论的？</strong>
        <p>聊聊创意、旁白、拍摄或剪辑，我会结合当前分镜回答。</p>
      </div>
      <article
        v-for="(message, index) in messages"
        :key="index"
        :class="[message.role, { failed: message.failed }]"
      >
        <span v-if="message.role === 'assistant'" class="avatar" aria-hidden="true"><Sparkles :size="14" /></span>
        <div class="msgBody">
          <p>{{ message.text }}</p>
          <button v-if="message.failed && index === messages.length - 1" :disabled="busy" @click="send(true)">
            <RotateCcw />重试
          </button>
        </div>
      </article>
      <p v-if="busy" class="thinking" role="status">
        <span class="typing" aria-hidden="true"><i></i><i></i><i></i></span>正在思考…
      </p>
      <div ref="bottom" />
    </div>
    <div class="quick" aria-label="快捷指令">
      <button :disabled="busy" @click="input = '改成特写会不会更好'; send()">改成特写</button>
      <button :disabled="busy" @click="input = '给当前镜头推荐一个运镜'; send()">推荐运镜</button>
      <button :disabled="busy" @click="input = '当前镜头的旁白怎么改更克制'; send()">优化旁白</button>
      <button :disabled="busy" @click="input = '帮我看看这一镜的节奏'; send()">检查节奏</button>
    </div>
    <form class="chatComposer" @submit.prevent="send()">
      <textarea
        v-model="input"
        aria-label="发消息给绘镜助手"
        placeholder="改这一镜，或问我怎么拍…"
        maxlength="2000"
        rows="2"
        @keydown.enter.exact="if (!$event.isComposing) { $event.preventDefault(); send(); }"
      />
      <div>
        <button type="button" class="scope" :aria-label="'作用范围：' + (scope === 'shot' ? '当前镜头' : '当前分镜')" @click="scope = scope === 'shot' ? 'all' : 'shot'">
          {{ scope === "shot" ? "当前镜头" : "当前分镜" }}
        </button>
        <small>Enter 发送</small>
        <button type="submit" class="sendBtn" aria-label="发送消息" :disabled="busy || !input.trim()"><ArrowUp :size="17" /></button>
      </div>
    </form>
  </section>
</template>
<style scoped>
/* 绘镜助手对话窗口 v2：贴近原型。浅色玻璃面板，token 见 Code-Studio/assistant-chat-redesign-2026-12-26/DESIGN.md。 */
.boardChat {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 12px;
  padding: 16px;
  border: 1px solid rgba(36, 36, 35, 0.1);
  border-radius: 20px;
  background:
    radial-gradient(420px 240px at 88% -60px, rgba(49, 91, 219, 0.16), transparent 65%),
    radial-gradient(360px 260px at -80px 108%, rgba(29, 122, 76, 0.1), transparent 65%),
    linear-gradient(168deg, #f4f6fb 0%, #f6f6f1 46%, #f2f4ef 100%);
  box-shadow: 0 18px 44px rgba(24, 26, 40, 0.1);
}
.chatHead { flex: none; display: flex; align-items: center; gap: 12px; padding: 2px 4px 0; }
.mark {
  flex: none; width: 40px; height: 40px; border-radius: 12px;
  background: var(--ds-accent, #315bdb); color: #fff;
  display: grid; place-items: center;
}
.headMain { min-width: 0; flex: 1; }
.headMain h3 { margin: 0; font-size: 17px; line-height: 1.35; font-weight: 700; letter-spacing: -0.01em; }
.headMain p {
  margin: 2px 0 0; padding: 0; background: transparent; border-radius: 0;
  font-size: 13px; line-height: 1.45;
  color: var(--ds-muted, #5f625c);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.shotCount { flex: none; font-size: 13px; color: var(--ds-muted, #5f625c); font-variant-numeric: tabular-nums; }
.context {
  flex: none; display: flex; align-items: center; gap: 12px;
  padding: 8px 12px;
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.62);
  backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 4px 16px rgba(24, 26, 40, 0.05);
}
.thumb { flex: none; width: 52px; height: 36px; border-radius: 9px; object-fit: cover; }
.thumbFallback {
  background:
    radial-gradient(circle at 50% 38%, #fff3d6 0 6px, rgba(255, 243, 214, 0) 7px),
    linear-gradient(180deg, #f7c98b 0%, #e88ca0 42%, #5b7fb8 43%, #33507e 100%);
}
.context-main { min-width: 0; flex: 1; }
.context b {
  display: block; font-size: 15px; line-height: 1.4;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.context small { display: block; margin-top: 2px; font-size: 13px; color: var(--ds-muted, #5f625c); font-variant-numeric: tabular-nums; }
.switchShot {
  flex: none; min-height: 36px; padding: 0 12px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: rgba(255, 255, 255, 0.8);
  color: var(--ds-ink-2, #3d3f3c); font-size: 13px; font-weight: 600;
}
.messages {
  overflow: auto; flex: 1; min-height: 160px;
  padding: 6px 4px; overflow-wrap: anywhere; scrollbar-width: thin;
  -webkit-mask-image: linear-gradient(180deg, #000 96%, transparent);
  mask-image: linear-gradient(180deg, #000 96%, transparent);
}
.chatWelcome { margin: 24px 0; }
.chatWelcome strong { font-size: 17px; line-height: 1.35; }
.chatWelcome p { margin: 6px 0 0; padding: 0; background: transparent; color: var(--ds-muted, #5f625c); font-size: 13px; line-height: 1.6; }
article, article:hover {
  margin: 0 0 16px; background: transparent; border: 0; box-shadow: none;
  font-size: 15px; line-height: 1.75;
}
article p { margin: 0; white-space: pre-wrap; }
article.user { display: flex; justify-content: flex-end; }
article.user .msgBody { max-width: 82%; }
article.user p {
  padding: 10px 14px; border-radius: 16px 16px 4px 16px;
  background: var(--ds-accent-soft, #edf2ff); color: var(--ds-ink, #242423);
}
article.assistant { display: flex; gap: 10px; }
article.assistant .avatar {
  flex: none; width: 28px; height: 28px; margin-top: 2px;
  display: grid; place-items: center;
  border: 1px solid var(--ds-line, #e4e4df); border-radius: 9px;
  background: #fff; color: var(--ds-accent, #315bdb);
}
article.assistant .msgBody { min-width: 0; flex: 1; }
article.assistant p { color: var(--ds-ink-2, #3d3f3c); background: transparent; border: 0; box-shadow: none; }
article.failed p { color: var(--ds-danger, #b43b30); }
.msgBody > button {
  display: flex; align-items: center; gap: 5px;
  min-height: 36px; margin-top: 6px; padding: 0 12px;
  border: 1px solid var(--ds-line, #e4e4df); border-radius: 999px;
  background: #fff; font-size: 13px; font-weight: 600;
}
.msgBody > button svg { width: 14px; height: 14px; }
.thinking {
  display: flex; align-items: center; gap: 8px;
  margin: 0 0 16px; padding: 0; background: transparent; font-size: 13px; color: var(--ds-muted, #5f625c);
}
.typing { display: inline-flex; gap: 4px; }
.typing i { width: 6px; height: 6px; border-radius: 50%; background: #9a9d96; animation: bc-blink 1.1s infinite; }
.typing i:nth-child(2) { animation-delay: 0.18s; }
.typing i:nth-child(3) { animation-delay: 0.36s; }
@keyframes bc-blink { 0%, 70%, 100% { opacity: 0.3; } 35% { opacity: 1; } }
.quick {
  flex: none; display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none;
  -webkit-mask-image: linear-gradient(90deg, #000 92%, transparent);
  mask-image: linear-gradient(90deg, #000 92%, transparent);
}
.quick::-webkit-scrollbar { display: none; }
.quick button {
  flex: none; min-height: 36px; padding: 0 14px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: rgba(255, 255, 255, 0.7);
  color: var(--ds-ink-2, #3d3f3c); font-size: 13px; font-weight: 600;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.quick button:hover:not(:disabled) {
  background: var(--ds-accent-soft, #edf2ff);
  border-color: rgba(49, 91, 219, 0.35);
  color: var(--ds-accent, #315bdb);
}
.chatComposer {
  flex: none; padding: 12px 12px 10px;
  border: 1px solid rgba(255, 255, 255, 0.7); border-radius: 20px;
  background: rgba(255, 255, 255, 0.84);
  backdrop-filter: blur(28px); -webkit-backdrop-filter: blur(28px);
  box-shadow: 0 10px 28px rgba(24, 26, 40, 0.1);
  transition: border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chatComposer:focus-within {
  border-color: rgba(49, 91, 219, 0.45);
  box-shadow: 0 10px 28px rgba(24, 26, 40, 0.1), 0 0 0 3px rgba(49, 91, 219, 0.14);
}
.chatComposer textarea {
  width: 100%; min-height: 44px; max-height: 180px;
  padding: 2px 4px; border: 0; outline: none; resize: vertical;
  background: transparent; font: inherit; font-size: 15px; line-height: 1.6;
}
.chatComposer > div { display: flex; align-items: center; gap: 8px; }
.chatComposer .scope {
  flex: none; min-height: 36px; padding: 0 12px;
  border: 1px solid rgba(36, 36, 35, 0.1); border-radius: 999px;
  background: #fff; color: var(--ds-ink-2, #3d3f3c);
  font-size: 13px; font-weight: 600;
}
.chatComposer small { margin-left: auto; font-size: 13px; color: var(--ds-muted, #5f625c); white-space: nowrap; }
.chatComposer .sendBtn {
  flex: none; width: 40px; height: 40px;
  display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 50%;
  background: var(--ds-accent, #315bdb); color: #fff;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chatComposer .sendBtn:hover:not(:disabled) { transform: translateY(-1px); }
.chatComposer .sendBtn:disabled { background: #e3e3dc; color: #8f9189; }
@media (prefers-reduced-motion: reduce) {
  .boardChat * { transition: none !important; animation: none !important; }
}
</style>
