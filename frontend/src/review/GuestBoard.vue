<script setup lang="ts">
import type { Appearance } from "./appearance";
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Mic,
  Users,
  Camera,
  Film,
  Headphones,
  MessageSquare,
  Type,
  Move,
} from "lucide-vue-next";
import { computed, ref, onMounted, onUnmounted } from "vue";
import { Clapperboard, LockKeyhole, Download } from "lucide-vue-next";
import { api, ApiError } from "../api/client";
import { fields } from "../service";
type Board = {
  appearance: Appearance;
  status?: string;
  name: string;
  version: number;
  expires: number;
  fixed: boolean;
  commenting: boolean;
  approval: boolean;
  downloads: boolean;
  shots: {
    [key: string]: string | boolean | undefined;
    sample?: string;
    picture?: boolean;
    url?: string;
    title?: string;
    sec?: string;
  }[];
};
const ticket = location.hash.slice("#/guest/".length).split("?")[0];
const board = ref<Board>(),
  busy = ref(false),
  locked = ref(false),
  error = ref(""),
  notice = ref(""),
  password = ref(""),
  guestName = ref(""),
  message = ref("");
let timer = 0,
  disposed = false;
const icons = {
  voice: Mic,
  dialogue: MessageSquare,
  camera: Move,
  desc: Film,
  size: Camera,
  cast: Users,
  sound: Headphones,
  sub: Type,
  title: Type,
  sec: Film,
};
const position = ref(0),
  playing = ref(false);
let clock = 0;
const options = computed(() => board.value?.appearance);
const focus = computed(() => playing.value || !options.value?.grid);
function stop() {
  clearTimeout(clock);
  playing.value = false;
}
function go(i: number) {
  const shots = board.value?.shots;
  if (!shots?.[i]) return;
  position.value = i;
  clearTimeout(clock);
  if (playing.value)
    clock = window.setTimeout(
      () => {
        if (i + 1 === shots.length) stop();
        else go(i + 1);
      },
      Math.max(0.1, Number(shots[i].sec) || 3) * 1000,
    );
}
function play() {
  if (playing.value) return stop();
  playing.value = true;
  go(position.value === board.value!.shots.length - 1 ? 0 : position.value);
}
const words = computed(() => {
  const mode = options.value?.count;
  if (!board.value || !mode || mode === "off") return "";
  const keys =
    mode === "all" ? Object.keys(fields).filter((k) => k !== "sec") : [mode];
  const text = board.value.shots
    .flatMap((s) => keys.map((k) => s[k] || ""))
    .join(" ");
  const n = text.replace(/(\p{Script=Han})/gu, " $1 ").match(/[\p{L}\p{N}]+/gu);
  return (n?.length ?? 0) + " 字";
});
function clear() {
  stop();
  position.value = 0;
  board.value?.shots.forEach((s) => {
    if (s.url) URL.revokeObjectURL(s.url);
  });
  board.value = undefined;
  clearInterval(timer);
}
onUnmounted(() => {
  disposed = true;
  clear();
});
async function run(job: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = notice.value = "";
  try {
    await job();
  } catch (e) {
    if (e instanceof ApiError && [401, 410].includes(e.status)) {
      clear();
      locked.value = e.status === 401;
    }
    error.value = locked.value && !password.value ? "" : (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function picture(data: Board, index: number) {
  const { token } = await api<{ token: string }>("/auth/csrf");
  const r = await fetch("/api/guest/board", {
    method: "POST",
    headers: { "X-CSRF-TOKEN": token, "Content-Type": "application/json" },
    body: JSON.stringify({
      ticket,
      action: "image",
      index,
      version: data.version,
    }),
    cache: "no-store",
  });
  if (!r.ok || !r.headers.get("content-type")?.startsWith("image/")) return;
  const blob = await r.blob();
  if (!disposed && board.value?.shots === data.shots)
    data.shots[index].url = URL.createObjectURL(blob);
}
function openBoard() {
  return run(async () => {
    const data = await api<Board>("/guest/board", "POST", {
      ticket,
      action: "view",
      password: password.value,
    });
    clear();
    password.value = "";
    locked.value = false;
    board.value = data;
    timer = window.setInterval(() => {
      if (Date.now() >= data.expires) {
        clear();
        error.value = "链接已过期";
      }
    }, 1000);
    const current = board.value;
    let cursor = 0;
    async function load() {
      while (
        cursor < current.shots.length &&
        current === board.value &&
        !disposed
      ) {
        const index = cursor++;
        if (current.shots[index].picture)
          await picture(current, index).catch(() => {});
      }
    }
    for (let i = 0; i < 4; i++) void load();
  });
}
function send(action: string) {
  return run(async () => {
    if (
      !guestName.value.trim() ||
      (action === "comment" && !message.value.trim())
    )
      throw Error("请填写姓名和评论内容");
    if (action !== "comment" && !confirm("确认向项目负责人提交本版审阅意见？"))
      return;
    await api("/guest/board", "POST", {
      ticket,
      action,
      version: board.value?.version,
      guestName: guestName.value,
      message: message.value,
    });
    notice.value = "反馈已提交给项目负责人";
    message.value = "";
  });
}
function download() {
  return run(async () => {
    const data = await api<Board>("/guest/board", "POST", {
      ticket,
      action: "download",
      version: board.value?.version,
    });
    const lines = data.shots.map((s, i) =>
      [
        "镜头 " + (i + 1),
        ...Object.entries(fields)
          .filter(([k]) => s[k])
          .map(([k, v]) => v + "　" + s[k]),
      ].join("\n"),
    );
    const el = document.createElement("a");
    el.href = URL.createObjectURL(
      new Blob([[data.name + " · v" + data.version, ...lines].join("\n\n")], {
        type: "text/plain;charset=utf-8",
      }),
    );
    el.download = "分镜表-v" + data.version + ".txt";
    el.click();
    setTimeout(() => URL.revokeObjectURL(el.href), 1000);
  });
}
onMounted(openBoard);
</script>
<template>
  <main
    class="guest"
    :class="{ night: options?.dark, outlined: options?.borders }"
  >
    <div class="bar">
      <Clapperboard /> 绘镜 <span>客户审阅</span
      ><button
        v-if="board?.downloads"
        class="soft"
        @click="download"
        :disabled="busy"
      >
        <Download />下载镜头表
      </button>
    </div>
    <form v-if="!board" @submit.prevent="openBoard">
      <LockKeyhole v-if="locked" />
      <h2>
        {{ locked ? "输入访问密码" : busy ? "正在打开分镜" : "暂时无法访问" }}
      </h2>
      <input
        v-if="locked"
        aria-label="访问密码"
        type="password"
        v-model="password"
        required
        autocomplete="current-password"
      />
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="black" :disabled="busy">
        {{ locked ? "打开分镜" : "重新加载" }}
      </button>
    </form>
    <template v-else-if="options">
      <div class="intro">
        <h1>{{ board.name }}</h1>
        <p>
          <span v-if="options.version">v{{ board.version }} · </span
          >{{ board.fixed ? "固定版本" : "当前稿" }}　{{
            board.shots.length
          }}
          个镜头　{{ board.status }}　{{ words }}　{{
            new Date(board.expires).toLocaleString("zh-CN")
          }}
          到期
        </p>
      </div>
      <div
        class="row controls"
        v-if="board.shots.length && (focus || options.playback)"
      >
        <button v-if="options.playback" class="black" @click="play">
          <Pause v-if="playing" /><Play v-else />{{
            playing ? "暂停" : "播放分镜"
          }}
        </button>
        <template v-if="focus"
          ><button
            title="上一镜头"
            :disabled="!position"
            @click="go(position - 1)"
          >
            <ChevronLeft />
          </button>
          <span>{{ position + 1 }} / {{ board.shots.length }}</span>
          <button
            title="下一镜头"
            :disabled="position === board.shots.length - 1"
            @click="go(position + 1)"
          >
            <ChevronRight /></button
        ></template>
      </div>
      <div class="guest-grid" :class="{ single: focus }">
        <article
          v-show="!focus || i === position"
          v-for="(s, i) in board.shots"
          :key="i"
        >
          <img
            v-if="s.sample || s.url"
            :src="s.sample || s.url"
            :alt="'镜头 ' + (i + 1)"
          />
          <div v-else class="blank">
            {{ s.picture ? "画面加载中或不可用" : "暂无画面" }}
          </div>
          <section>
            <strong
              ><span v-if="options.numbers">{{ i + 1 }}　</span
              ><span v-if="options.labels">{{
                s.title || "未命名镜头"
              }}</span></strong
            ><small v-if="s.sec">{{ s.sec }} 秒</small>
            <template v-for="(v, k) in fields"
              ><p v-if="k !== 'title' && k !== 'sec' && s[k]">
                <component
                  v-if="options.icons"
                  :is="icons[k]"
                  aria-hidden="true"
                /><b>{{ v }}</b
                >{{ s[k] }}
              </p></template
            >
          </section>
        </article>
      </div>
      <p v-if="!board.shots.length">分镜中还没有镜头</p>
      <section v-if="board.commenting || board.approval" class="reply">
        <h2>给项目负责人的反馈</h2>
        <input
          aria-label="访客姓名"
          placeholder="你的姓名"
          maxlength="60"
          v-model="guestName"
        />
        <textarea
          aria-label="反馈内容"
          rows="3"
          maxlength="2000"
          placeholder="写下对整份分镜的意见"
          v-model="message"
        ></textarea>
        <div class="row">
          <button
            v-if="board.commenting"
            :disabled="busy"
            class="soft"
            @click="send('comment')"
          >
            发送评论
          </button>
          <template v-if="board.approval"
            ><button class="soft" :disabled="busy" @click="send('changes')">
              要求修改</button
            ><button class="black" :disabled="busy" @click="send('approve')">
              通过此版
            </button></template
          >
        </div>
        <p role="status">{{ notice }}</p>
      </section>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
  </main>
</template>
<style scoped>
.controls {
  margin: 0 0 14px;
}
.guest-grid.single {
  display: block;
  max-width: 940px;
  margin: auto;
}
.single img,
.single .blank {
  max-height: 59dvh;
}
article p svg {
  vertical-align: middle;
  margin-right: 8px;
}
.outlined img,
.outlined .blank {
  border: 2px solid currentColor;
}
.guest.night {
  background: #171819;
  color: #f6f6f4;
  color-scheme: dark;
}
.night :is(.bar button, article, .reply, .blank, img, .soft) {
  background: #262829;
  color: white;
  border-color: #484b4d;
}
.night :is(.intro p, b, small, .bar span, [role="status"]) {
  color: #c4c7c9;
}
.night :is(article p, .bar) {
  border-color: #444;
}
.guest {
  height: 100dvh;
  overflow: auto;
  overflow-wrap: anywhere;
  padding: 0 clamp(14px, 5vw, 90px) 64px;
  background: #f6f6f2;
  font-size: 14px;
}
.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  font-size: 18px;
  border-bottom: 1px solid #deded9;
  padding: 18px 0;
}
.bar span {
  flex: 1;
  font-size: 13px;
  font-weight: 400;
  color: #71716b;
}
.bar button {
  font-size: 13px;
  background: white;
}
.intro {
  padding: 24px 0;
}
h1,
h2,
p {
  margin: 0 0 9px;
}
.intro p,
small {
  color: #6c706d;
}
.guest-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 20px;
  align-items: start;
}
article,
form,
.reply {
  background: white;
  border-radius: 12px;
  border: 1px solid #e2e2dd;
  overflow: hidden;
}
img,
.blank {
  width: 100%;
  aspect-ratio: 16/9;
  object-fit: contain;
  display: grid;
  place-items: center;
  background: #ecece7;
  color: #777;
}
article section {
  padding: 16px;
}
article p {
  border-top: 1px solid #eee;
  padding-top: 8px;
  margin-top: 9px;
  white-space: pre-wrap;
}
b {
  font-weight: 400;
  color: #73756d;
  margin-right: 14px;
}
small {
  float: right;
  display: inline;
}
form,
.reply {
  padding: 24px;
  margin: 28px auto;
  max-width: 620px;
}
form {
  max-width: 380px;
  margin-top: 12vh;
}
form button {
  width: 100%;
}
input,
textarea {
  display: block;
  width: 100%;
  padding: 12px;
  border: 1px solid #ccc;
  border-radius: 7px;
  margin: 12px 0;
}
.row {
  flex-wrap: wrap;
}
[role="alert"] {
  color: #a4361b;
}
[role="status"] {
  color: #336257;
}
</style>
