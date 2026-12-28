<script setup lang="ts">
// ScriptSync 原型 harness（2026-12-28，待 Julian 验收）：
// 模拟脚本页顶栏单入口 + 纸面正文，联动面板为真实 ScriptSync 组件与逻辑。
import { computed } from "vue";
import ScriptSync from "./components/ScriptSync.vue";
import { useStudio } from "./store";
const store = useStudio();
const doc = computed(() => store.d.docs.find((d) => d.type === "脚本")!);
const board = computed(() => store.d.docs.find((d) => d.type === "分镜"));
</script>
<template>
  <main class="page">
    <header>
      <div class="grow">
        <small>海边来信 / 脚本</small>
        <h1>{{ doc.name }}</h1>
      </div>
      <ScriptSync :key="doc.id" :doc="doc" />
      <button class="plain">绘镜助手</button>
      <button class="black">转为分镜</button>
    </header>
    <p class="note">
      原型待验收：入口只留脚本页这一处。脚本已改第 2 段旁白与第 4 段画面，
      第 3 镜旁白被手动改过——点「脚本联动」逐项选跟随 / 回写 / 保留。
    </p>
    <section class="paper">
      <div>
        <h2>画面</h2>
        <p v-for="(line, i) in doc.visual.split('\n')" :key="i">{{ line }}</p>
      </div>
      <div>
        <h2>声音</h2>
        <p v-for="(line, i) in doc.body.split('\n')" :key="i">{{ line }}</p>
      </div>
    </section>
    <p class="note" v-if="board">
      关联分镜：{{ board.name }} · {{ board.shots.length }} 镜 ·
      {{ board.syncState ? "已建立联动基线" : "未建立联动基线" }}
    </p>
  </main>
</template>
<style scoped>
.page {
  max-width: 1060px;
  margin: 0 auto;
  padding: 20px;
  color: #242423;
  font-size: 13px;
}
header {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.grow {
  flex: 1;
  min-width: 200px;
}
small {
  font-size: 13px;
  color: #5f625c;
}
h1 {
  margin: 2px 0 0;
  font-size: 17px;
  letter-spacing: -0.01em;
}
button {
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.8);
  color: #3d3f3c;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.black {
  border: 0;
  background: #242423;
  color: #fff;
}
.note {
  color: #5f625c;
  font-size: 13px;
  line-height: 1.6;
}
.paper {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 28px;
  padding: 26px 30px;
  border: 1px solid rgba(255, 255, 255, 0.7);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  box-shadow: 0 18px 48px rgba(36, 36, 35, 0.1);
}
.paper h2 {
  margin: 0 0 12px;
  font-size: 13px;
  color: #5f625c;
}
.paper p {
  margin: 0 0 14px;
  font-size: 15px;
  line-height: 1.75;
}
</style>
