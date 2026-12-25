<script setup lang="ts">
import { ref, computed, nextTick } from "vue";
import { ArrowUp, Sparkles } from "lucide-vue-next";
import { fields, type Doc } from "../../service";
import { candidates, type Change } from "../../services/suggestions";
const { doc, chosen, busy } = defineProps<{
  doc: Doc;
  chosen: string[];
  busy: boolean;
}>();
const emit = defineEmits<{ suggest: [changes: Change[]] }>();
const script = doc.type === "脚本";
const text = ref(""),

  messages = ref<{ question: string; reply: string }[]>([]),
  end = ref<HTMLElement>();
import { user } from "../../api/auth";
import { active } from "../../api/spaces";
const key = ["dialogue6b", user.value?.id, active.value?.id, doc.id].join(".");
try {
  messages.value = JSON.parse(sessionStorage.getItem(key) || "[]");
} catch {}
const current = computed(
  () =>
    doc.shots.find((s) => s.id === doc.selected) ||
    doc.shots[0],
);
const targets = computed(() =>
  chosen.length
    ? doc.shots.filter((s) => chosen.includes(s.id))
    : [current.value].filter(Boolean),
);
const label = (i: number) => String(i + 1).padStart(2, "0");
function selectShot(id: string) {
  doc.selected = id;
  nextTick(() => document.querySelector(".board .frame.selected")?.scrollIntoView({block:"nearest",inline:"nearest"}));
}
function record(question: string, reply: string) {
  messages.value = [...messages.value.slice(-9), { question, reply }];
  try {
    sessionStorage.setItem(key, JSON.stringify(messages.value));
  } catch {}
  nextTick(() => end.value?.scrollIntoView({ block: "nearest" }));
}
function done(n: number) {
  record("", "已应用 " + n + " 项修改。可从版本历史找回原稿。");
}
defineExpose({ done });
import { api, demo } from "../../api/client";
const writing = ref(false);
async function rewrite(question: string) {
  if (busy || writing.value) return;
  const q =
    question.trim() ||
    (script ? "让旁白更口语，保留所有分行" : "给镜头写一句自然简短的旁白");
  const scope = targets.value;
  if (
    !script &&
    (!scope.length || scope.length > 12 || scope.some((s) => s.locked))
  )
    return record(q, "请选择 1–12 个可编辑的镜头");
  const items: Change[] = script
    ? [
        {
          doc: doc.id,
          shot: "",
          field: "body",
          before: doc.body,
          after: "",
          checked: true,
          label: "脚本旁白",
        },
      ]
    : scope.map((s) => ({
        doc: doc.id,
        shot: s.id,
        field: "voice",
        before: s.voice,
        after: "",
        checked: true,
        label: "镜头 " + label(doc.shots.indexOf(s)) + " · 旁白",
      }));
  const fields = script
    ? [doc.body || doc.visual]
    : scope.map((s) => [s.title, s.desc, s.voice].join(" / "));
  if (fields.some((v) => v.length > 4000))
    return record(q, "请将每段文字缩短到 4000 字以内");
  writing.value = true;
  try {
    const config = await api<{ provider: string; model: string }>(
      "/frame/assistant",
    );
    if (
      config.provider !== "ollama" &&
      !confirm(
        "本次改写会将所选文本发送到外部模型 " + config.model + "，是否继续？",
      )
    )
      return;
    const result = await api<string[]>("/frame/assistant/rewrite", "POST", {
      instruction: script ? q : (q + "。每项输入依次为标题、画面、原旁白。只返回各镜一句可朗读的旁白，保留事实和叙事人称，避免复述画面、镜号、引号和空泛抒情。").slice(0,500),
      fields,
    });
    if (result.length !== items.length || result.some(line => typeof line !== "string" || !line.trim()))
      throw Error("返回的旁白不完整，请重试。原稿已保留。");
    items.forEach((item, i) => (item.after = result[i].trim()));
    emit("suggest", items);
    record(q, config.model + " 已生成旁白，请核对后应用。");
    text.value = "";
  } catch (e) {
    record(q, (e as Error).message);
  } finally {
    writing.value = false;
  }
}
function ask(question: string) {
  if (writing.value) return;
  const q = question.trim();
  if (!q || busy) return;
  if (!demo && !/第.{1,4}(镜|行)/.test(q) && /改写|润色|优化旁白|重写旁白/.test(q)) {
    return rewrite(q);
  }
  text.value = "";
  const reply = (s: string) => record(q, s);
  const list: Change[] = [];
  if (script) {
    const part = q.match(/第\s*(\d+)\s*行[：:]\s*(.+)/);
    if (part) {
      const lines = doc.body.split("\n"),
        i = Number(part[1]) - 1;
      if (lines[i] === undefined)
        return reply("找不到这一行，请检查脚本行号。");
      lines[i] = part[2];
      list.push({
        doc: doc.id,
        shot: "",
        field: "body",
        before: doc.body,
        after: lines.join("\n"),
        checked: true,
        label: "旁白第 " + part[1] + " 行",
      });
    } else if (q.includes("拆镜"))
      return reply(
        "点击脚本上方的「转为分镜」，会按行保留旁白与画面。",
      );
    else if (q.includes("改写") || q.includes("小红书"))
      list.push(...candidates(doc, [], 1, q, 0));
    else
      return reply("试试「第 1 行：夏天从站台开始。」或「改写成小红书旁白」。");
  } else {
    const directive = q.match(/(旁白|描述|音效|画面)[：:]\s*(.+)/);
    const command = directive ? q.slice(0, directive.index) : q;
    const numbers = Array.from(
      command.matchAll(
        /(?:第\s*([零一二三四五六七八九十两\d]+)\s*个?镜(?:头)?|镜头\s*(\d+))/g,
      ),
    );
    const cn = [
      "零",
      "一",
      "二",
      "三",
      "四",
      "五",
      "六",
      "七",
      "八",
      "九",
      "十",
      "十一",
      "十二",
    ];
    const indexes = numbers.map((m) => {
      const n = m[1] || m[2];
      return (
        (/^\d+$/.test(n) ? Number(n) : cn.indexOf(n.replace("两", "二"))) - 1
      );
    });
    if (indexes.some((i) => !doc.shots[i]))
      return reply("没有找到镜头，请核对编号。");
    if (chosen.length && indexes.some((i) => !chosen.includes(doc.shots[i].id)))
      return reply("指定镜头不在勾选范围，请先取消选择。");
    const scope = indexes.length
      ? [...new Set(indexes)].map((i) => doc.shots[i])
      : targets.value;
    if (!scope.length || scope.some((s) => s.locked))
      return reply("请先选择可编辑的镜头。");
    if (indexes.length === 1) selectShot(scope[0].id);
    const duration = command.match(/(-?\d+(?:\.\d+)?)\s*秒/);
    if (duration && (+duration[1] < 0.1 || +duration[1] > 3600))
      return reply("每镜时长应在 0.1 到 3600 秒之间。");
    if (/共|总时长|全部|所有|整片|、|至|到第/.test(command))
      return reply("批量调整请先在画板勾选镜头，再输入每镜时长、景别或运镜。");
    const size = command.match(/大远景|大特写|全景|中景|近景|特写|远景/)?.[0];
    const camera = command.match(
      /缓慢推进|推镜|推近|拉远|环绕|手持跟拍|跟拍|固定|横移|平移|摇镜|航拍|手持/,
    )?.[0];
    if (
      !size &&
      !camera &&
      !duration &&
      !directive &&
      !/优化旁白|推荐运镜/.test(command)
    )
      return reply(
        "试试「改为特写，或「改写旁白，更口语化」」，或「旁白：海风吹过站台」。",
      );
    for (const s of scope) {
      const add = (
        field: "size" | "sec" | "camera" | "desc" | "voice" | "sound",
        value?: string,
      ) => {
        if (value && String(s[field]) !== value)
          list.push({
            doc: doc.id,
            shot: s.id,
            field,
            before: String(s[field]),
            after: value,
            checked: true,
            label:
              "镜头 " + label(doc.shots.indexOf(s)) + " · " + fields[field],
          });
      };
      add("size", size);
      add("camera", camera);
      if (duration) add("sec", String(+duration[1]));
      if (directive)
        add(
          directive[1] === "旁白"
            ? "voice"
            : directive[1] === "音效"
              ? "sound"
              : "desc",
          directive[2],
        );
      else if (/优化旁白|推荐运镜/.test(command) && !camera) {
        const r = candidates(
          doc,
          [s.id],
          command.includes("旁白") ? 3 : 6,
          q,
          0,
        )[0];
        if (r) add(r.field as "voice" | "camera", r.after);
      }
    }
  }
  if (!list.length) return reply("原稿已经符合这条要求。");
  emit("suggest", list);
  reply("已拟好 " + list.length + " 项修改，请核对后应用。");
}
</script>
<template>
  <div class="dialogue">
    <div class="context">
      <template v-if="script"
        ><b>{{ doc.name }}</b
        ><small>旁白 · {{ doc.body.split("\n").length }} 行</small></template
      >
      <template v-else-if="chosen.length"
        ><b>已勾选 {{ chosen.length }} 个镜头</b
        ><small>{{
          targets.map((s) => label(doc.shots.indexOf(s))).join("、")
        }}</small></template
      >
      <template v-else-if="current">
        <select
          aria-label="引用镜头"
          :value="current.id"
          @change="selectShot(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="(s, i) in doc.shots" :value="s.id">
            镜头 {{ label(i) }}　{{ s.title }}
          </option>
        </select>
        <small
          >{{ current.size }}　·　{{ current.camera }}　·　{{
            current.sec
          }}
          秒</small
        >
      </template>
    </div>
    <div class="thread" aria-live="polite">
      <p>
        <Sparkles :size="15" />
        {{
          script
            ? "想改哪一行旁白？也可以先改写整篇，再逐行细调。"
            : "输入修改要求，确认建议后再应用。"
        }}
      </p>
      <template v-for="m in messages"
        ><p class="question" v-if="m.question">{{ m.question }}</p>
        <p>{{ m.reply }}</p></template
      >
      <div ref="end"></div>
    </div>
    <div class="shortcuts6">
      <button
        v-for="t in script
          ? ['改写成小红书旁白', '如何拆镜？']
          : demo ? ['改成特写', '推荐运镜', '优化旁白'] : ['改成特写', '推荐运镜', '优化旁白']"
        :disabled="busy"
        @click="ask(t)"
      >
        {{ t }}
      </button>
    </div>
    <div class="entry6">
      <textarea
        v-model="text" :disabled="writing"
        rows="2"
        :placeholder="
          script ? '第 1 行：夏天从站台开始。' : '改为特写，或「改写旁白，更口语化」'
        "
        @keydown.enter="
          (e) => {
            if (!e.shiftKey && !e.isComposing) {
              e.preventDefault();
              ask(text);
            }
          }
        "
      />
      <div class="row sendRow">
        <small class="grow" role="status">{{ writing ? '正在改写旁白…' : 'Enter 发送' }}</small>
        <button class="black"
          title="发送建议" aria-label="发送建议"
          :disabled="busy || writing || !text.trim()"
          @click="ask(text)"
        >
          <ArrowUp :size="17" />
        </button>
      </div>
    </div>
  </div>
</template>
<style scoped>
.dialogue {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.context,
.entry6 {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 10px 12px;
  background: white;
}
.context select {
  width: 100%;
  font-weight: 600;
  padding: 3px 0;
  border: 0;
}
.context small {
  display: block;
  margin-top: 5px;
  color: var(--gray);
}
.thread {
  max-height: 23vh;
  overflow: auto;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.thread p {
  margin: 3px 0 10px;
  color: #383934;
  white-space: pre-line;
}
.thread svg {
  vertical-align: middle;
}
.thread .question {
  margin-left: auto;
  max-width: 88%;
  width: fit-content;
  padding: 8px 12px;
  background: #ecece6;
  border-radius: 12px 12px 2px 12px;
}
.shortcuts6 {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}
.shortcuts6 button {
  font-size: 12px;
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 5px 10px;
}
.entry6:focus-within {
  border-color: #8e9185;
}
.entry6 textarea {
  background: white;
  resize: vertical;
  width: 100%;
  border: 0;
  outline: none;
  padding: 2px;
}
.entry6 button {
  flex: none;
  width: auto; white-space: nowrap;
  padding: 7px;
  border-radius: 9px;
}
.dialogue {grid-template-columns:minmax(0,1fr)}
.context {background:#f6f8fc;border-color:#e1e7f1}
.context select {background:transparent;min-width:0}
.thread p:first-child {font-size:13px;color:#626c7d}
.entry6:focus-within {border-color:#839bd4;box-shadow:0 0 0 3px #526db410}
.entry6 textarea {font-size:14px;line-height:1.65;min-height:62px}
.entry6 .sendRow {gap:8px;flex-wrap:wrap;justify-content:flex-end}
.sendRow small {font-size:11px;white-space:nowrap;color:#737c8b}
.entry6 .soft {padding:8px 12px;background:#edf2ff;color:#344f91}
.entry6 .black {width:34px;height:34px;justify-content:center}
.shortcuts6 button:hover {background:#eff3ff;border-color:#b2c4ef}
</style>
