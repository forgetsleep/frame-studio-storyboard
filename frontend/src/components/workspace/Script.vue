<script setup lang="ts">
import { maySetStatus, type Project } from "../../api/projectRoles";
import Comments from "../../Comments.vue";
import Transfer from "../Transfer.vue";
import { ref, computed } from "vue";
import { PanelLeft } from "lucide-vue-next";
import Version from "../../Version.vue";
import { type Doc, statuses, documentOf, blank } from "../../service";
import { useStudio } from "../../store";
const props = defineProps<{
  doc: Doc;
  current?: Project;
}>();
const emit = defineEmits<{ nav: []; open: [doc: Doc] }>();
import Assistant from "../ai/Assistant.vue";
const ai = ref(false);
const review = ref(false),
  note = ref(""),
  store = useStudio(),
  d = store.d;
const lines = computed(() => {
  const a = props.doc;
  if (!a) return [];
  const v = a.body.split("\n"),
    w = a.dual ? a.visual.split("\n") : [];
  return Array.from({ length: Math.max(v.length, w.length) }, (_, i) => ({
    voice: v[i] || "",
    desc: w[i] || "",
  })).filter((l) => l.desc.trim() || l.voice.trim());
});
function convert() {
  const a = props.doc!,
    b = documentOf(
      a.name + " · 分镜",
      a.parent,
      "分镜",
      lines.value.map((l) => ({ ...blank(), ...l })),
    );
  d.docs.unshift(b);
  store.touch(b, "从脚本拆分");
  emit("open", b);
}
</script>
<template>
  <main class="script">
    <header class="row">
      <button class="mobile" @click="$emit('nav')"><PanelLeft /></button>
      <div class="grow">
        <router-link :to="'/project/' + current?.id"
          >{{ current?.name }} / 脚本</router-link
        >
        <div class="row">
          <input
            class="title"
            v-model="doc.name"
            :readonly="review"
            @change="store.touch(doc)"
          /><Version :doc="doc" :disabled="review" /><select
            v-model="doc.status"
            :disabled="review"
            @change="store.touch(doc)"
          >
            <option v-for="s in statuses" :disabled="!maySetStatus(current, s)">
              {{ s }}
            </option>
          </select>
        </div>
      </div>
      <Transfer :doc="doc" /><button @click="ai = !ai">创作助手</button
      ><button @click="review = !review">
        {{ review ? "返回编辑" : "审阅" }}</button
      ><button
        class="black"
        :disabled="review || !lines.length"
        @click="convert"
      >
        转为分镜
      </button>
    </header>
    <div class="tools row">
      <button
        :class="{ active: !doc.dual }"
        @click="
          doc.dual = false;
          store.touch(doc);
        "
        :disabled="review"
      >
        空白脚本</button
      ><button
        :class="{ active: doc.dual }"
        @click="
          doc.dual = true;
          store.touch(doc);
        "
        :disabled="review"
      >
        双栏视听</button
      ><small>本地按换行拆镜，双栏按行配对，跳过空行并保留原稿。</small>
    </div>
    <div class="paper row">
      <label v-if="doc.dual"
        >画面<textarea
          :readonly="review"
          placeholder="每行一段动作"
          v-model="doc.visual"
          @input="store.touch(doc)"
        /></label
      ><label
        >{{ doc.dual ? "声音" : "正文"
        }}<textarea
          :readonly="review"
          placeholder="从第一段开始写…"
          v-model="doc.body"
          @input="store.touch(doc)"
        />
      </label>
    </div>
    <Comments v-if="review" :doc="doc" />
  </main>
  <aside class="side panel" v-if="ai && !review">
    <button @click="ai = false">关闭助手</button><Assistant :doc="doc" />
  </aside>
</template>
