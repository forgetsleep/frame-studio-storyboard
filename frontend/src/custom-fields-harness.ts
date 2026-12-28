// 第三批自定义表单 harness（2026-12-28）：demo 构建挂载真实 ComboField + Fields，
// 验证可选可写/存我的选项/改删/新建自定义字段/说明进上下文。跑法见 tests/custom-fields-demo.mjs。
import "./style.css";
import "./workspace.css";
import { createApp, h, reactive, computed } from "vue";
import { createPinia } from "pinia";
import { Type, Mic, Video, Activity, User, Headphones, Monitor, Clock3 } from "lucide-vue-next";
import ComboField from "./components/ui/ComboField.vue";
import Fields from "./components/Fields.vue";
import { blank, documentOf } from "./service";
import { shotFieldContext } from "./api/fieldOptions";

const shot = reactive({ ...blank(), title: "海边车站", size: "中景", camera: "固定" });
const doc = reactive(documentOf("海边旅行 · 分镜", "p1", "分镜", [shot as never]));
doc.customFields = [{ id: "mood", name: "氛围" }];
(shot as { customValues: Record<string, string> }).customValues = { mood: "" };
const icons = { title: Type, voice: Mic, dialogue: Mic, camera: Video, desc: Activity, size: Video, cast: User, sound: Headphones, sub: Monitor, sec: Clock3 };
const context = computed(() => shotFieldContext(doc as never, shot as never));

createApp({
  setup: () => () =>
    h("div", { style: "max-width:980px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:18px" }, [
      h("section", { style: "background:rgba(255,255,255,.94);border:1px solid #e3e7f0;border-radius:18px;padding:18px" }, [
        h("h2", { style: "font-size:15px;margin:0 0 2px" }, "镜头 1 · 海边车站"),
        h("p", { style: "font-size:12px;color:#8a8f9c;margin:0 0 8px" }, "字段可选可写：点选预置，或直接打字写自己的表达"),
        h("label", { style: "display:block;font-size:12px;font-weight:600;color:#5b6070;margin:14px 0 6px" }, "景别"),
        h(ComboField, { fieldKey: "size", label: "景别", modelValue: shot.size, "onUpdate:modelValue": (v: string) => (shot.size = v) }),
        h("label", { style: "display:block;font-size:12px;font-weight:600;color:#5b6070;margin:14px 0 6px" }, "运镜"),
        h(ComboField, { fieldKey: "camera", label: "运镜", modelValue: shot.camera, "onUpdate:modelValue": (v: string) => (shot.camera = v) }),
        ...doc.customFields.map((f) => [
          h("label", { style: "display:block;font-size:12px;font-weight:600;color:#5b6070;margin:14px 0 6px" }, f.name + "（自定义字段）"),
          h(ComboField, {
            fieldKey: "custom:" + f.name, label: f.name,
            modelValue: shot.customValues[f.id] || "",
            "onUpdate:modelValue": (v: string) => (shot.customValues[f.id] = v),
          }),
        ]).flat(),
        h("div", { style: "margin-top:18px;background:#f4f7ff;border:1px solid #dbe5fb;border-radius:14px;padding:12px 14px;font-size:13px" }, [
          h("b", { style: "color:#315bdb" }, "绘镜助手读到的"),
          h("div", { class: "aiContext", style: "margin-top:6px;color:#3c4152;background:#fff;border-radius:9px;padding:8px 10px;font-size:13px" }, context.value || "（还没填字段）"),
        ]),
      ]),
      h(Fields, { doc: doc as never, icons }),
    ]),
}).use(createPinia()).mount("#app");
