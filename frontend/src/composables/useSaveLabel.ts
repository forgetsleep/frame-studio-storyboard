import { computed } from "vue";
import { demo } from "../api/client";
import { status, failed, pending } from "../api/workspace";

/** 统一保存状态文案：分镜、脚本、时间轴共用，避免三处逻辑漂移。 */
export function useSaveLabel() {
  return computed(() =>
    demo
      ? "本地演示模式"
      : failed.value
        ? status.value || "未保存"
        : pending.value
          ? status.value || "等待保存"
          : status.value || "已保存",
  );
}
