<script setup lang="ts">
import { ref } from "vue";
import { Download, Upload, X } from "lucide-vue-next";
import { useRouter } from "vue-router";
import { useStudio } from "../store";
import { type Doc } from "../service";
import { collect, bundle, restore } from "../services/backup";
import { sourceScript } from "../services/directions";
import { storyboard, pictures, csv } from "../services/export";
import { download, notify } from "../storage/media";
const emit = defineEmits<{ movie: [] }>();
const { doc, parent, video } = defineProps<{
  doc?: Doc;
  parent?: string;
  video?: boolean;
}>();
const store = useStudio(),
  router = useRouter(),
  busy = ref(false),
  dialog = ref<HTMLDialogElement>();
const formats = [
  "项目备份包",
  "项目 JSON",
  "PDF 分镜脚本",
  "CSV 镜头清单",
  "当前图片",
  "全部图片 ZIP",
];
async function transfer(i: number, file?: File) {
  busy.value = true;
  try {
    if (file) {
      const key = await restore(
        new Uint8Array(await file.arrayBuffer()),
        store.d,
      );
      await router.push("/project/" + key);
      notify("已作为新项目导入");
    } else {
      const p = store.d.projects.find((p) => p.id === (doc?.parent || parent))!;
      if (i < 2) {
        const pack = await collect(store.d, p.id);
        download(
          i ? new Blob([JSON.stringify(pack, null, 2)]) : await bundle(pack),
          p.name + (i ? ".json" : ".frame.zip"),
        );
      } else if (doc) {
        if (i === 2) await storyboard(doc, p.name);
        if (i === 3)
          download(
            new Blob([csv(doc, sourceScript(doc, store.d.docs))], { type: "text/csv" }),
            doc.name + ".csv",
          );
        if (i > 3) await pictures(doc, i === 5);
      }
      notify("已生成导出文件");
    }
    dialog.value?.close();
  } catch (e) {
    notify("操作失败，请检查文件与存储空间。" + (e as Error).message);
    dialog.value?.close();
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <button title="导出与恢复" @click="dialog?.showModal()"><Download /></button>
  <Teleport to="body"
    ><dialog ref="dialog" class="transfer" @keydown.stop>
      <div class="stack">
        <div class="row">
          <strong class="grow">导出与恢复</strong
          ><button @click="dialog?.close()"><X /></button>
        </div>
        <button
          v-if="video"
          class="black"
          :disabled="busy"
          @click="
            dialog?.close();
            emit('movie');
          "
        >
          <Download />导出动态分镜视频
        </button>
        <small v-if="busy">正在处理…</small>
        <button
          v-if="doc || parent"
          v-for="(t, i) in formats.slice(0, doc?.type === '分镜' ? 6 : 2)"
          class="soft"
          :disabled="busy"
          @click="transfer(i)"
        >
          {{ t }}
        </button>
        <label class="upload black"
          ><Upload />导入项目备份包<input
            type="file"
            accept=".zip"
            :disabled="busy"
            @change="
              ($event.target as HTMLInputElement).files?.length &&
                transfer(-1, ($event.target as HTMLInputElement).files![0]);
              ($event.target as HTMLInputElement).value = '';
            "
        /></label>
        <small>备份包包含项目文档、历史和引用素材。导入时创建独立副本。</small>
      </div>
    </dialog></Teleport
  >
</template>
<style scoped>
.transfer {
  border: 0;
  border-radius: 12px;
  width: min(360px, 95vw);
  padding: 22px;
}
.transfer::backdrop {
  background: #16172055;
}
.transfer .upload {
  width: 100%;
}
</style>
