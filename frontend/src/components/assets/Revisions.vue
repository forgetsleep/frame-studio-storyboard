<script setup lang="ts">
import { content } from "../../api/assets";
import { flush } from "../../api/workspace";
import { demo } from "../../api/client";
import { ref } from "vue";
import { src, read, download, notify } from "../../storage/media";
import type { Shot } from "../../service";
import { useStudio } from "../../store";
const { shot: s, readonly } = defineProps<{ shot: Shot; readonly: boolean }>();
const emit = defineEmits(["change"]);
const store = useStudio(),
  which = ref(Math.max(0, s.rev - 1)),
  slide = ref(50),
  compare = ref(false);
const locking = ref(false);
async function toggleLock() {
  if (locking.value || readonly) return;
  locking.value = true;
  s.locked = !s.locked;
  try {
    if (!demo) await flush(store.d);
  } catch (e) {
    notify((e as Error).message);
  } finally {
    locking.value = false;
  }
}
function update(del = false) {
  if (readonly || locking || s.locked) return;
  if (del && !confirm("删除此图片修订？原始素材会保留。")) return;
  emit("change");
  if (del) {
    s.images.splice(which.value, 1);
    if (which.value <= s.rev) s.rev = Math.max(0, s.rev - 1);
    which.value = s.rev;
  } else s.rev = which.value;
}
async function save() {
  try {
    const b = await read(s.images[which.value]);
    download(
      b,
      "修订-" + (which.value + 1) + "." + b.type.split("/")[1]?.split("+")[0],
    );
  } catch {
    notify("原图无法读取，请检查素材");
  }
}
</script>
<template>
  <div v-if="s.images.length" class="stack">
    <div class="row">
      <strong class="grow">图片修订 · 当前 R{{ s.rev + 1 }}</strong
      ><button :disabled="readonly || locking" @click="toggleLock">
        {{ s.locked ? "解锁" : "锁定" }}
      </button>
    </div>
    <div class="strip">
      <button
        v-for="(k, i) in s.images"
        :class="{ picked: i === which }"
        @click="which = i"
      >
        <img
          loading="lazy"
          :src="k.startsWith('asset:') ? content(k, true) : src(k)"
        />R{{ i + 1 }}
      </button>
    </div>
    <div class="row wrap">
      <button :disabled="!which" @click="which--">上一版</button>
      <button :disabled="which >= s.images.length - 1" @click="which++">
        下一版
      </button>
      <small v-if="s.imageHistory?.[which]"
        >{{ s.imageHistory[which].source }} ·
        {{ new Date(s.imageHistory[which].at).toLocaleString() }}
        {{ s.imageHistory[which].model }}
        {{ s.imageHistory[which].prompt }}</small
      >
      <button class="soft" @click="compare = !compare">滑动对比</button
      ><button :disabled="readonly || locking || s.locked" @click="update()">
        设为当前画面</button
      ><button @click="save">下载</button
      ><button
        v-if="demo"
        :disabled="readonly || locking || s.locked"
        @click="update(true)"
      >
        删除修订
      </button>
    </div>
    <div v-if="compare">
      <div class="compare">
        <img :src="src(s.images[s.rev])" /><img
          :src="src(s.images[which])"
          :style="{ clipPath: 'inset(0 ' + (100 - slide) + '% 0 0)' }"
        /><i :style="{ left: slide + '%' }" />
      </div>
      <input type="range" v-model.number="slide" style="width: 100%" /><small
        >左 R{{ which + 1 }}　/　右 当前 R{{ s.rev + 1 }}</small
      >
    </div>
    <button
      class="soft"
      @click="
        store.register(s.images[which], s.title || '分镜画面');
        if (demo) notify('已保存到素材库');
      "
    >
      保存 R{{ which + 1 }} 到素材库
    </button>
  </div>
</template>
<style scoped>
.strip {
  margin: 0;
}
.strip button {
  flex-direction: column;
}
.strip img {
  width: 80px;
}
.compare {
  position: relative;
  aspect-ratio: 16/9;
  background: #eee;
}
.compare img,
.compare i {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.compare i {
  background: white;
  width: 2px;
}
</style>
