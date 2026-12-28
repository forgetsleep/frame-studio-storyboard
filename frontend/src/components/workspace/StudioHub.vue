<script setup lang="ts">
/**
 * 首页/项目管理（2026-12-27 Julian 验收美感原型 v4 后同步；结构沿 Boords v2）
 * Google 六技能：gemini-frontend-design 主设计（Boords Home 两层：项目架+合集）；
 * DESIGN.md 规范沿用 ds token（--ds-accent #315bdb / soft #edf2ff / 背景 #f6f6f1 / 墨色 #242423）；
 * Atmospheric Glass 浅色转译（半透明白玻璃卡片+渐变底）；modern-web-guidance（backdrop-filter、
 * mask fade 横滚提示、sticky 工具栏、reduced-motion）；a11y-debugging（焦点环、aria、触控≥36px、
 * 按钮文字颜色写死、次要文字 #5f5f58）；Learn Responsive Design（桌面/390px 双尺寸无横向溢出）。
 * 星标接后端 api/stars（按账号存）；子项目接 project.parent 真实字段。
 */
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import {
  ArrowRight, List, LayoutGrid, Columns3, Folder, Clock3, Film,
  MessageSquare, ChevronRight, ChevronDown, PanelsTopLeft, FileText, Plus, Star,
} from "lucide-vue-next";
import { team, roster, active } from "../../api/spaces";
import { user } from "../../api/auth";
import { rights, maySetStatus, type Project } from "../../api/projectRoles";
import { useProjectCards, coverFallback } from "./projectCards";
import { statuses, statusTone, type Doc } from "../../service";
import { isStarred, toggleStar } from "../../api/stars";
import DesignSelect from "../ui/DesignSelect.vue";
import { useStudio } from "../../store";
import { src } from "../../storage/media";
import { totals } from "../../review/useDiscussion";
import PersonalStart from "./PersonalStart.vue";
import Transfer from "../Transfer.vue";

const props = defineProps<{ readonly?: boolean; projects: Project[]; view: string; current?: Project }>();
const emit = defineEmits<{ create: [string]; open: [Doc]; assistant: [] }>();
const store = useStudio();
const router = useRouter();
const storeSpace = computed(() => active.value?.id || "");
const cards = useProjectCards(() => props.projects);
const item = computed(() => cards.value.find((c) => c.p.id === props.current?.id));
const next = computed(() => item.value?.docs.find((d) => d.status === item.value?.status));
const today = new Date().toLocaleDateString("sv-SE");
const dueLimit = (() => { const d = new Date(); d.setDate(d.getDate() + 2); return d.toLocaleDateString("sv-SE"); })();
const progress = computed(() => {
  const docs = item.value?.docs || [];
  const counts: Record<string, number> = {};
  for (const s of statuses) counts[s] = docs.filter((d) => d.status === s).length;
  const overdue = docs.filter((d) => d.status !== "已完成" && d.assignment?.due && d.assignment.due < today).length;
  return { counts, overdue };
});

// ---- 首页两层：项目架 + 分镜/脚本合集 ----
const shelfAll = ref(false);
const topCards = computed(() => {
  const ids = new Set(props.projects.map((p) => p.id));
  return cards.value.filter((c) => !c.p.parent || !ids.has(c.p.parent));
});
const shelf = computed(() => (shelfAll.value ? topCards.value : topCards.value.slice(0, 12)));
const projectOf = (id: string) => props.projects.find((p) => p.id === id);
const allDocs = computed(() =>
  store.d.docs.filter((d) => projectOf(d.parent)).sort((a, b) => b.time - a.time),
);
const tab = ref("全部");
const viewMode = ref<"网格" | "看板" | "列表">("网格");
const sort = ref("最近更新");
const capsule = ref("");
const reviewCount = computed(() => allDocs.value.filter((d) => d.status === "审阅中").length);
const capsules = computed(() => [
  { key: "进行中", n: allDocs.value.filter((d) => d.status !== "已完成").length },
  { key: "待审", n: reviewCount.value },
  { key: "三天内到期", n: allDocs.value.filter((d) => d.status !== "已完成" && d.assignment?.due && d.assignment.due <= dueLimit).length },
]);
const collection = computed(() =>
  allDocs.value
    .filter((d) => tab.value === "全部" || d.type === tab.value)
    .filter((d) =>
      capsule.value === "进行中" ? d.status !== "已完成"
      : capsule.value === "待审" ? d.status === "审阅中"
      : capsule.value === "三天内到期" ? d.status !== "已完成" && !!d.assignment?.due && d.assignment.due <= dueLimit
      : true,
    )
    .sort((a, b) => (sort.value === "名称" ? a.name.localeCompare(b.name, "zh") : b.time - a.time)),
);
const collapsedGroups = ref<string[]>([]);
const cover = (a: Doc) => {
  const s = a.shots?.find((x) => x.images?.length);
  return s ? src(s.images[s.rev]) : "";
};
const commentCount = (a: Doc) =>
  totals[a.id] ?? a.comments.length + (a.shots || []).reduce((n, s) => n + s.comments.length, 0);
const ago = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? "刚刚" : m < 60 ? m + " 分钟前" : m < 1440 ? Math.floor(m / 60) + " 小时前" : new Date(t).toLocaleDateString();
};
const statusClass = (s: string) => "st" + Math.max(0, statuses.indexOf(s));
// v4 问候区：时段问候 + 真实待审/最近更新摘要
const greeting = computed(() => {
  const h = new Date().getHours();
  const word = h < 6 ? "夜深了" : h < 12 ? "上午好" : h < 18 ? "下午好" : "晚上好";
  const name = user.value?.displayName || user.value?.username || "";
  return name ? word + "，" + name : word;
});
const heroSummary = computed(() => {
  const recent = allDocs.value[0];
  const parts: string[] = [];
  if (reviewCount.value) parts.push("有 " + reviewCount.value + " 份文档待审阅");
  if (recent) parts.push("「" + recent.name + "」" + ago(recent.time) + "更新");
  return parts.length ? parts.join("，") + "。" : "一起推进项目，把创意变成作品。";
});
// v4 项目架场景封面：无真实封面时按项目 id 稳定选四种场景渐变
const sceneClass = (id: string) => "scene" + ([...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 4);
function collaborators(p: Project) {
  const ids = [...new Set([p.creatorId, p.leaderId, ...(p.participantIds || [])].filter(Boolean))];
  return roster.value.filter((m) => ids.includes(m.id));
}
const dragId = ref("");
const notice = ref("");
// 看板 Pointer 拖拽（2026-12-27 修复回归：原生 HTML5 draggable 无 setData/跟手，实机拖不动）
// 跟手幽灵 + 目标列高亮 + 松手保存；点击未拖动仍打开，键盘左右键改状态。
const dragGhost = ref<{ name: string; x: number; y: number; w: number } | null>(null);
const dragOver = ref("");
let dragStart: { id: string; x: number; y: number; dx: number; dy: number; w: number; name: string; moved: boolean } | null = null;
let suppressClick = false;
function onCardPointerDown(e: PointerEvent, d: Doc) {
  if (e.button !== 0 || props.readonly) return;
  if ((e.target as HTMLElement).closest("select,button")) return;
  e.preventDefault(); window.getSelection()?.removeAllRanges();
  const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect();
  dragStart = { id: d.id, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, name: d.name, moved: false };
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", onDragUp, { once: true });
}
function onDragMove(e: PointerEvent) {
  if (!dragStart) return;
  if (!dragStart.moved && Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 6) return;
  dragStart.moved = true; dragId.value = dragStart.id; window.getSelection()?.removeAllRanges();
  dragGhost.value = { name: dragStart.name, x: e.clientX - dragStart.dx, y: e.clientY - dragStart.dy, w: dragStart.w };
  const lane = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-lane]") as HTMLElement | null;
  dragOver.value = lane?.dataset.lane || "";
}
function onDragUp() {
  window.removeEventListener("pointermove", onDragMove); window.getSelection()?.removeAllRanges();
  if (dragStart?.moved) {
    suppressClick = true; setTimeout(() => (suppressClick = false), 50);
    if (dragOver.value) dropOn(dragOver.value);
  }
  dragStart = null; dragGhost.value = null; dragOver.value = ""; dragId.value = "";
}
function onCardClick(d: Doc) { if (!suppressClick) emit("open", d); }
function onCardKey(e: KeyboardEvent, d: Doc) {
  const i = statuses.indexOf(d.status);
  if (e.key === "ArrowRight" && i < statuses.length - 1) { e.preventDefault(); dragId.value = d.id; dropOn(statuses[i + 1]); }
  else if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); dragId.value = d.id; dropOn(statuses[i - 1]); }
  else if (e.key === "Enter") emit("open", d);
}
function dropOn(status: string) {
  const doc = allDocs.value.find((d) => d.id === dragId.value);
  dragId.value = "";
  if (!doc || doc.status === status) return;
  if (!maySetStatus(projectOf(doc.parent), status)) {
    notice.value = "没有权限把「" + doc.name + "」改为" + status + "，已弹回原状态。";
    return;
  }
  doc.status = status;
  store.touch(doc, "设置镜头状态");
  notice.value = "";
}
function setStatus(doc: Doc, status: string) {
  if (!maySetStatus(projectOf(doc.parent), status)) {
    notice.value = "没有权限把「" + doc.name + "」改为" + status + "。";
    return;
  }
  doc.status = status;
  store.touch(doc, "设置镜头状态");
  notice.value = "";
}
</script>
<template>
  <div class="hub" :class="{ detail9: !!current, team9: team }">
    <!-- 项目页详情头（App 负责面包屑/标题/星标/头像/分享，这里保留下一步与进度） -->
    <template v-if="current">
      <div v-if="item" class="infoBar">
        <span class="infoText">{{ item.docs.length ? item.status + " · " + item.docs.length + " 份文档 · " + item.shots + " 镜" : "从第一份脚本或分镜开始" }}<template v-if="[current.platform, current.seconds ? current.seconds + ' 秒' : '', current.deadline ? current.deadline + ' 截止' : ''].filter(Boolean).length"> · {{ [current.platform, current.seconds ? current.seconds + " 秒" : "", current.deadline ? current.deadline + " 截止" : ""].filter(Boolean).join(" · ") }}</template><span v-if="progress.overdue" class="late"> · 已逾期 {{ progress.overdue }}</span></span>
        <button class="black infoGo" v-if="next" @click="emit('open', next)">{{ next.status === "审阅中" ? "查看审阅" : next.status === "已完成" ? "查看作品" : "继续创作" }}<ArrowRight /></button>
        <button v-else-if="!readonly && rights(current).edit && !current.archived" class="black infoGo" @click="emit('assistant')">打开绘镜助手<ArrowRight /></button>
      </div>
    </template>

    <!-- 首页 -->
    <template v-else>
      <div v-if="!team" class="hero"><PersonalStart :key="user?.id + ':' + storeSpace" /></div>
      <div v-else class="hero4">
        <h1>{{ greeting }}</h1><p>{{ heroSummary }}</p>
      </div>
      <button v-if="team && reviewCount" class="banner" @click="router.push('/3')">
        <MessageSquare />有 {{ reviewCount }} 份文档待审阅，去团队管理处理<ChevronRight />
      </button>

      <div class="heading">
        <h2><Folder />项目 <small>{{ topCards.length }}</small></h2>
        <button v-if="topCards.length > 12" @click="shelfAll = !shelfAll">{{ shelfAll ? "收起" : "查看全部" }}<ArrowRight /></button>
      </div>
      <div class="shelf" :class="{ expanded: shelfAll }">
        <article v-for="c in shelf" :key="c.p.id" tabindex="0" @keydown.enter.self="router.push('/project/' + c.p.id)" @click="router.push('/project/' + c.p.id)">
          <div class="cover9" :class="[{ fallback: !c.image }, sceneClass(c.p.id)]">
            <img draggable="false" v-if="c.image" :src="c.image" alt="" @error="coverFallback($event, c.p)" />
            <div v-else class="coverFallback" aria-hidden="true">
              <span>{{ c.p.platform || "绘镜项目" }}</span><strong>{{ c.p.name }}</strong>
              <small>{{ c.shots }} 镜 · {{ c.status }}</small>
            </div>
            <span class="coverTag"><Folder />项目</span><button type="button" class="coverStar" :class="{ on: isStarred(c.p) }" :aria-pressed="isStarred(c.p)" :aria-label="(isStarred(c.p) ? '取消星标 ' : '加入星标 ') + c.p.name" :title="isStarred(c.p) ? '取消星标' : '加入星标'" @click.stop="toggleStar(c.p)"><Star :size="17" :fill="isStarred(c.p) ? '#e8b34b' : 'none'" :color="isStarred(c.p) ? '#e8b34b' : '#3c3c38'" /></button><span v-if="c.p.seconds" class="duration9">{{ c.p.seconds }} 秒</span>
          </div>
          <div class="info">
            <h3><Folder />{{ c.p.name }}</h3>
            <div class="meta">
              <small>{{ c.docs.length }} 份文档 · {{ c.shots }} 镜{{ c.p.deadline ? " · " + c.p.deadline + " 截止" : "" }}</small>
              <span class="pill" :class="statusClass(c.status)"><i class="pillDot" />{{ c.status }}</span>
            </div>
            <div v-if="team && collaborators(c.p).length" class="people">
              <span class="avatars">
                <span v-for="m in collaborators(c.p).slice(0, 4)" :key="m.id" class="avatar" :title="m.displayName">
                  <img v-if="m.avatar" :src="m.avatar" alt="" /><template v-else>{{ m.displayName[0] }}</template>
                </span>
              </span>
              <small>{{ collaborators(c.p).length }} 人协作</small>
            </div>
            <div v-if="c.resume" class="resume">上次：{{ c.resume }}</div>
            <button v-if="c.resumeDoc" class="resumeGo" @click.stop="emit('open', c.resumeDoc)">继续创作<ArrowRight /></button>
          </div>
        </article>
        <button v-if="!topCards.length" class="empty9" @click="emit('create', '项目')"><Plus />尚未创建项目，点击新建项目开始</button>
      </div>

      <div class="toolbar">
        <div class="tabs" role="tablist" aria-label="文档类型">
          <button v-for="t in ['全部', '分镜', '脚本']" :key="t" role="tab" :aria-selected="tab === t" :class="{ on: tab === t }" @click="tab = t">
            {{ t }}<small>{{ t === "全部" ? allDocs.length : allDocs.filter((d) => d.type === t).length }}</small>
          </button>
        </div>
        <div class="capsules" aria-label="快速筛选">
          <button v-for="c in capsules" :key="c.key" :aria-pressed="capsule === c.key" :class="{ on: capsule === c.key }" @click="capsule = capsule === c.key ? '' : c.key">
            {{ c.key }}<b>{{ c.n }}</b>
          </button>
        </div>
        <span class="grow" />
        <div class="switch" aria-label="视图切换">
          <button v-for="v in (['网格', '看板', '列表'] as const)" :key="v" :class="{ active: viewMode === v }" :aria-pressed="viewMode === v" @click="viewMode = v">
            <component :is="v === '网格' ? LayoutGrid : v === '看板' ? Columns3 : List" />{{ v }}
          </button>
        </div>
        <Transfer /><DesignSelect v-model="sort" label="合集排序" align="right" :options="[{ value: '最近更新', label: '最近更新' }, { value: '名称', label: '名称' }]" />
      </div>
      <p v-if="notice" class="notice" role="status">{{ notice }}</p>

      <div v-if="viewMode === '网格'" class="cards">
        <button v-if="!readonly" class="newCard" @click="emit('create', tab === '脚本' ? '脚本' : '分镜')"><span class="newPlus"><Plus /></span>新建{{ tab === "脚本" ? "脚本" : "分镜" }}</button>
        <article v-for="d in collection" :key="d.id" tabindex="0" @keydown.enter.self="emit('open', d)" @click="emit('open', d)">
          <div class="cover9 docCover">
            <img draggable="false" v-if="cover(d)" :src="cover(d)" alt="" />
            <div v-else-if="d.type === '脚本'" class="scriptPreview"><strong>{{ d.name }}</strong><p>{{ d.body || d.visual || "空白脚本" }}</p></div>
            <PanelsTopLeft v-else class="coverIcon" /><button v-if="projectOf(d.parent)" type="button" class="coverStar" :class="{ on: isStarred(projectOf(d.parent)!) }" :aria-pressed="isStarred(projectOf(d.parent)!)" :aria-label="(isStarred(projectOf(d.parent)!) ? '取消星标 ' : '加入星标 ') + projectOf(d.parent)!.name" :title="isStarred(projectOf(d.parent)!) ? '取消星标' : '加入星标'" @click.stop="toggleStar(projectOf(d.parent)!)"><Star :size="17" :fill="isStarred(projectOf(d.parent)!) ? '#e8b34b' : 'none'" :color="isStarred(projectOf(d.parent)!) ? '#e8b34b' : '#3c3c38'" /></button>
          </div>
          <div class="info">
            <h3>{{ d.name }}</h3>
            <div class="meta">
              <small><component :is="d.type === '分镜' ? PanelsTopLeft : FileText" />{{ d.type }} · {{ projectOf(d.parent)?.name }}</small>
            </div>
            <div class="meta">
              <small><Clock3 />{{ ago(d.time) }}更新 · <MessageSquare />{{ commentCount(d) }}</small>
              <DesignSelect pill align="right" :label="d.name + ' 状态'" :model-value="d.status"
                :disabled="!rights(projectOf(d.parent)).edit && !rights(projectOf(d.parent)).approve"
                :options="statuses.map((s) => ({ value: s, label: s, dot: statusTone[s].dot, toneBg: statusTone[s].bg, toneColor: statusTone[s].color, disabled: !maySetStatus(projectOf(d.parent), s) }))"
                @change="setStatus(d, String($event))" />
            </div>
          </div>
        </article>
        <p v-if="!collection.length" class="empty9">没有符合条件的分镜或脚本</p>
      </div>

      <div v-else-if="viewMode === '看板'" class="board">
        <section v-for="s in statuses" :key="s" class="lane" :data-lane="s" :class="{ over: dragOver === s }">
          <strong><i class="dot" :class="statusClass(s)" />{{ s }}<small>{{ collection.filter((d) => d.status === s).length }}</small></strong>
          <article v-for="d in collection.filter((x) => x.status === s)" :key="d.id" class="laneCard"
            :class="{ dragging: dragId === d.id }" tabindex="0" :aria-label="d.name + '，' + d.status + '，左右键改状态'"
            @pointerdown="onCardPointerDown($event, d)" @click="onCardClick(d)" @keydown="onCardKey($event, d)">
            <img draggable="false" v-if="cover(d)" :src="cover(d)" alt="" />
            <div><b>{{ d.name }}</b><small>{{ d.type }} · {{ projectOf(d.parent)?.name }} · {{ ago(d.time) }}</small></div>
          </article>
          <p v-if="!collection.some((d) => d.status === s)" class="laneEmpty">暂无</p>
        </section>
      </div>

      <div v-else class="listGroups">
        <section v-for="s in statuses" :key="s" class="group">
          <button class="groupHead" :aria-expanded="!collapsedGroups.includes(s)"
            @click="collapsedGroups = collapsedGroups.includes(s) ? collapsedGroups.filter((x) => x !== s) : [...collapsedGroups, s]">
            <ChevronRight v-if="collapsedGroups.includes(s)" /><ChevronDown v-else />
            <i class="dot" :class="statusClass(s)" />{{ s }}<small>{{ collection.filter((d) => d.status === s).length }}</small>
            <span class="grow" /><span class="colHead">类型</span><span class="colHead">状态</span><span class="colHead">修改时间</span><span class="colHead">评论</span>
          </button>
          <template v-if="!collapsedGroups.includes(s)">
            <button v-for="d in collection.filter((x) => x.status === s)" :key="d.id" class="listRow" @click="emit('open', d)">
              <img draggable="false" v-if="cover(d)" :src="cover(d)" alt="" /><span v-else class="rowIcon"><component :is="d.type === '分镜' ? PanelsTopLeft : FileText" /></span>
              <b>{{ d.name }}</b><span class="grow" />
              <span class="col">{{ d.type }}</span>
              <span class="pill col" :class="statusClass(d.status)">{{ d.status }}</span>
              <span class="col">{{ ago(d.time) }}</span>
              <span class="col">{{ commentCount(d) }}</span>
            </button>
          </template>
        </section>
      </div>
      <div v-if="dragGhost" class="dragGhost" :style="{ left: dragGhost.x + 'px', top: dragGhost.y + 'px', width: dragGhost.w + 'px' }">{{ dragGhost.name }}</div>
      <p class="footNote"><Film />合集按最近更新排，第一份即最近编辑；待我处理在团队管理的「我的待办」。</p>
    </template>
  </div>
</template>
<style scoped>
.hub{max-width:1110px;margin:0 auto;font-size:14px;color:#242423}
.hub button{color:#242423}
.heading,.meta{display:flex;align-items:center;gap:12px;justify-content:space-between}
.heading{margin:26px 0 16px}.heading h2{display:flex;align-items:center;gap:8px}
.hub h1{font-size:26px;margin:0}.hub h2,.hub h3{margin:0;font-size:19px}.hub h3{font-size:16px}
.hub small{font-size:13px;color:#5f5f58;font-weight:400}
.grow{flex:1}
.banner{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:12px 16px;margin:14px 0 0;border:1px solid #f0dfae;background:#fdf6e0;color:#6b5410;border-radius:14px;font-weight:600;text-align:left}
.banner svg:last-child{margin-left:auto}
.hero :deep(.idea6){background:transparent;color:#202123;padding:28px 0;margin:auto;position:relative;max-width:790px}
.hero :deep(.idea6>.row:first-child){justify-content:center}
.hero :deep(.intro9){text-align:center;position:relative;margin:18px auto 28px}
.hero :deep(.intro9 h1){font-size:clamp(25px,3vw,36px);margin:0;font-weight:650}
.hero :deep(.intro9 p){font-size:15px;color:#74767d;margin-top:8px}
.hero :deep(.entry),.hero :deep(.conversation){max-width:100%;border:1px solid #dadee7;border-radius:19px;padding:18px;box-shadow:0 5px 18px #25284f08}
.hero :deep(.entry textarea){min-height:90px;font-size:16px}
.hero :deep(.entry button.black){background:#e3e3dc;color:#8f9189;border-radius:12px;padding:11px;opacity:1}
.hero :deep(.entry button.black.ready){background:#315bdb;color:#fff}
.hero :deep(.prompts){justify-content:center;flex-wrap:wrap}
.hero :deep(.prompts button){background:transparent;border-radius:22px;border:1px solid #dededa;padding:6px 13px;color:#60636a}
.hero :deep(.entry select){background:#f5f5f3;border:none;border-radius:9px;padding:8px 11px}
.shelf{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(260px,340px);gap:16px;overflow-x:auto;padding:4px 2px 10px;mask-image:linear-gradient(90deg,#000 94%,transparent)}
.shelf.expanded{grid-auto-flow:row;grid-template-columns:repeat(3,minmax(0,1fr));overflow:visible;mask-image:none}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
.hub article,.spot,.empty9{background:rgba(255,255,255,.86);border:1px solid #e4e4df;border-radius:16px;overflow:hidden;backdrop-filter:blur(10px)}
.hub article{cursor:pointer;transition:transform .22s cubic-bezier(.22,1,.36,1),box-shadow .22s;padding:0;display:block}
.hub article:hover{transform:translateY(-2px);box-shadow:0 8px 20px #211b1214}
.hub article:focus-visible,.hub button:focus-visible,.hub select:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.cover9{aspect-ratio:1.82;position:relative;display:grid;place-items:center;background:linear-gradient(135deg,#dfe8ff,#f3ead9 58%,#d9e8dd);color:#536baf;overflow:hidden}
.cover9 img{position:absolute;width:100%;height:100%;object-fit:cover}
.coverFallback{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;gap:5px;padding:18px;color:#26324a;background:radial-gradient(circle at 82% 18%,rgba(255,255,255,.82),transparent 34%),linear-gradient(135deg,rgba(49,91,219,.16),transparent 55%)}
.coverFallback span{font-size:12px;font-weight:700;letter-spacing:.08em;color:#315bdb}
.coverFallback strong{font-size:20px;line-height:1.25}
.duration9{position:absolute;left:10px;bottom:10px;background:#17191e91;color:#fff;font-size:12px;padding:3px 8px;border-radius:7px}
.info{padding:15px 16px;min-width:0}
.info h3{display:flex;align-items:center;gap:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta{margin-top:9px}.meta small{display:flex;align-items:center;gap:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta svg{width:14px;height:14px;flex:none}
.pill{font-size:12px;padding:4px 9px;border-radius:999px;white-space:nowrap;font-weight:600}
.st0{background:#ececea;color:#5f5f58}.st1{background:#e3ecfd;color:#315bdb}.st2{background:#fdf0d3;color:#8a6414}.st3{background:#fbe3e0;color:#b43b30}.st4{background:#dff2e4;color:#1e7a3c}
.pillSel{border:none;font-size:12px;font-weight:600;padding:5px 8px;border-radius:999px;min-height:30px;color:#242423}
.people{display:flex;align-items:center;gap:8px;margin-top:10px}
.avatars{display:flex}
.avatar{width:26px;height:26px;border-radius:50%;background:#edf2ff;color:#315bdb;display:grid;place-items:center;font-size:12px;font-weight:700;border:2px solid #fff;margin-left:-7px;overflow:hidden}
.avatar:first-child{margin-left:0}.avatar img{width:100%;height:100%;object-fit:cover}
.resume{margin-top:8px;font-size:13px;color:#315bdb;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.resumeGo{margin-top:10px;background:#161617;color:#fff;font-weight:600;padding:9px 14px;border-radius:10px;display:inline-flex;gap:6px;align-items:center;min-height:38px}
.toolbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:28px 0 16px;padding:10px 0;background:rgba(246,246,241,.88);backdrop-filter:blur(12px);border-bottom:1px solid #e4e4df}
.tabs{display:flex;gap:4px}
.tabs button{background:transparent;border:none;border-bottom:2px solid transparent;padding:9px 10px;font-size:15px;color:#5f5f58;min-height:40px}
.tabs button.on{color:#242423;font-weight:700;border-bottom-color:#242423}
.tabs small{margin-left:5px;background:#ececea;border-radius:999px;padding:1px 7px}
.capsules{display:flex;gap:8px;flex-wrap:wrap}
.capsules button{border:1px solid #dededa;background:#fff;color:#242423;border-radius:999px;padding:8px 13px;min-height:38px;display:inline-flex;gap:7px;align-items:center}
.capsules button.on{background:#edf2ff;border-color:#315bdb;color:#315bdb;font-weight:700}
.switch{display:flex;background:#ececea;border-radius:11px;padding:3px}
.switch button{border:none;background:transparent;color:#5f5f58;padding:7px 11px;border-radius:8px;display:inline-flex;gap:6px;align-items:center;min-height:36px}
.switch button.active{background:#fff;color:#242423;font-weight:700;box-shadow:0 1px 4px #0001}
.toolbar select{padding:9px 11px;border-radius:10px;background:#fff;border:1px solid #deded9;color:#242423;min-height:40px}
.notice{background:#fbe3e0;color:#8c2b21;border-radius:11px;padding:10px 14px}
.docCover{background:#f3f0e6}
.scriptPreview{position:absolute;inset:0;padding:16px;text-align:left;color:#3d3a30;overflow:hidden}
.scriptPreview p{font-size:13px;color:#6d675a;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.coverIcon{width:44px;height:44px;stroke-width:1.3}
.board{display:grid;grid-template-columns:repeat(5,minmax(190px,1fr));gap:14px;overflow-x:auto;padding-bottom:8px}
.lane{background:rgba(255,255,255,.55);border:1px solid #e4e4df;border-radius:16px;padding:12px;min-height:180px}
.lane>strong{display:flex;align-items:center;gap:7px;margin-bottom:12px}
.lane article{display:block;padding:10px;margin-bottom:10px}
.lane article img{width:100%;aspect-ratio:16/9;height:auto;object-fit:cover;object-position:center;border-radius:10px;display:block;margin-bottom:8px}
.lane article b{display:block;font-size:14px}.laneEmpty{color:#8a8a82;font-size:13px;text-align:center}
.dot{width:9px;height:9px;border-radius:50%;display:inline-block;flex:none}
.dot.st0{background:#9a9a92}.dot.st1{background:#315bdb}.dot.st2{background:#e8b34b}.dot.st3{background:#d95f52}.dot.st4{background:#2e9e57}
.listGroups{display:flex;flex-direction:column;gap:12px}
.group{background:rgba(255,255,255,.86);border:1px solid #e4e4df;border-radius:16px;overflow:hidden}
.groupHead{display:flex;align-items:center;gap:8px;width:100%;background:transparent;border:none;padding:13px 16px;font-weight:700;color:#242423;min-height:46px;text-align:left}
.colHead,.col{width:86px;flex:none;font-size:13px;color:#5f5f58;font-weight:400;text-align:left}
.listRow{display:flex;align-items:center;gap:12px;width:100%;background:#fff;border:none;border-top:1px solid #f0f0ea;padding:11px 16px;color:#242423;min-height:52px;text-align:left}
.listRow:hover{background:#f5f7ff}
.listRow img{width:58px;height:38px;object-fit:cover;border-radius:8px;flex:none}
.rowIcon{width:58px;height:38px;display:grid;place-items:center;background:#f3f0e6;border-radius:8px;flex:none;color:#8a7a52}
.empty9{padding:26px;text-align:center;color:#5f5f58;width:100%}
.footNote{display:flex;gap:8px;align-items:center;color:#5f5f58;font-size:13px;margin:22px 0}
.spot{margin:14px 0;background:#f8f8f6;display:flex;gap:24px;align-items:center}
.spot img{width:30%;height:145px;object-fit:cover}.spot>div{padding:16px}.spot h3{margin:6px 0 12px}
.hub summary{cursor:pointer;padding:12px 0;font-weight:600;color:#242423}
.progress9{display:flex;flex-wrap:wrap;gap:6px 14px;margin:2px 0 12px;font-size:13px;color:#4c5a6e}
.progress9 .late{color:#b43b30;font-weight:700}
@media(max-width:900px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.shelf.expanded{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:680px){.cards,.shelf.expanded{grid-template-columns:1fr}.colHead{display:none}.col{width:auto}.listRow{flex-wrap:wrap}.spot{gap:4px}.toolbar{gap:8px}}
@media(prefers-reduced-motion:reduce){.hub article{transition:none}.hub article:hover{transform:none}}

/* v3 视觉对齐验收原型 */
.infoBar{display:flex;align-items:center;gap:12px;margin:4px 0 8px;padding:10px 14px;border:1px solid #e8e8e0;border-radius:14px;background:rgba(255,255,255,.66);backdrop-filter:blur(10px);color:#242423}
.infoText{flex:1;min-width:0;font-size:13px;color:#5f5f58;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.infoText .late{color:#c0453e;font-weight:600}
.infoGo{height:36px;padding:0 14px;display:inline-flex;align-items:center;gap:6px;font-size:14px;color:#fff;border-radius:10px;flex:none}
.cards article,.shelf article{border-radius:16px;transition:transform .22s cubic-bezier(.22,1,.36,1),box-shadow .22s cubic-bezier(.22,1,.36,1)}
.cards article:hover,.shelf article:hover{transform:translateY(-3px);box-shadow:0 12px 28px rgba(36,36,35,.10)}
.cards .info h3,.shelf .info h3{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:15px}
.meta small{display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta small svg{width:14px;height:14px;flex:none}
.heading{margin:28px 0 16px}
@media(prefers-reduced-motion:reduce){.cards article,.shelf article{transition:none}.cards article:hover,.shelf article:hover{transform:none}}
/* 2026-12-27 首页修复：卡片/工具栏字号颜色逐个写死，不靠继承；2026-12-28 Julian 改定封面右上星标（推翻星标只在标题旁） */
.hub button{font-size:14px;color:#242423}
.banner{font-size:14px;color:#6b5410}
.capsules button{font-size:14px;color:#242423}
.capsules button.on{color:#315bdb}
.switch button{font-size:14px;color:#5f5f58}
.switch button.active{color:#242423}
.tabs button{font-size:15px;color:#5f5f58}
.tabs button.on{color:#242423}
.toolbar select{font-size:14px;color:#242423;background:#fff}
.resumeGo{font-size:14px;color:#fff}
.infoGo{font-size:14px;color:#fff}
.empty9{font-size:14px;color:#5f5f58}
.groupHead{font-size:14px;color:#242423}
.listRow{font-size:14px;color:#242423}
.lane>strong{font-size:14px;color:#242423}
.hub article b{font-size:14px;color:#242423}
.meta small{font-size:13px;color:#5f5f58}
.coverStar{position:absolute;right:10px;top:10px;z-index:3;width:36px;height:36px;border:none;border-radius:50%;background:rgba(255,255,255,.88);backdrop-filter:blur(8px);display:grid;place-items:center;color:#3c3c38;opacity:0;transition:opacity .18s ease,transform .18s ease}
.hub article:hover .coverStar,.hub article:focus-within .coverStar,.coverStar.on,.coverStar:focus-visible{opacity:1}
.coverStar:hover{transform:scale(1.08)}
.coverStar:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
@media(hover:none){.coverStar{opacity:1}}
@media(prefers-reduced-motion:reduce){.coverStar{transition:none}.coverStar:hover{transform:none}}


/* v4 美感（Julian 验收原型后同步）：问候区/场景封面/虚线新建卡/玻璃氛围
   Google 六技能：gemini-frontend-design 三段层级/DESIGN.md ds token/Atmospheric Glass 浅渐变+半透明白玻璃/
   modern-web-guidance backdrop-filter+mask fade+reduced-motion/a11y 焦点环字号颜色写死/Responsive 双尺寸 */
.hero4{margin-top:26px}
.hero4 h1{margin:0;font-size:28px;line-height:1.25;color:#242423}
.hero4 p{margin:8px 0 0;font-size:15px;color:#5f5f58}
.banner{margin-top:18px;padding:13px 16px;border-radius:16px;background:linear-gradient(120deg,rgba(243,227,194,.75),rgba(255,255,255,.8));border:1px solid #ead9ae;font-size:15px;color:#6b4d10;box-shadow:0 4px 18px rgba(36,36,35,.05)}
.shelf article,.cards article{border-radius:18px;box-shadow:0 4px 18px rgba(36,36,35,.06);transition:transform .26s cubic-bezier(.22,1,.36,1),box-shadow .26s cubic-bezier(.22,1,.36,1)}
.shelf article:hover,.cards article:hover{transform:translateY(-4px);box-shadow:0 16px 34px rgba(36,36,35,.13)}
.coverTag{position:absolute;left:12px;top:12px;display:inline-flex;gap:6px;align-items:center;background:rgba(255,255,255,.88);backdrop-filter:blur(8px);border-radius:999px;padding:4px 11px 4px 8px;font-size:13px;font-weight:600;color:#3c3c38;z-index:2}
.coverTag svg{width:15px;height:15px;color:#8a7a52}
.cover9.scene0{background:radial-gradient(circle at 78% 28%,#f2c879 0 34px,transparent 35px),linear-gradient(180deg,#bcd7f2,#eaf3fb 55%,#7fb2d9)}
.cover9.scene1{background:radial-gradient(circle at 78% 28%,#e8b34b 0 30px,transparent 31px),linear-gradient(180deg,#2e3a5c,#7a86b8 58%,#46538a)}
.cover9.scene2{background:radial-gradient(circle at 78% 28%,#f2d492 0 34px,transparent 35px),linear-gradient(180deg,#cfe6d4,#f2f7ee 55%,#8fbc94)}
.cover9.scene3{background:radial-gradient(circle at 78% 28%,#f7e3c2 0 34px,transparent 35px),linear-gradient(180deg,#f2ddc4,#fbf3e6 55%,#c99a68)}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:13px}
.pillDot{width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
.newCard{border:1.5px dashed #cfccbb;border-radius:18px;background:rgba(255,255,255,.45);min-height:238px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;font-size:15px;font-weight:600;color:#5f5f58;transition:border-color .24s,color .24s,background .24s}
.newCard:hover{border-color:#315bdb;color:#315bdb;background:rgba(255,255,255,.8)}
.newPlus{width:44px;height:44px;border-radius:50%;background:#fff;display:grid;place-items:center;box-shadow:0 4px 14px rgba(36,36,35,.10);color:#242423}
.newPlus svg{width:20px;height:20px}
.docCover{background:#faf8f2}
.hub .resumeGo{color:#fff}
.cover9 .coverFallback{color:#fff;text-shadow:0 1px 10px rgba(20,28,48,.45)}
.cover9 .coverFallback span{color:#fff}
.cover9 .coverFallback small{color:rgba(255,255,255,.92)}
.duration9{right:auto;width:fit-content}
.scriptPreview{background:linear-gradient(180deg,#fdfbf6,#faf8f2)}
@media(max-width:680px){.hero4 h1{font-size:24px}.newCard{min-height:150px}}
@media(prefers-reduced-motion:reduce){.shelf article,.cards article,.newCard{transition:none}.shelf article:hover,.cards article:hover{transform:none}}

/* 看板拖拽修复：跟手幽灵/列高亮/拖动中淡化，字号颜色写死；2026-12-27 选区修复：此前整段 CSS 在 style 块之后从未生效。Google 六技能同 App.vue 看板注释 */
.laneCard{cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
.laneCard *{user-select:none;-webkit-user-select:none}
.laneCard img{-webkit-user-drag:none;pointer-events:none}
.laneCard:active{cursor:grabbing}
.laneCard.dragging{opacity:.35}
.laneCard:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.lane.over{border-color:#315bdb;background:#edf2ff;box-shadow:inset 0 0 0 1px #315bdb}
.dragGhost{position:fixed;z-index:60;pointer-events:none;user-select:none;-webkit-user-select:none;background:#fff;border:1px solid #315bdb;border-radius:12px;padding:12px 14px;font-size:14px;font-weight:600;color:#242423;box-shadow:0 16px 36px rgba(36,36,35,.22);transform:rotate(1.5deg)}
@media(prefers-reduced-motion:reduce){.dragGhost{transform:none}}
</style>
