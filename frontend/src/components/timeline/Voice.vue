<script setup lang="ts">
import ShotNarration from "./ShotNarration.vue";
import { Download } from "lucide-vue-next";
import { srt } from "../../composables/timing";
import { download } from "../../storage/media";
import type { Doc } from "../../service";
const props=defineProps<{doc:Doc;index:number;locked:boolean;playing?:boolean;current?:number}>();
const emit=defineEmits<{pause:[]}>();
function subtitles(){download(new Blob(["\uFEFF",srt(props.doc.shots)],{type:"text/plain;charset=utf-8"}),"字幕.srt")}
</script>
<template><ShotNarration v-if="doc.shots[index]" :doc="doc" :shot="doc.shots[index]" :locked="locked" label="本镜旁白与字幕" @pause="emit('pause')"/><button title="下载字幕" @click="subtitles"><Download/>SRT</button></template>
