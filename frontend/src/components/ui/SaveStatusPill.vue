<script setup lang="ts">
/**
 * 服务器保存状态胶囊（2026-12-28 Julian：状态散落多处、样式未适配，统一一处）。
 * 编辑页顶栏 / 聚焦顶栏（编辑器+动态分镜，时间轴不再重复）/ 脚本顶栏 / 首页顶栏
 * 共用本组件；同一屏只渲染一处，文案只在这里出现。
 * 2026-12-28 Julian 纠正：首页不再只在异常时出现，保存中/已保存/失败三态固定常显，
 * 本组件无隐藏开关，挂载即常显（首页顶栏固定位，滚动不消失）。
 * Google 六技能逐项：
 * 1) gemini-frontend-design：层级收敛为一个状态胶囊，保存中/已保存/失败三态一眼可辨，
 *    不再与镜头信息、播放条挤在一起重复播报。
 * 2) DESIGN.md ds token：状态色写死（绿 #14663c / 橙 #8a4d0f·点 #d97b2f / 红 #9b2c1f），
 *    字号 12px、字重 650、重试按钮 12px，不继承标题字号（防巨大字/黑块）。
 * 3) Atmospheric Glass 浅色玻璃：rgba 白底 + backdrop-filter blur(14px) saturate(1.4)，
 *    状态色只作浅色晕染，文字对比度量测 ≥4.5。
 * 4) modern-web-guidance：role=status + aria-live=polite 播报，长失败文案省略号截断、
 *    title/aria-label 保留全文；保存中橙点呼吸动画，prefers-reduced-motion 关闭。
 * 5) a11y：图标/圆点 aria-hidden 不靠颜色单独传达（文案齐全），重试按钮焦点环
 *    #315bdb、颜色背景逐个写死（白底红字，防全局 button 规则压成黑块白字不可见）。
 * 6) Learn Responsive Design：max-width min(420px,62vw) 钳制，390px 窄屏不溢出、
 *    不把顶栏其他控件推出屏幕。
 * 真实状态：直接读 api/workspace 的 status/pending/failed/conflict 与 demo，
 * 文案沿用 useSaveLabel 单一来源；失败重试走 store.saveNow() 真实保存，
 * 冲突态不给重试（重试不能解冲突，冲突处理在 App 冲突弹窗）。
 */
import { computed } from "vue";
import { Check } from "lucide-vue-next";
import { demo } from "../../api/client";
import { pending, failed, conflict } from "../../api/workspace";
import { useSaveLabel } from "../../composables/useSaveLabel";
import { useStudio } from "../../store";

const store = useStudio();
const label = useSaveLabel();
const state = computed(() =>
  demo ? "demo" : failed.value ? "failed" : pending.value ? "pending" : "saved",
);
</script>
<template>
  <span
    class="savePill"
    :class="state"
    role="status"
    aria-live="polite"
    :aria-label="label"
    :title="label"
  >
    <Check v-if="state === 'saved'" class="savePillIcon" :size="13" aria-hidden="true" />
    <span v-else class="savePillDot" aria-hidden="true" />
    <span class="savePillText">{{ label }}</span>
    <button
      v-if="state === 'failed' && !conflict"
      type="button"
      class="savePillRetry"
      title="重新保存"
      @click="void store.saveNow().catch(() => {})"
    >
      重试
    </button>
  </span>
</template>
<style scoped>
.savePill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: min(420px, 62vw);
  min-height: 28px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid rgba(20, 102, 60, 0.28);
  background: rgba(232, 247, 238, 0.82);
  -webkit-backdrop-filter: blur(14px) saturate(1.4);
  backdrop-filter: blur(14px) saturate(1.4);
  box-shadow: 0 1px 4px rgba(36, 36, 35, 0.06);
  color: #14663c;
  font-size: 12px;
  font-weight: 650;
  line-height: 1.4;
  white-space: nowrap;
  flex: none;
}
.savePill.pending {
  color: #8a4d0f;
  background: rgba(253, 243, 224, 0.88);
  border-color: rgba(138, 77, 15, 0.3);
}
.savePill.failed {
  color: #9b2c1f;
  background: rgba(255, 241, 235, 0.92);
  border-color: rgba(155, 44, 31, 0.34);
}
.savePill.demo {
  color: #5f5f58;
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(95, 95, 88, 0.28);
}
.savePillIcon {
  flex: none;
  color: #14663c;
}
.savePillDot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #5f5f58;
}
.savePill.pending .savePillDot {
  background: #d97b2f;
  animation: savePillBreath 1.6s ease-in-out infinite;
}
.savePill.failed .savePillDot {
  background: #c0392b;
}
@keyframes savePillBreath {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.78);
  }
}
.savePillText {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: inherit;
  font-size: 12px;
  line-height: 1.4;
}
.savePillRetry {
  flex: none;
  min-height: 24px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid rgba(155, 44, 31, 0.4);
  background: #ffffff;
  color: #9b2c1f;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.4;
  cursor: pointer;
}
.savePillRetry:hover {
  background: #fff1eb;
  color: #9b2c1f;
}
.savePillRetry:focus-visible {
  outline: 2px solid #315bdb;
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .savePill.pending .savePillDot {
    animation: none;
  }
}
</style>
