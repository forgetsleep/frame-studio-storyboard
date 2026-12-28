// ScriptSync 原型验收 harness（2026-12-28）：demo 构建挂载真实 ScriptSync，
// 种子为「脚本已改 2 处 + 镜头手动改 1 处」的联动场景；不连真实后端。
// 复跑：VITE_DATA_MODE=demo npx vite build --config vite.script-sync.config.mjs
//       --outDir dist-script-sync && node tests/script-sync-harness.mjs
import "./style.css";
import { createApp } from "vue";
import { createPinia } from "pinia";
import Harness from "./ScriptSyncHarness.vue";
import { blank, documentOf, project } from "./service";
import { attachScriptBaseline, assignRestoredDoc } from "./services/scriptSync";
import { useStudio } from "./store";

const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const SCRIPT_ID = "11111111-1111-4111-8111-111111111111";
const BOARD_ID = "33333333-3333-4333-8333-333333333333";
const voice = [
  "清晨，少女推开临海小屋的木门。",
  "她沿礁石走向灯塔，手里攥着未寄出的信。",
  "海鸥掠过海面，汽笛在远处响起。",
  "夕阳沉入海面，她把信折成纸船。",
];
const visual = [
  "木门推开，海风卷起窗帘。",
  "少女沿礁石行走，灯塔在前方。",
  "海鸥掠过蓝色海面。",
  "纸船放进潮水，夕阳金光。",
];
const titles = ["临海小屋", "走向灯塔", "海鸥与汽笛", "纸船"];
const casts = ["小满", "小满", "海鸥", "小满"];

const proj = { ...project("海边来信"), id: PROJECT_ID, leaderId: "me", creatorId: "me" };
const script = {
  ...documentOf("海边来信 · 脚本", PROJECT_ID, "脚本"),
  id: SCRIPT_ID,
  dual: true,
  body: voice.join("\n"),
  visual: visual.join("\n"),
};
const board = {
  ...documentOf(
    "海边来信 · 分镜",
    PROJECT_ID,
    "分镜",
    voice.map((v, i) => ({
      ...blank(),
      title: titles[i],
      voice: v,
      desc: visual[i],
      cast: casts[i],
    })),
  ),
  id: BOARD_ID,
};
attachScriptBaseline(script, board);
// 建分镜之后：脚本改第 2 段旁白、第 4 段画面；第 3 镜旁白被手动改过。
script.body = voice
  .map((v, i) => (i === 1 ? "她沿礁石跑向灯塔，信封被海风吹得猎猎作响。" : v))
  .join("\n");
script.visual = visual
  .map((v, i) => (i === 3 ? "纸船漂向远方，夕阳把海面染成金色。" : v))
  .join("\n");
board.shots[2].voice = "海鸥陪她飞了一站，汽笛声越来越近。";

localStorage.setItem(
  "huijing2",
  JSON.stringify({
    projects: [proj],
    docs: [script, board],
    assets: [],
    scenes: {},
    sources: {},
    catalog: {},
    folders: [],
    members: [],
    logs: [],
    welcome: false,
    view: 0,
    sort: 0,
  }),
);
const app = createApp(Harness).use(createPinia());
app.mount("#app");
// 验收钩子：模拟恢复旧快照（无 syncState/sourceScript*），验证不残留。
(window as unknown as { __restoreLegacy: () => void }).__restoreLegacy = () => {
  const store = useStudio();
  const b = store.d.docs.find((d) => d.id === BOARD_ID)!;
  const legacy = JSON.parse(JSON.stringify(b));
  delete legacy.syncState;
  delete legacy.sourceScriptId;
  delete legacy.sourceScriptHash;
  delete legacy.sourceShotHash;
  legacy.version = b.version + 1;
  assignRestoredDoc(b, legacy);
  store.touch(b, "恢复旧快照");
};
