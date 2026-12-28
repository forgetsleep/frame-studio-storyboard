<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { ImagePlus, Globe2, LockKeyhole, Send, X } from "lucide-vue-next";
import { useDiscussion, type Note } from "./useDiscussion";
const props = withDefaults(
  defineProps<{
    target: string;
    number: number;
    kind?: "脚本" | "分镜";
    offset?: number;
  }>(),
  { kind: "分镜" },
);
const emit = defineEmits<{ sent: [id: string]; pause: [] }>();
const { feed, change, drafts } = useDiscussion();
import { team, roster } from "../api/spaces";
import { user } from "../api/auth";
const colleagues = computed(() =>
  roster.value.filter((m) => m.id !== user.value?.id),
);
function mention(e: Event) {
  const el = e.target as HTMLSelectElement;
  if (el.value) {
    (draft.value.mentions ??= []).push(el.value);
    el.value = "";
    input.value?.focus();
  }
}
const busy = ref(false),
  failure = ref(""),
  input = ref<HTMLTextAreaElement>(),
  file = ref<HTMLInputElement>();
const whole = computed(() => "整个" + props.kind);
const draft = computed(() => {
  drafts[props.target] ??= { text: "", team: !!feed.value?.internal };
  return drafts[props.target];
});
const scope = computed(
  () => draft.value.edit?.team ?? (draft.value.reply?.team || draft.value.team),
);
watch(
  () => props.target,
  () => (failure.value = ""),
);
function start(note: Note, edit = false) {
  const d = draft.value;
  if (d.edit || edit) cancel();
  if (edit) {
    d.edit = note;
  } else {
    if (
      !note.team &&
      d.team &&
      (d.text || d.attachment) &&
      !confirm("这条回复默认对所有审阅者可见，是否沿用当前团队草稿？")
    )
      return;
    d.reply = note;
    d.team = note.team;
  }
  input.value?.focus();
}
function cancel() {
  const d = draft.value;
  if (d.reply) d.team = !!feed.value?.internal;
  delete d.edit;
  delete d.reply;
  delete d.editText;
}
defineExpose({ start });
async function attach() {
  const f = file.value?.files?.[0];
  if (!f) return;
  file.value!.value = "";
  if (
    f.size > 2 * 1024 * 1024 ||
    !["image/png", "image/webp", "image/jpeg"].includes(f.type)
  ) {
    failure.value = "请选用 2 MB 以内的 PNG、JPEG 或 WebP 图片";
    return;
  }
  const d = draft.value,
    reader = new FileReader();
  reader.onload = () => {
    d.attachment = String(reader.result);
    failure.value = "";
  };
  reader.onerror = () => (failure.value = "图片读取失败");
  reader.readAsDataURL(f);
}
const body = computed({
  get: () =>
    draft.value.edit
      ? (draft.value.editText ?? draft.value.edit.text)
      : draft.value.text,
  set: (v) => {
    if (draft.value.edit) draft.value.editText = v;
    else draft.value.text = v;
  },
});
async function send() {
  if (busy.value) return;
  const target = props.target,
    d = draft.value;
  busy.value = true;
  failure.value = "";
  try {
    const id = await change(
      d.edit
        ? { action: "edit", id: d.edit.id, text: body.value }
        : {
            action: "post",
            shotId: target,
            text: d.text,
            mentions: d.mentions,
            parent: d.reply?.id,
            offset: props.offset,
            team: scope.value,
            attachment: d.attachment,
          },
    );
    if (d.edit) {
      delete d.edit;
      delete d.editText;
    } else delete drafts[target];
    if (target === props.target) emit("sent", id);
  } catch (e) {
    failure.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <form v-if="feed" class="compose" @submit.prevent="send">
    <div v-if="draft.reply || draft.edit" class="row">
      <small class="grow"
        >{{ draft.edit ? "编辑自己的评论" : "正在回复 " + draft.reply?.name }} ·
        {{ number ? "镜头 " + number : whole }}</small
      ><button type="button" title="取消" @click="cancel"><X /></button>
    </div>
    <div class="row" v-if="draft.attachment && !draft.edit">
      <img :src="draft.attachment" /><button
        type="button"
        @click="delete draft.attachment"
      >
        <X />移除图片
      </button>
    </div>
    <small v-if="!draft.edit && !draft.reply && (body || draft.attachment)"
      >发送至{{ number ? "镜头 " + number : whole }}</small
    >
    <div
      class="row"
      style="flex-wrap: wrap"
      v-if="team && feed.internal && !draft.edit && colleagues.length"
    >
      <select aria-label="提醒成员" :disabled="busy" @change="mention">
        <option value="">@ 提醒成员</option>
        <option
          v-for="m in colleagues"
          :key="m.id"
          :value="m.id"
          :disabled="draft.mentions?.includes(m.id)"
        >
          {{ m.displayName }} · {{ m.job || "成员" }}
        </option>
      </select>
      <button
        type="button"
        v-for="(id, i) in draft.mentions"
        :key="id"
        @click="draft.mentions?.splice(i, 1)"
      >
        @{{ colleagues.find((m) => m.id === id)?.displayName || "已离开" }} ×
      </button>
    </div>
    <textarea
      ref="input"
      v-model="body"
      :disabled="busy"
      rows="3"
      maxlength="2000"
      :placeholder="
        '对' + (number ? '镜头 ' + number : whole) + '发表评论…'
      "
      @focus="emit('pause')"
      @keydown.meta.enter.prevent="send"
    />
    <small v-if="failure" role="alert">{{ failure }} · 草稿已保留</small>
    <div class="row">
      <input
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        ref="file"
        @change="attach"
      />
      <button
        v-if="!draft.edit"
        type="button"
        title="图片附件"
        @click="file?.click()"
      >
        <ImagePlus />
      </button>
      <label class="row"
        ><LockKeyhole v-if="scope" /><Globe2 v-else />
        <select
          aria-label="评论可见范围"
          :value="scope ? 'team' : 'all'"
          :disabled="!!draft.edit || !!draft.reply?.team"
          @change="
            draft.team = ($event.target as HTMLSelectElement).value === 'team'
          "
        >
          <option value="all">所有审阅者可见</option>
          <option value="team" :disabled="!feed.internal">
            {{ feed.internal ? "仅团队可见" : "仅团队可见（需内部岗位）" }}
          </option>
        </select></label
      >
      <div class="grow" />
      <button
        title="发送评论"
        class="black"
        :disabled="
          busy ||
          (!body.trim() &&
            !(draft.edit ? draft.edit.attachment : draft.attachment))
        "
      >
        <Send />{{
          busy ? "发送中" : failure ? "重试" : draft.edit ? "保存" : "发送"
        }}
      </button>
    </div>
  </form>
</template>
<style scoped>
.compose {
  flex: none;
  background: white;
  border: 1px solid #dddeda;
  border-radius: 12px;
  padding: 10px;
  margin: 14px;
  box-shadow: 0 2px 8px #30342b08;
}
.compose:focus-within {
  border-color: #8798c1;
}
.compose textarea {
  display: block;
  width: 100%;
  resize: none;
  line-height: 1.6;
  padding: 4px;
  border: 0;
  outline: none;
}
.compose img {
  height: 45px;
}
.compose label {
  min-width: 0;
  gap: 1px;
  color: #575d65;
}
.compose select {
  background: none;
  font-size: 12px;
  margin: 0;
  max-width: 135px;
}
.compose .black {
  flex: none;
  width: auto;
  padding: 6px 10px;
}
[role="alert"] {
  color: #a64428;
}
</style>
