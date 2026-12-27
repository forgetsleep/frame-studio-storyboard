<script setup lang="ts">
import { computed, ref, nextTick, watch,onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { ArrowUp, Sparkles, ArrowRight, RotateCcw } from "lucide-vue-next";
import { outline, recommend, sketch } from "../../services/guide";
import { project, documentOf } from "../../service";
import { useStudio } from "../../store";
const store = useStudio(),
  router = useRouter();
import { api, demo } from "../../api/client";
import { active } from "../../api/spaces";
import { user } from "../../api/auth";
import { flush } from "../../api/workspace";
import { rights } from "../../api/projectRoles";
import DesignSelect from "../ui/DesignSelect.vue";
const props = defineProps<{ projectId?: string }>();
const key = ["huijing6b.conversation", user.value?.id, active.value?.id, ...(props.projectId ? [props.projectId] : [])].join(
  ".",
);
const engine = ref(demo ? "本地模板" : "正在检查模型");
function refreshModel(){if (!demo)
  api<{ ready: boolean; model: string; provider: string }>("/frame/assistant")
    .then(
      (r) =>
        (engine.value = r.ready
          ? (r.provider === "ollama" ? "本机 · " : "外部服务 · ") + r.model
          : "模型未配置"),
    )
    .catch(() => (engine.value = "服务不可用"));
}
refreshModel();window.addEventListener("studio-model-change",refreshModel);onUnmounted(()=>window.removeEventListener("studio-model-change",refreshModel));
type Scene = {
  title: string;
  desc: string;
  voice: string;
  camera: string;
  size: string;
};
const thinking = ref(false);

const initial = () => ({
  generated: [] as Scene[],
  topic: "",
  platform: props.projectId ? "抖音" : "小红书",
  seconds: 30,
  count: 6,
  muted: false,
  opening: "",
  closing: "",
  messages: [] as { q: string; a: string }[],
});
const draft = ref<ReturnType<typeof initial>>(
  JSON.parse(sessionStorage.getItem(key) || "null") || initial(),
);
watch(draft, (v) => sessionStorage.setItem(key, JSON.stringify(v)), {
  deep: true,
});
const initialProject=store.d.projects.find(p=>p.id===props.projectId)
if(!draft.value.topic && initialProject){
  draft.value.platform=initialProject.platform||draft.value.platform
  draft.value.seconds=initialProject.seconds||draft.value.seconds
}
const initialScript=props.projectId?store.d.docs.filter(d=>d.parent===props.projectId&&d.type==="脚本").sort((a,b)=>b.time-a.time)[0]:undefined;
const input = ref(!draft.value.topic?initialProject?.brief?.slice(0,500)||initialScript?.body?.slice(0,500)||"":""),
  busy = ref(false),
  error = ref(""),
  thread = ref<HTMLElement>();
const ideas = [
  { value: "周末露营 Vlog", label: "周末露营 Vlog", hint: "从搭帐篷到日落" },
  { value: "咖啡制作教程", label: "咖啡制作教程", hint: "展示注水与萃取" },
  { value: "校园毕业短片", label: "校园毕业短片", hint: "从教室走到校门" },
];
const platforms = ["抖音", "小红书", "视频号", "哔哩哔哩"];
const style = computed(() => recommend(draft.value.topic));
const rows = computed(() => {
  const d = draft.value;
  if (!d.topic) return [];
  const s = style.value;
  const list = outline({
    source: d.topic,
    style: s.name,
    look: s.look,
    instruction: s.prompt,
    script: false,
    platform: d.platform,
    count: d.count,
    duration: d.seconds,
  });
  if (!demo)
    list.forEach((r, i) => {
      const item = d.generated[i];
      if (item)
        Object.assign(r, {
          title: item.title,
          desc: item.desc,
          voice: item.voice,
          camera: item.camera,
          size: item.size,
        });
    });
  if (d.opening) list[0].desc = d.opening;
  if (d.closing) list[list.length - 1].desc = d.closing;
  for (const r of list) {
    if (d.muted) r.voice = "";
    r.prompt = [r.desc.trim().replace(/[，。；]+$/u, ""), s.look.replace(/(手持跟拍|跟拍|平移|推近|拉远)/g, "").replace(/[，、 ]+$/u,"")].filter(Boolean).join("，");
  }
  return list;
});
function reset() {
  draft.value = initial();
  input.value = "";
  error.value = "";
}
function creativeContext(d: ReturnType<typeof initial>, q:string, count:number, seconds:number, muted:boolean) {
  const constraints = [
    "先核对用户指定的人数、场地、道具和各镜顺序，严格遵守禁止事项。每镜一个可拍动作，前后镜用动作或视线衔接。结尾用画面回应开头。",
    "desc只写主体、环境和动作。size只填景别，camera只填一种运镜。手机拍摄不等于拍摄手机屏幕。",
    muted ? "所有voice为空字符串。" : "旁白口语化，有信息增量，避免重复画面。每镜建议不超过"+Math.max(4,Math.floor(seconds*3/count))+"字，用户要求优先。",
    d.topic ? "沿用上一版，未要求变动的镜头保持原文。" : ""
  ].join("");
  const context = {topic:d.topic || q, constraints, history:d.messages.slice(-3).map(m=>m.q), previous:d.generated};
  const full = JSON.stringify(context);
  if(full.length <= 10000) return full;
  return JSON.stringify({...context,history:[],previous:d.generated.map(s=>[s.title.slice(0,30),s.desc.slice(0,120),s.voice.slice(0,70),s.size.slice(0,12),s.camera.slice(0,12)])});
}
async function ask(raw: string) {
  const q = raw.trim(),
    d = draft.value;
  if (!q || busy.value) return;
  const sec = q.match(/(\d+)\s*秒/),
    n = q.match(/(\d+)\s*(?:个)?镜/),
    platform = platforms.find((p) => q.includes(p));
  const count = n && !/第\s*$/.test(q.slice(0,n.index)) ? +n[1] : d.count,
    seconds = sec && !/第\s*\d+\s*镜/.test(q) ? +sec[1] : d.seconds;
  if (count < 2 || count > 12 || seconds < count || seconds > 600) {
    error.value = "支持 2–12 镜，每镜至少 1 秒，总时长不超过 600 秒。";
    return;
  }
  error.value = "";
  const first = !d.topic,
    open = q.match(/开头[：:](.+)/),
    close = q.match(/结尾[：:](.+)/);
  if (!demo) {
    busy.value = thinking.value = true;
    const muted = /恢复旁白/.test(q)
      ? false
      : /不要旁白|无旁白|去掉旁白/.test(q) || d.muted;
    try {
      const response = await api<{ reply: string; shots: Scene[] }>(
        "/frame/assistant",
        "POST",
        {
          message: q,
          platform: platform || d.platform,
          count,
          seconds,
          muted,
          context: creativeContext(d, q, count, seconds, muted),
        },
      );
      Object.assign(d, {
        topic: d.topic || q,
        platform: platform || d.platform,
        count,
        seconds,
        muted,
        generated: response.shots,
      });
      d.messages.push({ q, a: response.reply });
      input.value = "";
      await nextTick();
      if (thread.value) thread.value.scrollTop = thread.value.scrollHeight;
    } catch (e) {
      error.value = (e as Error).message;
      input.value = q;
    } finally {
      thinking.value = busy.value = false;
    }
    return;
  }
  if (first) d.topic = q;
  if (open) d.opening = open[1];
  if (close) d.closing = close[1];
  if (platform) d.platform = platform;
  d.seconds = seconds;
  d.count = count;
  const mute = /不要旁白|无旁白|去掉旁白|恢复旁白/.test(q);
  if (mute) d.muted = !q.includes("恢复旁白");
  const answer = first
    ? "建议用「" +
      style.value.name +
      "」拍。开场可以这样拍，" +
      rows.value[0].desc +
      " 你可以继续调整，满意后再保存。"
    : sec || n || platform || open || close || mute
      ? "已更新为 " +
        d.platform +
        " · " +
        seconds +
        " 秒 · " +
        count +
        " 镜。" +
        (d.muted ? "保留画面，去掉旁白。" : "")
      : "本地模板暂时无法处理这条要求。可以说「改为 45 秒」「去掉旁白」，或输入「开头：」和具体画面。";
  d.messages.push({ q, a: answer });
  if (d.messages.length > 24) d.messages.shift();
  input.value = "";
  nextTick(() => {
    if (thread.value) thread.value.scrollTop = thread.value.scrollHeight;
  });
}
async function create(board: boolean) {
  if (busy.value || !rows.value.length) return;
  busy.value = true;
  try {
    const existing = store.d.projects.find(item => item.id === props.projectId);
    if (props.projectId && (!existing || existing.archived || !rights(existing).edit))
      throw Error("当前项目不可编辑");
    const d = draft.value,
      p = existing ?? project(d.topic.slice(0, 25)),
      shots = JSON.parse(JSON.stringify(rows.value)) as typeof rows.value;
    if (!existing) Object.assign(p,{platform:d.platform,seconds:d.seconds});
    if (!existing) p.brief = [d.topic, d.platform, d.seconds + " 秒", style.value.name].join(
      " · ",
    );
    const script = documentOf(p.name + " · 脚本", p.id, "脚本");
    script.dual = true;
    script.body = shots.map((s) => s.voice).join("\n");
    script.visual = shots.map((s) => s.desc).join("\n");
    const result = documentOf(p.name, p.id, "分镜", shots);
    if (board) {
      for (const [i, s] of shots.entries()) {
        const blob = await (await fetch(sketch(i, s, style.value.name))).blob();
        const asset = await store.upload(
          new File([blob], "构图示意-" + (i + 1) + ".png", { type: blob.type }),
        );
        if (!asset) throw Error("构图示意保存失败");
        s.images = [asset];
        store.d.catalog[asset].origin={projectId:p.id,documentId:result.id,shotId:s.id,shotLabel:s.title};
      }
    }
    if(existing && rights(existing).manage) Object.assign(existing,{platform:d.platform,seconds:d.seconds})
    if (!existing) store.d.projects.unshift(p);
    store.d.docs.unshift(...(board ? [result, script] : [script]));
    store.log("从创意对话创建 · " + p.name,"/project/"+p.id);
    await nextTick();
    if (!demo) await flush(store.d);
    if (store.error) throw Error(store.error);
    reset();
    await nextTick();
    await router.push(
      board ? "/board/" + result.id + "?assistant=1" : "/script/" + script.id,
    );
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="idea6">
    <small v-if="initialProject&&!rights(initialProject).manage">本次设置仅用于新稿，项目平台和时长由负责人管理。</small>
    <div class="row assistant-label">
      <Sparkles /><strong>绘镜助手</strong><span :title="engine">{{ engine.startsWith("本机 · ") ? (props.projectId ? "追加到当前项目，保留原稿" : "个人创作") : engine }}</span
      ><button v-if="draft.topic" :disabled="busy" @click="reset">
        <RotateCcw />新对话
      </button>
    </div>
    <p v-if="!demo && (engine === '模型未配置' || engine === '服务不可用')" class="degrade" role="status">
      AI {{ engine }}，可通过「新建项目」导入脚本或创建空白分镜。
    </p>
    <div v-if="!draft.topic" class="intro9"><svg class="doodle" viewBox="0 0 760 122" fill="none" aria-hidden="true"><g stroke="#ec9d30" stroke-width="4" stroke-linecap="round"><path d="M151 50l-16 -19m6 34-27 -7m46 -21-4 -18"/></g><path d="M526 79Q621 98 614 54C610 27 576 72 623 67Q656 64 683 36" stroke="#687cb0" stroke-dasharray="5 5" stroke-width="1.7"/><path d="M658 25L722 9L690 53L683 33Z" fill="#dbe6ff" stroke="#3056bd" stroke-width="2"/><path d="M683 33L722 9" stroke="#3056bd" stroke-width="2"/></svg><h1>今天，想拍点什么？</h1><p v-if="!props.projectId">从一个想法开始，和绘镜一起构思你的下一条短片。</p></div>
    <div class="conversation" v-else ref="thread">
      <template v-for="m in draft.messages"
        ><p class="mine">{{ m.q }}</p>
        <p><b>绘镜</b>　{{ m.a }}</p></template
      >
    </div>
    <div class="entry">
      <textarea
        aria-label="创意对话"
        v-model="input"
        maxlength="500"
        :disabled="busy"
        :placeholder="
          draft.topic
            ? '继续调整，例如「改成 45 秒，8 个镜头」'
            : '例如，拍一条关于城市露营的短片，从搭帐篷到日落…'
        "
        @keydown.enter="
          (e) => {
            if (!e.shiftKey && !e.isComposing) {
              e.preventDefault();
              ask(input);
            }
          }
        "
      />
      <div class="row">
        <DesignSelect v-if="!draft.topic && !props.projectId" class="inspire"
          label="创作灵感" placeholder="创作灵感" :disabled="busy" :model-value="''" :options="ideas"
          @update:model-value="input = String($event)" />
        <DesignSelect
          label="目标平台"
          :disabled="busy"
          v-model="draft.platform"
          :options="platforms.map((p) => ({ value: p, label: p, hint: p === '抖音' ? '竖屏 9:16' : p === '哔哩哔哩' ? '横屏 16:9' : '竖屏 3:4 / 9:16' }))"
        />
        <DesignSelect
          label="目标时长"
          :disabled="busy"
          v-model="draft.seconds"
          :options="[...new Set([15, 30, 60, 90, draft.seconds])].map((n) => ({ value: n, label: n + ' 秒', hint: '约 ' + Math.max(2, Math.round(n / 5)) + ' 镜' }))"
        />
        <div class="grow"></div>
        <button
          class="black send-idea"
          :class="{ ready: !!input.trim() && !busy }"
          title="发送创意"
          :disabled="!input.trim() || busy"
          @click="ask(input)"
        >
          <ArrowUp />
        </button>
      </div>
    </div>
    <p role="status" v-if="thinking">正在为你编排镜头，请稍候…</p>
    <div class="prompts row">
      <span v-if="!draft.topic">试试</span>
      <button
        v-for="q in draft.topic
          ? [
              '改为 8 镜',
              draft.muted ? '恢复旁白' : '去掉旁白',
              '结尾：列车驶向夕阳',
            ]
          : ideas.map(idea => idea.label)"
        :disabled="busy"
        @click="draft.topic ? ask(q) : input = q"
      >
        {{ q }}
      </button>
    </div>
    <template v-if="draft.topic">
      <p class="next-hint" role="status">下一步：先看拍摄提纲，确认无误再创建脚本与分镜；也可以直接先写脚本。</p>
      <details>
        <summary>
          查看拍摄提纲 · {{ rows.length }} 镜 · {{ draft.seconds }} 秒
        </summary>
        <template v-if="draft.generated.length">
          <small>生成结果可直接编辑，确认创建时以编辑后内容保存。</small>
          <div v-for="(s, i) in draft.generated" :key="i" class="scene-edit">
            <b>{{ i + 1 }}</b>
            <input v-model="s.title" aria-label="镜头标题" />
            <textarea v-model="s.desc" aria-label="画面描述" rows="2" />
            <textarea v-model="s.voice" aria-label="旁白" rows="2" />
          </div>
        </template>
        <div v-else v-for="(s, i) in rows">
          <b>{{ i + 1 }}　{{ s.title }} · {{ s.sec }}s</b>　{{ s.desc }}
          <span>{{ s.voice }}</span>
        </div>
      </details>
      <div class="row actions">
        <button class="soft" :disabled="busy" @click="create(false)">
          先写脚本</button
        ><button class="black" :disabled="busy" @click="create(true)">
          {{ busy && !thinking ? "正在创建…" : "创建脚本与分镜" }}<ArrowRight />
        </button>
      </div>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
<style scoped>
.idea6 {
  /* 10.1：去掉渐变与海岸装饰背景，浅色底 + 白面卡片，输入框为视觉中心 */
  background: #f7f7f2;
  padding: 20px 3% 14px;
  border-radius: 12px;
  color: #253f5f;
  margin-bottom: 16px;
}
.next-hint{font-size:13px;color:#345bbc;background:var(--accent-soft,#eef1f8);border-radius:8px;padding:8px 12px;max-width:min(720px,76%);margin:10px 0 0}
.idea6 span {
  color: #607593;
  font-size: 12px;
}
.idea6 h1 {
  font-size: clamp(22px, 2vw, 30px);
  font-weight: 600;
  margin: 7px 0 14px;
  letter-spacing: 0.02em;
}
.entry,
.conversation,
details,
.actions {
  max-width: min(720px, 76%);
  background: #fff;
  border-radius: 12px;
  margin-top: 10px;
  padding: 12px;
  box-shadow: 0 3px 16px #23476d0c;
}
.entry:focus-within {
  outline: 1px solid #7699c7;
}
.entry textarea {
  display: block;
  width: 100%;
  resize: vertical;
  min-height: 53px;
  font-size: 15px;
  outline: 0;
  background: white;
  color: #181a20;
}
.entry select {
  background: #f4f6fa;
}
.entry button {
  border-radius: 50%;
  background: var(--accent, #315bdb);
  color: white;
}
.conversation {
  max-height: 170px;
  overflow: auto;
  background: #ffffffcf;
  overflow-wrap: anywhere;
}
.conversation p {
  margin: 4px 0 8px;
  line-height: 1.75;
}
.mine {
  background: #dceafa;
  width: fit-content;
  max-width: 88%;
  margin-left: auto !important;
  padding: 6px 12px;
  border-radius: 12px;
}
.degrade{background:#fff6e0;border:1px solid #ecd9a0;border-radius:8px;padding:8px 12px;font-size:13px;max-width:min(720px,100%)}
.scene-edit{display:grid;gap:4px;margin-top:8px}.scene-edit input,.scene-edit textarea{width:100%;border:1px solid #d7deea;border-radius:6px;padding:5px;background:#fff;color:#181a20}
.prompts {
  margin-top: 7px;
  flex-wrap: wrap;
  gap: 5px;
}
.prompts button {
  font-size: 12px;
  min-height: 26px;
  background: #ffffffb8;
  border-radius: 15px;
  padding: 4px 10px;
}
details {
  max-height: 160px;
  overflow: auto;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
details div {
  margin-top: 8px;
}
.actions {
  padding: 0;
  background: none;
  box-shadow: none;
}
.actions button {
  padding: 9px 15px;
}
@media (max-width: 780px) {
  .entry,
  .conversation,
  details,
  .actions {
    max-width: 100%;
  }
  .idea6 {
    background: #e9f1fc;
  }
  .prompts {
    gap: 3px;
  }
  .actions button {
    padding: 8px;
  }
  .idea6 > .row:first-child {
    flex-wrap: wrap;
  }
}
</style>
