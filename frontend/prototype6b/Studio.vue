<script setup>
import { ref, computed, watch, nextTick, onUnmounted } from "vue";
import {
  PanelLeft,
  Plus,
  House,
  Clapperboard,
  Images,
  History,
  Download,
  CircleCheck,
  Sparkles,
  ArrowUp,
  ArrowRight,
  FileText,
  LayoutGrid,
  Rows3,
  Play,
  Pause,
  ChevronRight,
  X,
  Check,
  Maximize2,
  Minimize2,
  Pencil,
  Paperclip,
  Trash2,
  ChevronLeft,
  Menu,
} from "lucide-vue-next";
import { themes, make, moves, sizes } from "./model";
const key = "huijing.6b.v1";
const projects = ref(
  JSON.parse(localStorage.getItem(key) || "null") ||
    themes.map((t, i) => make(t[1], 30, ["抖音", "小红书", "哔哩哔哩"][i], i)),
);
const home = ref(location.hash === "#home"),
  p = computed(() => projects.value[0]),
  tab = ref(p.value.shots.length ? "分镜" : "剧本"),
  board = computed(() => tab.value === "分镜"),
  rows = computed(() => (board.value ? p.value.shots : p.value.scenes)),
  total = computed(() => rows.value.reduce((s, r) => s + Number(r.sec), 0));
const msg = ref(""),
  failed = ref(false),
  collapsed = ref(false),
  focus = ref(false),
  mobileChat = ref(false),
  nav = ref(false),
  list = ref(false),
  selected = ref([]),
  pending = ref(null),
  dialog = ref(""),
  draft = ref(null),
  editAt = ref(0),
  log = ref(),
  panel = ref(),
  input = ref(),
  prompt = ref(""),
  idea = ref(""),
  duration = ref(30),
  platform = ref("抖音"),
  file = ref(),
  imported = ref(false),
  frame = ref(0),
  playing = ref(false),
  renamed = ref("");
const num = (i) => String(i).padStart(2, "0"),
  clone = (v) => JSON.parse(JSON.stringify(v)),
  time = (s) => num(Math.floor(s / 60)) + ":" + num(s % 60);
let timer, toastTimer;
function toast(s) {
  msg.value = s;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (msg.value = ""), 3000);
}
watch(
  projects,
  () => {
    try {
      localStorage.setItem(key, JSON.stringify(projects.value));
      failed.value = false;
    } catch {
      failed.value = true;
    }
  },
  { deep: true, immediate: true },
);
function close() {
  clearTimeout(timer);
  playing.value = false;
  dialog.value = "";
}
function reset() {
  pending.value = null;
  selected.value = [];
  mobileChat.value = false;
  frame.value = 0;
  close();
  nextTick(() => panel.value?.scrollTo(0, 0));
}
function change(t) {
  if (tab.value !== t) {
    reset();
    tab.value = t;
  }
}
function scroll() {
  nextTick(() => {
    if (log.value) log.value.scrollTop = log.value.scrollHeight;
  });
}
function openProject(i) {
  const item = projects.value.splice(i, 1)[0];
  projects.value.unshift(item);
  home.value = false;
  nav.value = false;
  focus.value = false;
  reset();
  prompt.value = "";
  tab.value = item.shots.length ? "分镜" : "剧本";
  location.hash = "studio";
  scroll();
}
function start() {
  reset();
  home.value = true;
  nav.value = false;
  focus.value = false;
  location.hash = "home";
  nextTick(() => input.value?.focus());
}
function create() {
  if (!idea.value.trim()) return toast("先写下想拍的内容");
  if (
    imported.value &&
    idea.value.split(/\n+/).filter((x) => x.trim()).length > duration.value
  )
    return toast("每段至少 1 秒，请增加时长或合并段落");
  projects.value.unshift(
    make(idea.value.trim(), duration.value, platform.value, -1, imported.value),
  );
  idea.value = "";
  imported.value = false;
  openProject(0);
}
async function read(e) {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = "";
  if (f.size > 40000) return toast("请导入 40 KB 以内的文稿");
  idea.value = await f.text();
  imported.value = true;
}
function save(label) {
  const { shots, scenes, dirty } = p.value;
  p.value.history.unshift(
    clone({ shots, scenes, dirty, label, at: Date.now() }),
  );
  p.value.history.length = Math.min(20, p.value.history.length);
  p.value.time = Date.now();
  pending.value = null;
}
function restore(h) {
  save("恢复前的版本");
  Object.assign(
    p.value,
    clone({ shots: h.shots, scenes: h.scenes, dirty: h.dirty }),
  );
  reset();
  tab.value = h.shots.length ? "分镜" : "剧本";
  toast("已恢复，可在历史中撤回");
}
function changed() {
  if (!board.value && p.value.shots.length) p.value.dirty = true;
  close();
  toast("已更新" + tab.value);
}
function edit(i) {
  draft.value = clone(rows.value[i]);
  editAt.value = i;
  dialog.value = "编辑" + tab.value;
}
function commit() {
  if (
    !draft.value.desc.trim() ||
    !draft.value.title.trim() ||
    !Number.isInteger(draft.value.sec) ||
    draft.value.sec < 1 ||
    draft.value.sec > 600
  )
    return toast("请填写标题、内容及 1–600 秒的整数时长");
  save((editAt.value === rows.value.length ? "添加" : "编辑") + tab.value);
  rows.value[editAt.value] = draft.value;
  changed();
}
function move(i, d) {
  save("调整顺序");
  rows.value.splice(i + d, 0, ...rows.value.splice(i, 1));
  selected.value = [];
  changed();
}
function remove() {
  save("移除" + tab.value);
  rows.value.splice(editAt.value, 1);
  selected.value = [];
  changed();
}
function add() {
  editAt.value = rows.value.length;
  draft.value = {
    ...clone(rows.value.at(-1)),
    id: crypto.randomUUID(),
    title: "新场景",
    desc: "",
    voice: "",
  };
  dialog.value = "编辑新" + tab.value;
}
function generate() {
  if (p.value.shots.length && dialog.value !== "重新拆镜")
    return (dialog.value = "重新拆镜");
  save("生成分镜");
  p.value.shots = clone(p.value.scenes);
  p.value.dirty = false;
  change("分镜");
  p.value.chat.push({
    text:
      "已按剧本拆成 " +
      rows.value.length +
      " 镜。画面来自绘镜示例库，可在镜头编辑中更换。",
    card: true,
  });
  scroll();
}
function select(i) {
  selected.value = selected.value.includes(i)
    ? selected.value.filter((n) => n !== i)
    : [...selected.value, i];
  if (selected.value.length && window.innerWidth > 960) promptFocus();
}
function promptFocus() {
  nextTick(() => document.querySelector("#ask")?.focus());
}
const suggestions = computed(() =>
  selected.value.length
    ? ["改成特写", "改为 3 秒", "给我运镜建议"]
    : board.value
      ? ["调整节奏", "优化结尾", "给我运镜建议"]
      : ["优化开头", "精简文案", "优化结尾"],
);
function send(raw) {
  const s = raw.trim();
  if (!s) return;
  let ids = [...selected.value];
  const explicit = s.match(
    /第?([一二三四五六七八九十]|\d+)\s*(?:个)?(?:镜头|镜|段)/,
  );
  if (explicit)
    ids = [
      (Number(explicit[1]) || "零一二三四五六七八九十".indexOf(explicit[1])) -
        1,
    ];
  if (!ids.length)
    ids = /开头/.test(s)
      ? [0]
      : /结尾/.test(s)
        ? [rows.value.length - 1]
        : rows.value.map((_, i) => i);
  const chat = p.value.chat;
  chat.push({
    user: true,
    text:
      (selected.value.length
        ? "[" +
          tab.value +
          " " +
          selected.value.map((i) => num(i + 1)).join("、") +
          "] "
        : "") + s,
  });
  prompt.value = "";
  pending.value = null;
  const reply = (text) => {
    chat.push({ text });
    scroll();
  };
  if (ids.some((i) => !rows.value[i]))
    return reply("没有找到对应编号，请点击画面选择。");
  if (!board.value && /生成分镜|拆镜/.test(s)) return generate();
  const secs = Number(s.match(/(\d+)\s*秒/)?.[1]),
    size = sizes.find((x) => s.includes(x)),
    cam = moves.find((x) => s.includes(x)),
    body = s.match(/(?:画面|正文|旁白|改成|改为|追加)[：:]\s*(.+)/)?.[1];
  if (/运镜建议/.test(s))
    return reply(
      "建议用固定镜头留住细节，用缓慢推进引导视线。选中镜头，发送「缓慢推进」即可预览改动。",
    );
  if (secs > 600 || secs === 0) return reply("每镜时长支持 1–600 秒。");
  const changes = ids
    .map((i) => {
      const before = rows.value[i],
        after = clone(before);
      if (body) {
        if (s.includes("旁白")) after.voice = body;
        else after.desc = (s.includes("追加") ? before.desc : "") + body;
      } else {
        if (size) after.size = size;
        if (cam) after.camera = cam;
        if (secs) after.sec = secs;
        if (/精简/.test(s))
          after.desc = before.desc.split(/[，。；]/)[0] + "。";
        if (/节奏/.test(s))
          after.sec = Math.max(1, before.sec + (i % 2 ? 1 : -1));
        if (/优化开头/.test(s))
          after.desc = "先闻其声，画面从黑场切入。" + before.desc;
        if (/温暖|优化结尾/.test(s))
          after.desc =
            before.desc + " 让暖光留在画面边缘，最后两秒只留现场声。";
      }
      return { i, before: clone(before), after };
    })
    .filter((c) => JSON.stringify(c.after) !== JSON.stringify(c.before));
  if (!changes.length)
    return reply(
      "还没有修改内容。试试「第 2 镜改为 4 秒」「画面：窗外掠过一排树」或「旁白：我们出发了」。",
    );
  pending.value = changes;
  reply("建议修改 " + changes.length + " 处，请对比后再应用。");
}
function apply() {
  const changes = pending.value;
  save("应用助手建议");
  changes.forEach((c) => (rows.value[c.i] = c.after));
  selected.value = [];
  changed();
  mobileChat.value = false;
  p.value.chat.push({ text: "已应用修改，上一版保留在历史中。" });
  scroll();
  nextTick(() =>
    document
      .getElementById("row" + changes[0].i)
      ?.scrollIntoView({ block: "nearest" }),
  );
}
function preview(i = 0) {
  frame.value = i;
  dialog.value = "分镜预演";
  playing.value = true;
  tick();
}
function tick() {
  clearTimeout(timer);
  if (playing.value)
    timer = setTimeout(() => {
      if (frame.value === rows.value.length - 1) playing.value = false;
      else {
        frame.value++;
        tick();
      }
    }, rows.value[frame.value].sec * 1000);
}
function download(json) {
  const data = json
    ? JSON.stringify(p.value, null, 2)
    : "# " +
      p.value.name +
      "\n\n" +
      rows.value
        .map(
          (r, i) =>
            "## " +
            num(i + 1) +
            " " +
            r.title +
            " · " +
            r.sec +
            "s · " +
            r.size +
            " · " +
            r.camera +
            "\n\n" +
            r.desc +
            "\n\n" +
            r.voice,
        )
        .join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "text/plain" }));
  a.download = p.value.name + (json ? ".json" : ".md");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  close();
}
function escape(e) {
  if (e.key === "Escape") {
    close();
    nav.value = mobileChat.value = focus.value = false;
  }
}
window.addEventListener("keydown", escape);
onUnmounted(() => {
  window.removeEventListener("keydown", escape);
  clearTimeout(timer);
});
scroll();
</script>
<template>
  <div class="studio" :class="{ collapsed, focus, nav, mobileChat }">
    <div v-if="nav" class="shade" @click="nav = false"></div>
    <aside>
      <div class="brand">
        <i></i><strong>绘镜</strong
        ><button
          title="折叠导航"
          @click="
            collapsed = true;
            nav = false;
          "
        >
          <PanelLeft />
        </button>
      </div>
      <button class="primary new" @click="start"><Plus />新建创作</button>
      <button class="link" :class="{ active: home }" @click="start">
        <House />创作首页
      </button>
      <button
        class="link"
        @click="
          dialog = '素材库';
          nav = false;
        "
      >
        <Images />素材库
      </button>
      <div class="label">最近项目</div>
      <button
        class="link project"
        v-for="(item, i) in projects"
        :class="{ active: !home && !i }"
        @click="openProject(i)"
      >
        <img :src="(item.shots[0] || item.scenes[0]).images[0]" /><span>{{
          item.name
        }}</span>
      </button>
      <div class="account">
        <b>J</b>
        <div>Julian<small>个人工作空间</small></div>
      </div>
    </aside>
    <header>
      <button
        class="toggle"
        title="展开导航"
        @click="
          collapsed = false;
          nav = $event.view.innerWidth <= 1180;
        "
      >
        <Menu />
      </button>
      <template v-if="!home"
        ><button class="crumb" @click="start">创作首页</button
        ><ChevronRight class="crumb" /><button
          class="title"
          @click="
            renamed = p.name;
            dialog = '重命名';
          "
        >
          <span>{{ p.name }}</span
          ><Pencil />
        </button>
        <div class="saved">
          <CircleCheck />{{ failed ? "保存失败" : "已保存至本机" }}
        </div>
        <div class="spacer"></div>
        <button title="版本历史" @click="dialog = '版本历史'">
          <History /><span>历史</span></button
        ><button class="outline" @click="dialog = '导出作品'">
          <Download />导出
        </button></template
      >
      <template v-else
        ><b>创作首页</b>
        <div class="spacer"></div>
        <small>绘镜工作室 · 6B 原型</small></template
      >
    </header>
    <main v-if="home" class="home">
      <section>
        <div class="hero">
          <Sparkles />
          <h1>今天，想拍点什么？</h1>
          <p>说说你的灵感，或从一份已有的剧本开始。</p>
        </div>
        <div class="composer">
          <textarea
            v-model="idea"
            ref="input"
            placeholder="比如，想拍一支在城市河畔露营的短片……"
            @keydown.ctrl.enter="create"
          ></textarea>
          <div class="bar">
            <button @click="file.click()"><Paperclip />导入文稿</button
            ><input
              hidden
              type="file"
              ref="file"
              accept=".txt,.md"
              @change="read"
            /><select v-model="platform">
              <option
                v-for="s in ['抖音', '小红书', '哔哩哔哩', '视频号', '其他']"
              >
                {{ s }}
              </option></select
            ><select v-model="duration">
              <option v-for="n in [15, 30, 60, 90, 120, 180]" :value="n">
                {{ n }} 秒
              </option>
            </select>
            <div class="spacer"></div>
            <button class="primary" @click="create">
              <span>开始创作</span><ArrowRight />
            </button>
          </div>
        </div>
        <label
          ><input type="checkbox" v-model="imported" /> 按剧本段落导入</label
        >　<small>6B 本地演示 · 模板生成</small>
        <h3>最近创作</h3>
        <div class="gallery">
          <button v-for="(item, i) in projects" @click="openProject(i)">
            <img :src="(item.shots[0] || item.scenes[0]).images[0]" /><b>{{
              item.name
            }}</b
            ><small
              >{{ item.platform }} ·
              {{
                item.shots.length ? item.shots.length + " 个镜头" : "剧本草稿"
              }}</small
            >
          </button>
        </div>
      </section>
    </main>
    <template v-else>
      <div class="chat">
        <div class="bar chathead">
          <Sparkles class="accent" /><b>创作助手</b><small>本地演示</small>
          <div class="spacer"></div>
          <button class="mobile" @click="mobileChat = false"><X /></button>
        </div>
        <div class="messages" ref="log">
          <div v-for="m in p.chat" :class="m.user ? 'user' : 'assistant'">
            <div v-if="!m.user" class="by"><Sparkles />绘镜</div>
            {{ m.text }}
            <div v-if="m.card" class="summary">
              <button
                @click="
                  change('剧本');
                  mobileChat = false;
                "
              >
                <FileText />创作剧本 <small>{{ p.scenes.length }} 段</small
                ><ChevronRight />
              </button>
              <button
                v-if="p.shots.length"
                @click="
                  change('分镜');
                  mobileChat = false;
                "
              >
                <Clapperboard />分镜脚本 <small>{{ p.shots.length }} 镜</small
                ><ChevronRight />
              </button>
            </div>
          </div>
          <div class="diff" v-if="pending">
            <div v-for="c in pending">
              <b>{{ tab }} {{ num(c.i + 1) }}</b
              ><template v-for="k in ['desc', 'voice', 'size', 'camera', 'sec']"
                ><p v-if="c.before[k] !== c.after[k]">
                  <del>{{ c.before[k] || "空" }}</del> → {{ c.after[k]
                  }}{{ k === "sec" ? " 秒" : "" }}
                </p></template
              >
            </div>
            <button class="primary" @click="apply">应用修改</button
            ><button @click="pending = null">放弃</button>
          </div>
        </div>
        <div class="bottom">
          <div class="chips">
            <button v-for="s in suggestions" @click="send(s)">{{ s }}</button>
          </div>
          <div class="composer">
            <button
              class="reference"
              v-if="selected.length"
              @click="selected = []"
            >
              {{ tab }} {{ selected.map((i) => num(i + 1)).join("、") }} <X />
            </button>
            <textarea
              id="ask"
              v-model="prompt"
              :placeholder="
                selected.length
                  ? '想怎么调整选中的内容？'
                  : '试试「第 3 镜改成特写」'
              "
              @keydown.enter="
                (e) => {
                  if (!e.isComposing && !e.shiftKey) {
                    e.preventDefault();
                    send(prompt);
                  }
                }
              "
            ></textarea>
            <div class="bar">
              <button @click="dialog = '对话用法'"><Sparkles />指令示例</button>
              <div class="spacer"></div>
              <button class="primary round" title="发送" @click="send(prompt)">
                <ArrowUp />
              </button>
            </div>
          </div>
        </div>
      </div>
      <main class="work">
        <div class="toolbar bar">
          <button
            v-for="t in ['剧本', '分镜']"
            :class="{ current: tab === t }"
            :disabled="t === '分镜' && !p.shots.length"
            @click="change(t)"
          >
            <component :is="t === '剧本' ? FileText : Clapperboard" />{{ t }}
          </button>
          <div class="spacer"></div>
          <template v-if="board"
            ><button class="outline" @click="preview()"><Play />预演</button
            ><button
              class="layout"
              :title="list ? '网格视图' : '列表视图'"
              @click="list = !list"
            >
              <component :is="list ? LayoutGrid : Rows3" /></button
          ></template>
          <button class="primary" v-else @click="generate">
            {{ p.shots.length ? "重新拆镜" : "确认剧本，生成分镜"
            }}<ArrowRight />
          </button>
          <button class="expand" title="切换专注模式" @click="focus = !focus">
            <component :is="focus ? Minimize2 : Maximize2" />
          </button>
        </div>
        <div class="scroll" ref="panel">
          <div class="bar heading">
            <h2>{{ board ? "分镜画板" : "创作剧本" }}</h2>
            <small
              >{{ rows.length }} {{ board ? "镜" : "段" }}　·　{{
                total
              }}
              秒　·　{{ p.platform }}</small
            >
            <div class="spacer"></div>
            <button @click="add">
              <Plus />添加{{ board ? "镜头" : "段落" }}
            </button>
          </div>
          <button
            class="notice"
            v-if="p.dirty"
            @click="change(board ? '剧本' : '分镜')"
          >
            剧本有更新，分镜仍保留原版 · 查看{{ board ? "剧本" : "分镜" }}
          </button>
          <div :class="board ? (list ? 'list' : 'grid') : 'script'">
            <article
              v-for="(r, i) in rows"
              :key="r.id"
              :id="'row' + i"
              :class="{ picked: selected.includes(i) }"
            >
              <button
                class="art"
                v-if="board"
                @click="select(i)"
                :aria-label="'引用镜头 ' + (i + 1)"
              >
                <img :src="r.images[0]" /><b>{{ num(i + 1) }}</b
                ><em>{{ r.sec }}s</em
                ><i v-if="selected.includes(i)"><Check /></i>
              </button>
              <div class="info">
                <div class="bar">
                  <button class="name" @click="edit(i)">
                    <span v-if="!board">{{ num(i + 1) }}　</span>{{ r.title }}
                  </button>
                  <div class="spacer"></div>
                  <small v-if="board">{{ r.size }} · {{ r.camera }}</small
                  ><button v-else @click="select(i)">
                    {{ r.sec }}s ·
                    {{ selected.includes(i) ? "取消引用" : "引用" }}</button
                  ><button class="pen" title="编辑" @click="edit(i)">
                    <Pencil />
                  </button>
                </div>
                <button class="desc" @click="edit(i)">{{ r.desc }}</button>
                <p v-if="r.voice">旁白 · {{ r.voice }}</p>
              </div>
            </article>
          </div>
        </div>
        <button
          class="mobile floating primary"
          @click="
            mobileChat = true;
            scroll();
          "
        >
          <Sparkles />助手{{ selected.length || "" }}
        </button>
      </main></template
    >
    <div v-if="dialog" class="overlay" @click.self="close">
      <section
        class="modal"
        :class="{ wide: dialog === '分镜预演' || dialog === '素材库' }"
      >
        <div class="bar">
          <h3>{{ dialog }}</h3>
          <div class="spacer"></div>
          <button title="关闭" @click="close"><X /></button>
        </div>
        <template v-if="dialog.startsWith('编辑')">
          <label>标题<input v-model="draft.title" /></label>
          <label>画面描述<textarea v-model="draft.desc"></textarea></label>
          <label>旁白<input v-model="draft.voice" placeholder="可选" /></label>
          <div class="bar">
            <label
              >时长（秒）<input
                type="number"
                min="1"
                v-model.number="draft.sec" /></label
            ><label
              >景别<select v-model="draft.size">
                <option v-for="s in sizes">{{ s }}</option>
              </select></label
            ><label
              >运镜<select v-model="draft.camera">
                <option v-for="s in moves">{{ s }}</option>
              </select></label
            >
          </div>
          <div v-if="board" class="thumbs">
            <button
              v-for="i in 18"
              :class="{ picked: draft.images[0] === '/' + (i - 1) + '.jpg' }"
              @click="draft.images = ['/' + (i - 1) + '.jpg']"
            >
              <img :src="'/' + (i - 1) + '.jpg'" />
            </button>
          </div>
          <div class="bar">
            <button
              :disabled="rows.length < 2 || editAt >= rows.length"
              @click="remove"
            >
              <Trash2 /></button
            ><button
              :disabled="!editAt || editAt >= rows.length"
              @click="move(editAt, -1)"
            >
              上移</button
            ><button
              :disabled="editAt >= rows.length - 1"
              @click="move(editAt, 1)"
            >
              下移
            </button>
            <div class="spacer"></div>
            <button class="primary" @click="commit">保存修改</button>
          </div>
        </template>
        <template v-if="dialog === '分镜预演'"
          ><img class="screen" :src="rows[frame].images[0]" />
          <p>{{ rows[frame].voice || rows[frame].desc }}</p>
          <div class="bar">
            <button
              :disabled="!frame"
              @click="
                frame--;
                tick();
              "
            >
              <ChevronLeft /></button
            ><button
              class="primary"
              @click="
                playing = !playing;
                tick();
              "
            >
              <component :is="playing ? Pause : Play" /></button
            ><button
              :disabled="frame === rows.length - 1"
              @click="
                frame++;
                tick();
              "
            >
              <ChevronRight /></button
            >{{ num(frame + 1) }} / {{ rows.length }}　{{ rows[frame].title }} ·
            {{ rows[frame].sec }}s
          </div>
          <div class="thumbs">
            <button
              v-for="(r, i) in rows"
              :class="{ picked: i === frame }"
              @click="
                frame = i;
                tick();
              "
            >
              <img :src="r.images[0]" />
            </button></div
        ></template>
        <template v-if="dialog === '版本历史'"
          ><p>保留最近 20 次修改前的剧本和分镜。</p>
          <p v-if="!p.history.length">首次修改后，这里会出现可恢复的版本。</p>
          <div class="bar version" v-for="h in p.history">
            <div>
              {{ h.label }}前<small
                >{{ new Date(h.at).toLocaleString() }} ·
                {{ h.shots.length }} 镜</small
              >
            </div>
            <div class="spacer"></div>
            <button class="outline" @click="restore(h)">恢复此版</button>
          </div></template
        >
        <template v-if="dialog === '导出作品'"
          ><button class="link" @click="download(false)">
            <FileText />下载{{ tab }} Markdown</button
          ><button class="link" @click="download(true)">
            <Download />下载项目数据 JSON
          </button></template
        >
        <template v-if="dialog === '素材库'"
          ><p>绘镜内置参考画面 · 在分镜的编辑面板中可替换画面。</p>
          <div class="gallery">
            <img v-for="i in 18" :src="'/' + (i - 1) + '.jpg'" /></div
        ></template>
        <template v-if="dialog === '重命名'"
          ><input v-model="renamed" maxlength="48" /><button
            class="primary"
            :disabled="!renamed.trim()"
            @click="
              p.name = renamed.trim();
              close();
            "
          >
            确定
          </button></template
        >
        <template v-if="dialog === '重新拆镜'"
          ><p>将按当前剧本重建分镜，已有镜头修改会保存在历史版本里。</p>
          <button @click="close">取消</button
          ><button class="primary" @click="generate">确认重建</button></template
        >
        <template v-if="dialog === '对话用法'"
          ><p>
            6B
            使用本地规则演示，未连接云端模型。点选画面可同时引用多个镜头。选择一句试试。
          </p>
          <button
            class="link"
            v-for="s in [
              '第一镜改为 4 秒',
              '第 2 镜改成特写',
              '优化结尾',
              '旁白：这一刻，城市安静下来。',
              '画面：夕阳落在窗台上。',
            ]"
            @click="
              prompt = s;
              close();
              promptFocus();
            "
          >
            {{ s }}
          </button></template
        >
      </section>
    </div>
    <div class="toast" v-if="msg || failed">
      {{ failed ? "本机存储已满，请导出备份" : msg }}
    </div>
  </div>
</template>
