<script setup lang="ts">
import { collaborative } from "../../api/creationMode";
import { computed, ref, type Component } from "vue";
import {
  Sparkles,
  ImagePlus,
  Ellipsis,
  MessageCircle,
  Maximize,
  Copy,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Lock,
  Unlock,
} from "lucide-vue-next";
import { team } from "../../api/spaces";
import ShotNarration from "../timeline/ShotNarration.vue";
import ComboField from "../ui/ComboField.vue";
import { findMyOption, loadFieldOptions } from "../../api/fieldOptions";
void loadFieldOptions();
const emit = defineEmits<{ diffShot: [id: string]; diffHover: [id: string]; commentShot: [id: string] }>();
import { fields, type Shot, type Doc } from "../../service";
import { src } from "../../storage/media";
import { useStudio } from "../../store";
const props = defineProps<{
  doc: Doc;
  table: boolean;
  notes: boolean;
  generator: boolean;
  revisions: boolean;
  cols: number;
  locked: boolean;
  icons: Record<string, Component>;
  focus: (s: Shot) => void;
  receive: (e: DragEvent, i: number) => void;
  change: (s: Shot, k: keyof typeof fields, v: string) => void;
  add: (i: number, s?: Shot) => void;
  remove: (ids: string[]) => void;
  save: () => void;
  move: (i: number, delta: number) => void;
  /** 团队修正版：差异标记与未解决评论标记（编辑模式只读，不跳审阅）。 */
  changedIds?: Set<string>;
  diffSummary?: Map<string, string>;
  showDiff?: boolean;
  showComments?: boolean;
  unresolved?: Map<string, number>;
}>();
const panel = defineModel<number>("panel", { required: true });
const chosen = defineModel<string[]>("chosen", { required: true });
const selection = defineModel<boolean>("selection", { required: true });
const more = defineModel<string>("more", { required: true });
const drag = defineModel<string>("drag", { required: true });
const editing = defineModel<string>("editing", { required: true });
const a = props.doc;
const store = useStudio(),
  over = ref(-1),
  shots = computed(() => a.shots);
const expanded = ref<Record<string,boolean>>({});
const optional = ["cast","sound","sub","dialogue"];
const keys = computed(() => a.order.filter((k) => !a.hidden.includes(k)));
const img = (s: Shot) => s.images[s.rev];
/* 镜头卡字段 chips 与脚本面板一致：景别/运镜/自定义，我的选项暖黄标记。 */
const chipClass = (fieldKey: string, v?: string) =>
  v && findMyOption(fieldKey, v.trim()) ? "fieldChip mineChip" : "fieldChip";
function setCustom(s: Shot, fieldId: string, v: string) {
  (s.customValues ||= {})[fieldId] = v;
  store.touch(a);
}
</script>
<template>
  <div class="canvas" :class="{ choosing: selection }">
    <section
      :inert="panel === 2"
      :class="table ? 'sheet' : 'frames'"
      :style="{ '--cols': String(Math.max(1, cols - (panel >= 0 ? 1 : 0))) }"
    >
      <div v-if="table" class="heads">
        <b>镜号</b><b>画面</b><b v-for="k in keys">{{ fields[k] }}</b><b v-for="f in a.customFields || []" :key="'h-' + f.id">{{ f.name }}</b>
      </div>
      <article
        v-for="(s, i) in shots"
        :key="s.id"
        class="frame"
        :class="{
          selected: s.id === a.selected || chosen.includes(s.id),
          over: over === i,
        }"
        @contextmenu.prevent="
          a.selected = s.id;
          more = s.id;
        "
        :aria-current="s.id === a.selected ? 'true' : undefined"
        :aria-label="'镜头 ' + (i + 1) + '：' + (s.title || '未命名镜头')"
        :data-shot-index="i + 1"
        @click="a.selected = s.id"
        :draggable="!locked"
        @dragstart="drag = s.id"
        @dragend="
          drag = '';
          over = -1;
        "
        @dragover.prevent="over = i"
        @dragleave="over = -1"
        @drop.prevent="
          over = -1;
          receive($event, i);
        "
      >
        <span v-if="table">{{ i + 1 }}</span>
        <div class="pic" @dblclick="if (!selection) focus(s);">
          <button
            class="selectFrame"
            v-if="selection"
            :aria-pressed="chosen.includes(s.id)"
            :aria-label="'选择镜头 ' + (i + 1)"
            @click="
              chosen = chosen.includes(s.id)
                ? chosen.filter((id) => id !== s.id)
                : [...chosen, s.id]
            "
          >
            {{ chosen.includes(s.id) ? "✓" : "" }}
          </button>
          <img v-if="img(s)" :src="src(img(s))" draggable="false" loading="lazy" /><button
            v-else
            @click="focus(s)"
          >
            <ImagePlus />添加画面
          </button>
          <button
            v-if="!locked && !selection"
            class="openFrame"
            title="编辑镜头" aria-label="画面设计"
            @click.stop="focus(s)"
          >
            <Maximize />画面设计
          </button>
          <span class="shotStatus" :class="{done:s.status==='已完成',review:s.status==='审阅中',working:s.status==='制作中'}">{{s.status || "草稿"}}</span>
          <button v-if="props.showDiff && props.changedIds?.has(s.id)" class="diffDot" :aria-label="'镜头 '+(i+1)+' 本轮修改：'+(props.diffSummary?.get(s.id)||'内容修改')+'，看差异'" @mouseenter="emit('diffHover', s.id)" @mouseleave="emit('diffHover', '')" @focus="emit('diffHover', s.id)" @blur="emit('diffHover', '')" @click.stop="emit('diffShot', s.id)"></button>
          <button v-if="collaborative && props.showComments && props.unresolved?.get(s.id)" class="noteMark" :aria-label="'镜头 '+(i+1)+' 有 '+props.unresolved.get(s.id)+' 条未解决评论，只读查看'" @click.stop="emit('commentShot', s.id)"><MessageCircle :size="14" />{{ props.unresolved.get(s.id) }}</button>
          <div :class="['hover', { show: selection || more === s.id }]">
            <input
              v-if="!locked"
              type="checkbox"
              v-model="chosen"
              :value="s.id"
              @click="selection = true"
            /><button
              @click.stop="
                a.selected = s.id;
                more = more === s.id ? '' : s.id;
              "
            >
              <Ellipsis /></button
>
          </div>
          <div v-if="more === s.id" class="popup">
            <button @click="focus(s)"><Maximize />聚焦</button
            ><template v-if="!locked"
              ><button
                @click.stop="
                  add(i + 1, s);
                  more = '';
                "
              >
                <Copy />复制</button
              ><button
                @click.stop="
                  add(i + 1);
                  more = '';
                "
              >
                <Plus />插入</button
              ><button
                :disabled="i === 0"
                @click.stop="
                  move(i, -1);
                  more = '';
                "
              >
                <ChevronUp />上移</button
              ><button
                :disabled="i === shots.length - 1"
                @click.stop="
                  move(i, 1);
                  more = '';
                "
              >
                <ChevronDown />下移</button
              ><button
                @click.stop="
                  remove([s.id]);
                  more = '';
                "
              >
                <Trash2 />删除
              </button></template
            >
          </div>
        </div>
        <ShotNarration :doc="a" :shot="s" :locked="locked"/>
        <div v-if="!table" class="row revision">
<template v-if="revisions || s.images.length>1"><button
            title="上一图片修订"
            :disabled="locked || s.locked || !s.rev"
            @click="
              save();
              s.rev--;
              store.touch(a);
            "
          >
            <ChevronLeft /></button
          >{{ s.images.length ? s.rev + 1 : 0 }} / {{ s.images.length
          }}<button
            title="下一图片修订"
            :disabled="locked || s.locked || s.rev >= s.images.length - 1"
            @click="
              save();
              s.rev++;
              store.touch(a);
            "
          >
            <ChevronRight /></button
          ></template><button v-if="revisions || s.locked || a.selected===s.id"
            :title="s.locked ? '解锁画面' : '锁定画面'"
            :disabled="locked"
            @click="
              save();
              s.locked = !s.locked;
              store.touch(a);
            "
          >
            <Lock v-if="s.locked" /><Unlock v-else />
          </button>
        </div>
        <div class="insertGap" v-if="!table && !locked && !selection">
          <button
            class="gapTarget"
            :aria-label="'在镜头 ' + (i + 1) + ' 后插入新镜头'"
            @click.stop="add(i + 1)"
          >
            <Plus :size="18" />
          </button>
        </div>
        <div v-if="!table && !notes" class="captionRow">
          <b>{{ i + 1 }}</b
          ><span>{{ s.title || "未命名镜头" }}</span
          ><small>{{ s.sec }} 秒</small>
        </div>
        <div v-if="!table && !notes" class="fieldChips" :aria-label="'镜头 ' + (i + 1) + ' 字段'">
          <span :class="chipClass('size', s.size)">景别 · {{ s.size || "未填" }}</span>
          <span :class="chipClass('camera', s.camera)">运镜 · {{ s.camera || "未填" }}</span>
          <span v-for="f in a.customFields || []" :key="'chip-' + f.id"
            :class="chipClass('custom:' + f.name, s.customValues?.[f.id])">
            {{ f.name }} · {{ s.customValues?.[f.id] || "未填" }}
          </span>
        </div>
        <div v-if="notes || table" class="data" @focusout="editing = ''">
          <label v-for="k in keys" :key="k" :title="fields[k]" v-show="table || expanded[s.id] || !optional.includes(k) || !!s[k]"
            ><template v-if="!table"
              ><span v-if="k === 'title'">{{ i + 1 }}.</span
              ><component v-else :is="icons[k]"
            /></template>
            <input
              v-if="k === 'sec'"
              aria-label="时长"
              type="number"
              min=".1"
              step=".1"
              :readonly="locked"
              :value="s.sec"
              @change="change(s, k, ($event.target as HTMLInputElement).value)"
            />
            <ComboField
              v-else-if="k === 'size' || k === 'camera'"
              variant="chip"
              :field-key="k"
              :label="fields[k]"
              :placeholder="fields[k]"
              :disabled="locked"
              :model-value="String(s[k] ?? '')"
              @update:model-value="change(s, k, $event)"
            />
            <textarea
              v-else
              rows="1"
              :aria-label="fields[k]"
              :placeholder="fields[k]"
              :class="k"
              :readonly="locked"
              :value="s[k]"
              @input="
                change(s, k, ($event.target as HTMLTextAreaElement).value)
              "
            /><span v-if="k === 'sec'">秒</span></label
          >
          <label v-for="f in a.customFields || []" :key="'data-' + f.id" :title="f.name">
            <span class="customFieldName">{{ f.name }}</span>
            <ComboField variant="chip" :field-key="'custom:' + f.name" :label="f.name"
              :placeholder="f.name" :disabled="locked"
              :model-value="s.customValues?.[f.id] || ''"
              @update:model-value="setCustom(s, f.id, $event)" />
          </label>
          <button v-if="!table && keys.some(k => optional.includes(k) && !s[k])"
            class="extraFields" :aria-expanded="!!expanded[s.id]" @click="expanded[s.id] = !expanded[s.id]">
            {{ expanded[s.id] ? '收起空白字段 −' : '更多镜头信息 ＋' }}
          </button>
        </div>
        <button
          v-if="!table && generator && !selection"
          class="quickDesign"
          :disabled="locked"
          :title="s.prompt || '打开画面设计，编辑提示词和参考图'"
          @click.stop="focus(s)"
        >
          <Sparkles /><span>{{
            s.prompt || "画面设计 · " + (s.style || "编辑提示词")
          }}</span
          ><ChevronRight />
        </button>
      </article>
      <button
        v-if="!table && !locked && !selection"
        class="appendShot"
        @click="add(shots.length)"
      >
        <Plus />新建下一镜
      </button>
    </section>
  </div>
</template>

<style scoped>
.frame{position:relative}
.shotStatus{position:absolute;top:10px;right:10px;z-index:2;border-radius:12px;padding:3px 9px;font-size:12px;background:#e7e8eb;color:#46505e;pointer-events:none;transition:opacity 160ms ease}
.pic:hover .shotStatus{opacity:0}
.shotStatus.done{background:#daf1df;color:#236e39}.shotStatus.review{background:#fff0c8;color:#865500}.shotStatus.working{background:#dcecff;color:#22568e}
/* 镜头间插入：hover 间隙撑开成圆角柱子（参考 Boords，Julian 2026-12-27 验收）。 */
.frame{transition:margin-right 320ms cubic-bezier(0.22,1,0.36,1)}
.frame:has(.insertGap:hover),.frame:has(.insertGap:focus-within){margin-right:28px}
.insertGap{position:absolute;right:-16px;top:0;bottom:0;width:32px;z-index:4;transition:right 320ms cubic-bezier(0.22,1,0.36,1),width 320ms cubic-bezier(0.22,1,0.36,1)}
.frame:has(.insertGap:hover) .insertGap,.frame:has(.insertGap:focus-within) .insertGap{right:-44px;width:44px}
.gapTarget{position:relative;width:100%;height:100%;padding:0;border:0;background:transparent!important;display:grid;place-items:center;color:var(--ds-ink,#242423);cursor:pointer}
.gapTarget::before{content:"";position:absolute;inset:0 0;border:1px solid rgba(36,36,35,.14);border-radius:999px;background:#f3f0e6;box-shadow:inset 0 1px 0 rgba(255,255,255,.7);opacity:0;transform:scaleX(.35);transition:opacity 220ms cubic-bezier(0.22,1,0.36,1),transform 320ms cubic-bezier(0.22,1,0.36,1)}
.gapTarget svg{position:relative;z-index:1;opacity:0;transform:scale(.6);transition:opacity 200ms cubic-bezier(0.22,1,0.36,1) 40ms,transform 300ms cubic-bezier(0.22,1.35,0.36,1) 40ms}
.insertGap:hover .gapTarget::before,.insertGap:focus-within .gapTarget::before{opacity:1;transform:scaleX(1)}
.insertGap:hover .gapTarget svg,.insertGap:focus-within .gapTarget svg{opacity:1;transform:scale(1)}
.gapTarget:hover svg{transform:scale(1.15)}
.gapTarget:active svg{transform:scale(.94)}
@media (prefers-reduced-motion:reduce){.frame,.insertGap,.gapTarget::before,.gapTarget svg{transition:none!important}}

.frame .revision{flex-wrap:wrap;height:auto;min-height:26px}
.pic .openFrame {
  position: absolute;
  bottom: 8px;
  right: 8px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 8px;
  font-size: 12px;
  color: white;
  background: #151712bb;
  border-radius: 7px;
}
.pic .openFrame:hover {
  background: #111;
}
.fieldChips { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 2px 2px; }
.fieldChip {
  font-size: 12px; line-height: 1.5; padding: 2px 9px; border-radius: 999px;
  background: #edf2ff; color: #315bdb; white-space: nowrap;
}
.mineChip { background: #fff2db; color: #925715; }
.customFieldName { font-size: 12px; font-weight: 600; color: #5f625c; white-space: nowrap; }
</style>

<style scoped>
/* 左上角只留差异橙点（Julian 2026-12-27：删镜头数字徽标，镜头号在下方标题已有）；状态标签在右上角。28px 命中区内 12px 橙点。 */
.pic .diffDot{position:absolute;left:4px;top:4px;z-index:3;width:28px;height:28px;min-height:0;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer}
.pic .diffDot::after{content:"";position:absolute;left:50%;top:50%;width:12px;height:12px;transform:translate(-50%,-50%);border:2px solid #fff;border-radius:50%;background:#d97b2f;box-shadow:0 1px 4px rgba(22,22,23,.35);transition:transform .15s ease,background .15s ease}
.pic .diffDot:hover::after{background:#b85c14;transform:translate(-50%,-50%) scale(1.25)}
@media (prefers-reduced-motion:reduce){.pic .diffDot::after{transition:none}}
.pic .diffDot:focus-visible,.pic .noteMark:focus-visible{outline:2px solid #315bdb;outline-offset:2px}
.pic .noteMark{position:absolute;left:8px;bottom:8px;z-index:3;display:inline-flex;align-items:center;gap:5px;background:rgba(22,22,23,.82);color:#fff;font-size:12px;font-weight:700;border:0;border-radius:999px;padding:5px 10px;min-height:28px;cursor:pointer;font-variant-numeric:tabular-nums}
.pic .noteMark:hover{background:#161617}
</style>
