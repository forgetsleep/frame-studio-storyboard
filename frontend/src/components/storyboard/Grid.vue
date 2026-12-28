<script setup lang="ts">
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
  Lock,
  Unlock,
} from "lucide-vue-next";
import { useDiscussion } from "../../review/useDiscussion";
const { counts } = useDiscussion();
import CommentBadge from "../../review/CommentBadge.vue";
import CellInput from "./CellInput.vue";
import { cell, putCell } from "../../services/columns";
import { sourceScript } from "../../services/directions";
import type { Column } from "../../service";
const emit = defineEmits<{ review: [id: string]; save: [] }>();
import { fields, type Shot, type Doc } from "../../service";
import { src } from "../../storage/media";
import { useStudio } from "../../store";
const { doc: a, locked } = defineProps<{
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
}>();
const panel = defineModel<number>("panel", { required: true });
const chosen = defineModel<string[]>("chosen", { required: true });
const selection = defineModel<boolean>("selection", { required: true });
const more = defineModel<string>("more", { required: true });
const drag = defineModel<string>("drag", { required: true });
const editing = defineModel<string>("editing", { required: true });
const store = useStudio(),
  over = ref(-1),
  shots = computed(() => a.shots);
const keys = computed(() => a.order.filter((k) => !a.hidden.includes(k)));
const columns = computed(() => a.columns?.filter((c) => !c.hidden) ?? []);
const script = computed(() => sourceScript(a, store.d.docs));
function edit(s: Shot, c: Column, value?: string | null) {
  if (locked || s.locked) return;
  const key = s.id + c.id;
  if (editing.value !== key) emit("save");
  editing.value = key;
  putCell(s, c, value);
  store.touch(a);
}
const img = (s: Shot) => s.images[s.rev];
</script>
<template>
  <div class="canvas" :class="{ choosing: selection }">
    <section
      :inert="panel === 2"
      :class="table ? 'sheet' : 'frames'"
      :style="{ '--cols': String(Math.max(1, cols - (panel >= 0 ? 1 : 0))) }"
    >
      <div v-if="table" class="heads">
        <b>镜号</b><b>画面</b>
        <b v-for="c in columns" :key="c.id"
          >{{ c.name
          }}<small class="kind">{{
            c.directionId ? "脚本关联" : c.kind
          }}</small></b
        >
        <b v-for="k in keys">{{ fields[k] }}</b>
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
          <img v-if="img(s)" :src="src(img(s))" draggable="false" /><button
            v-else
            @click="
              a.selected = s.id;
              panel = 3;
            "
          >
            <ImagePlus />添加画面
          </button>
          <button
            v-if="!locked && !selection"
            class="openFrame"
            title="编辑镜头"
            @click.stop="focus(s)"
          >
            <Maximize />编辑
          </button>
          <CommentBadge :id="s.id" @click.stop="emit('review', s.id)" />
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
            ><button
              v-show="!counts.get(s.id)"
              title="进入镜头审阅"
              @click.stop="emit('review', s.id)"
            >
              <MessageCircle />
            </button>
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
        <div v-if="!table && revisions" class="row revision">
          <button
            title="从素材库选择画面"
            :disabled="locked || s.locked"
            @click="panel = 3"
          >
            <ImagePlus />图像</button
          ><button
            title="上一图片修订"
            :disabled="locked || s.locked || !s.rev"
            @click="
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
              s.rev++;
              store.touch(a);
            "
          >
            <ChevronRight /></button
          ><button
            :title="s.locked ? '解锁画面' : '锁定画面'"
            :disabled="locked"
            @click="
              s.locked = !s.locked;
              store.touch(a);
            "
          >
            <Lock v-if="s.locked" /><Unlock v-else />
          </button>
        </div>
        <div v-if="!table && !notes" class="captionRow">
          <b>{{ i + 1 }}</b
          ><span>{{ s.title || "未命名镜头" }}</span
          ><small>{{ s.sec }} 秒</small>
        </div>
        <div v-if="notes || table" class="data" @focusout="editing = ''">
          <template v-if="table">
            <div v-for="c in columns" :key="c.id" class="extraCell">
              <small
                v-if="
                  c.directionId &&
                  !script?.directions?.some((f) => f.id === c.directionId)
                "
                >原设定不可用</small
              >
              <template v-else>
                <CellInput
                  :column="c"
                  :value="cell(s, c, script)"
                  :disabled="locked || s.locked"
                  @edit="edit(s, c, $event)"
                />
                <select
                  v-if="c.directionId"
                  :aria-label="c.name + '来源'"
                  :disabled="locked || s.locked"
                  :value="
                    s.directions?.[c.directionId] === undefined
                      ? 'inherit'
                      : s.directions[c.directionId] === null
                        ? 'off'
                        : 'local'
                  "
                  @change="
                    edit(
                      s,
                      c,
                      ($event.target as HTMLSelectElement).value === 'off'
                        ? null
                        : ($event.target as HTMLSelectElement).value ===
                            'inherit'
                          ? undefined
                          : cell(s, c, script),
                    )
                  "
                >
                  <option value="inherit">沿用脚本</option>
                  <option value="local">单独修改</option>
                  <option value="off">本镜停用</option>
                </select>
              </template>
            </div>
          </template>
          <label v-for="k in keys" :key="k" :title="fields[k]"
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
.extraCell {
  background: #eff8f33d;
  display: table-cell;
  min-width: 165px;
  max-width: 240px;
  vertical-align: top;
  padding: 9px;
  border: 1px solid var(--line);
}
.extraCell select,
.kind {
  display: block;
  color: #46755e;
  font-size: 12px;
  margin-top: 5px;
}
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
</style>
