import type { Shot } from "../service";
import { styles, localStory, type Brief } from "./storyStarter";
export function recommend(topic: string) {
  return styles[
    /咖啡|广告|产品|开箱|种草/.test(topic)
      ? 2
      : /旅|出发|海边|车站|城市/.test(topic)
        ? 0
        : /教程|教你|如何|制作/.test(topic)
          ? 4
          : /为什么|科普/.test(topic)
            ? 5
            : /悬疑|反转/.test(topic)
              ? 7
              : /故事|短剧/.test(topic)
                ? 6
                : 1
  ];
}
export function guide(r: Shot) {
  if (/车窗框住/.test(r.desc))
    return "把手机贴近窗户，避开玻璃反光。让窗外的景物自己移动。";
  if (/架好手机|拍自己/.test(r.desc))
    return "先用背包标好站位，确认人能完整入画。按下录制再走过去，前后多录两秒。";
  const framing = /特写|微距/.test(r.size)
    ? "靠近细节，让它占满画面"
    : /近景/.test(r.size)
      ? "只拍手边的动作或人物表情"
      : /中景/.test(r.size)
        ? "退到能拍到人物上半身和双手的位置"
        : "退后几步，把周围环境一起拍进去";
  const motion = /跟/.test(r.camera)
    ? "独自拍时，把手机靠稳，再从画面一侧走到另一侧"
    : /推/.test(r.camera)
      ? "双手拿稳手机，慢慢向前靠近"
      : /移|摇/.test(r.camera)
        ? "双脚站稳，慢慢从左扫到右"
        : /拉/.test(r.camera)
          ? "从细节开始，缓慢拉远"
          : "把手机靠稳，拍摄时不要移动";
  return framing + "。" + motion + "。";
}
const trips = [
  [
    "第一站",
    "把手机靠在背包上，拍自己走进清晨的车站。",
    "今天，一个人去看看陌生的地方。",
  ],
  [
    "上车",
    "坐在窗边，让车窗框住刚刚经过的站台。",
    "买了张靠窗的票，没给自己排满行程。",
  ],
  [
    "沿途",
    "对准手里的车票，等窗外的光扫过纸面。",
    "这一小段路，只听车轮的声音。",
  ],
  [
    "停一会",
    "把杯子放到窗边，让阳光落在杯沿。",
    "路过一家小店，我决定坐一会儿。",
  ],
  [
    "慢下来",
    "在长椅旁架好手机，拍自己坐下看远处的背影。",
    "以前总赶着去下一站，今天不赶了。",
  ],
  [
    "天色渐晚",
    "等太阳快落下时，拍下自己走出画面的背影。",
    "回去的路上，风也慢了下来。",
  ],
];
const product = [
  "拍使用前的桌面，把遇到的麻烦放在画面中央。",
  "从侧面把产品放进画面，正面朝向镜头。",
  "把镜头靠近产品，拍手指触碰关键细节。",
  "固定手机，完整演示一次操作，中途不要切断。",
  "回到开头的位置，展示使用前后的变化。",
  "收掉杂物，把产品放在窗边停留三秒。",
];
const everyday = [
  "拍一眼周围环境，再让主角走入画面。",
  "把要用的东西依次放到桌面。",
  "只拍双手开始操作的瞬间。",
  "换到侧面，把关键动作完整拍下来。",
  "拍下完成后的结果或自己的反应。",
  "回到第一镜的位置，把变化拍给观众看。",
];
export function outline(b: Brief) {
  const rows = localStory(b);
  const travel =
    b.style === "旅行纪实" && /独自|一个人|旅行|车站/.test(b.source);
  rows.forEach((r, i) => {
    const j = Math.round((i * 5) / (rows.length - 1));
    if (!b.script) {
      if (travel) {
        [r.title, r.desc, r.voice] = trips[j];
      } else r.desc = (b.style === "产品广告" ? product : everyday)[j];
    }
    if (
      !b.script &&
      (travel || b.style === "产品广告" || /固定手机|架好|拍自己/.test(r.desc))
    )
      r.camera = "固定";
    r.prompt = [
      b.source.slice(0, 120),
      r.desc,
      r.size,
      r.camera,
      b.look,
      b.instruction,
    ].join("，");
  });
  return rows;
}
// Normalized 16:9 composition boards. The scale shows how much of a subject fits the shot.
export function sketch(i: number, shot: Shot, style: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const c = canvas.getContext("2d")!;
  const dusk = i % 6 === 5;
  const sky = c.createLinearGradient(0, 0, 0, 540);
  sky.addColorStop(0, dusk ? "#e88d71" : "#82baca");
  sky.addColorStop(1, "#fff2ce");
  c.fillStyle = sky;
  c.fillRect(0, 0, 960, 540);
  function rect(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function disk(x: number, y: number, r: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  function poly(color: string, ...points: number[]) {
    c.beginPath();
    for (let k = 0; k < points.length; k += 2)
      c.lineTo(points[k], points[k + 1]);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  const ink = "#193340",
    sand = "#f9edcf",
    orange = "#da693c";
  disk(dusk ? 710 : 230, dusk ? 288 : 136, 73, "#fff5d2");
  for (let k = 0; k < 2; k++) {
    c.beginPath();
    c.moveTo(0, 420);
    for (let x = 0; x <= 960; x += 8)
      c.lineTo(
        x,
        242 + k * 67 + Math.sin(x / 82 + i + k) * 43 + Math.sin(x / 23) * 5,
      );
    c.lineTo(960, 420);
    c.fillStyle = k ? "#398381" : "#669ca2";
    c.fill();
  }
  rect(0, 350, 960, 190, dusk ? "#9f7063" : "#76aeb1");
  for (let x = 0; x < 42; x++)
    rect(
      (x * 197) % 930,
      360 + ((x * 33) % 165),
      12 + (x % 8) * 5,
      3,
      "#fff1ce77",
    );
  if (i % 6 === 1 || i % 6 === 3) {
    rect(0, 0, 960, 42, ink);
    rect(0, 390, 960, 150, "#9d6140");
    rect(0, 0, 56, 415, ink);
    rect(895, 0, 65, 420, ink);
    rect(288, 0, 22, 408, ink);
    rect(0, 389, 960, 22, ink);
  }
  if (i % 6 === 0) {
    rect(0, 423, 960, 117, "#ceb79a");
    rect(0, 441, 960, 9, sand);
    poly(ink, 0, 0, 640, 0, 0, 122);
    rect(93, 92, 19, 340, ink);
  }
  const object = /产品|教程|科普/.test(style);
  const scale = /特写/.test(shot.size)
    ? 2
    : /近景/.test(shot.size)
      ? 1.5
      : /中景/.test(shot.size)
        ? 1.16
        : 0.64;
  c.save();
  c.translate([630, 560, 470, 527, 321, 342][i % 6], object ? 398 : 425);
  c.scale(scale, scale);
  if (object || i % 6 === 3) {
    rect(-400, -2, 800, 220, "#b77c52");
    disk(79, -87, 49, ink);
    disk(79, -87, 32, "#b77c52");
    rect(-90, -158, 180, 156, sand);
    rect(-90, -111, 180, 58, orange);
    rect(-96, -174, 192, 23, ink);
  } else if (i % 6 === 2) {
    c.rotate(-0.23);
    rect(-159, -149, 309, 147, sand);
    rect(-159, -149, 309, 29, orange);
    for (let j = 0; j < 4; j++)
      rect(-140, -100 + j * 18, 114 + (j % 2) * 40, 7, ink);
    for (let j = 0; j < 12; j++) rect(68 + j * 5, -96, 2 + (j % 2), 68, ink);
    poly(
      "#c48763",
      -200,
      60,
      -180,
      -47,
      -127,
      -85,
      -110,
      -70,
      -134,
      -25,
      -81,
      0,
      -98,
      85,
    );
  } else {
    rect(-50, -161, 40, 210, ink);
    rect(12, -161, 40, 210, ink);
    disk(0, -291, 64, ink);
    rect(-59, -317, 116, 100, ink);
    poly(
      orange,
      -65,
      -231,
      55,
      -231,
      104,
      -60,
      65,
      -48,
      55,
      -110,
      60,
      -57,
      -60,
      -57,
      -53,
      -129,
      -74,
      -65,
      -105,
      -80,
    );
    rect(-51, -212, 102, 130, "#234858");
    rect(-39, -159, 78, 63, "#336174");
    rect(-32, -150, 64, 5, sand);
    disk(0, -335, 63, "#edb248");
    rect(-93, -332, 186, 20, "#edb248");
  }
  c.restore();
  if (i % 6 === 4 && !object) {
    rect(127, 378, 390, 53, "#895133");
    rect(128, 443, 390, 22, ink);
    rect(145, 450, 14, 90, ink);
    rect(488, 450, 14, 90, ink);
  }
  return canvas.toDataURL("image/png");
}

// Only auto-select an installed local text model. Do not choose remote/cloud tags.
export async function localModel(signal: AbortSignal, preferred: string) {
  try {
    const response = await fetch("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(1800)]),
    });
    if (!response.ok) return "";
    const names: string[] = (await response.json()).models
      .map((m: { name: string }) => m.name)
      .filter(
        (n: string) =>
          typeof n === "string" &&
          !/cloud|embed|vision|clip|rerank/i.test(n) &&
          /^(qwen|gemma|llama|mistral|deepseek|phi)/i.test(n),
      );
    return names.includes(preferred) ? preferred : names[0] || "";
  } catch {
    return "";
  }
}
