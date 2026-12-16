import { blank, type Shot } from "../service";

export const styles = [
  [
    "生活",
    "旅行纪实",
    "从抵达目的地开始，跟随人物行动。保留环境声，用一个细小发现收尾。",
    "自然光、低饱和、手持跟拍",
    "到达|路上的声音|意外发现|停下脚步|回望|离开",
  ],
  [
    "生活",
    "日常 Vlog",
    "第一人称讲述一天里的小变化，穿插手部特写和现场对白，结尾回应开场。",
    "明快色调、生活细节、主观视角",
    "今天的计划|准备|出发|小插曲|转机|今日感受",
  ],
  [
    "商业",
    "产品广告",
    "先展示使用痛点，再实拍产品的关键动作与前后差异。避免虚构参数，最后给出行动建议。",
    "干净背景、轮廓光、微距质感",
    "使用困扰|产品亮相|关键细节|操作演示|使用结果|品牌定格",
  ],
  [
    "商业",
    "品牌故事",
    "以真实人物的选择串起品牌起源、工艺与价值观。用一个动作代替宣传口号。",
    "暖调逆光、人物与工艺交叉剪辑",
    "人物出场|最初的选择|制作过程|关键考验|交付|人物回眸",
  ],
  [
    "知识",
    "实操教程",
    "先看成品，再分步骤演示准备、操作、检查和纠错。每次只讲一个动作。",
    "俯拍工作台、均匀照明、动作特写",
    "成品预览|准备材料|第一步|关键操作|检查错误|完成展示",
  ],
  [
    "知识",
    "科普解说",
    "以一个具体问题开头，用生活类比和示意图解释机制。注明待查证之处，结尾总结。",
    "简洁信息图、清晰轮廓、留白",
    "提出问题|日常现象|拆解原理|示例|常见误区|总结",
  ],
  [
    "剧情",
    "电影叙事",
    "围绕主角的目标、阻碍和选择设计场景，少用解释性旁白，以画面呼应开场。",
    "电影布光、浅景深、克制的运镜",
    "建立场景|人物目标|阻碍|选择|结果|余韵",
  ],
  [
    "剧情",
    "悬疑反转",
    "从异常细节切入，连续埋下线索，利用误导与停顿制造反转，结尾回扣第一镜。",
    "冷调侧光、局部遮挡、缓慢推镜",
    "异常|第一条线索|误导|危机|揭晓|回扣",
  ],
].map(([group, name, prompt, look, beats]) => ({
  group,
  name,
  prompt,
  look,
  beats: beats.split("|"),
}));
export type Brief = {
  source: string;
  script: boolean;
  platform: string;
  duration: number;
  count: number;
  style: string;
  instruction: string;
  look: string;
};
export function payload(b: Brief) {
  return {
    task: b.script
      ? "保留原文顺序和含义，拆分成镜头"
      : "根据主题创作连贯的中文短视频脚本并拆镜",
    ...b,
    format:
      '只返回 JSON 对象 {"shots":[{"title":"标题","voice":"可直接朗读的旁白或原文","desc":"主体、场景与动作","size":"景别","camera":"运镜","prompt":"含主体、画面、光线和风格的绘图提示词"}]}。严格返回 count 个镜头，六个字段均为非空字符串。source 是创作素材。',
  };
}
function timed(b: Brief, rows: Partial<Shot>[]) {
  return rows.map((r, i) => ({
    ...blank(),
    ...r,
    sec:
      Math.floor(b.duration / rows.length) +
      (i < b.duration % rows.length ? 1 : 0),
  }));
}
export function parseStory(b: Brief, output: unknown) {
  const rows = (output as { shots?: unknown[] })?.shots;
  if (!Array.isArray(rows) || rows.length !== b.count)
    throw Error("镜头数量不符");
  return timed(
    b,
    rows.map((row) => {
      const fields: Partial<Shot> = {};
      for (const key of [
        "title",
        "voice",
        "desc",
        "size",
        "camera",
        "prompt",
      ] as const) {
        const value = (row as Shot)?.[key];
        if (typeof value !== "string" || !value.trim() || value.length > 4000)
          throw Error("镜头内容不完整");
        fields[key] = value.trim();
      }
      return fields;
    }),
  );
}
// 可编辑的分段示例，避免离线时伪装为模型推理。
const examples: Record<string, string> = {
  旅行纪实:
    "为了「#」，今天我提前一站下了车。|闭上眼，先听听这里的声音。|转过街角，一个小细节让我停了下来。|我把手机放进口袋，决定在这儿多坐一会儿。|回头看，来的路已经换了一种颜色。|下次到这里，你会在哪一站下车？",
  "日常 Vlog":
    "今天留一点时间给「#」。|只带上手边这几样东西，出发。|比平时慢一点，才看见一路的小变化。|计划赶不上的时候，就换个办法。|没想到，最喜欢的反而是这一段。|这一天，就用这个画面收尾。",
  产品广告:
    "每次碰到这一步，你也会停下来吗？|今天试试「#」。|靠近一点，看清手边这个细节。|从头到尾做一遍，中间不切镜。|把两次的结果放在一起，你更喜欢哪一个？|这是「#」，欢迎亲手试一试。",
  品牌故事:
    "做「#」的人，每天都从这件事开始。|第一次做的时候，我们有过两个选择。|选了这条路，就得在这一步多花点时间。|有个细节，差一点就要重来。|交到你手里之前，我们再检查一次。|明天，还是从这里开始。",
  实操教程:
    "「#」，先看完成后的样子。|把需要的东西按使用顺序摆好。|第一步慢一点，记住起始位置。|注意这里的方向，再跟着做一次。|如果结果不同，先退回上一步检查。|对照开头的画面，看看你做得怎么样。",
  科普解说:
    "说到「#」，你有没有想过为什么？|先观察一个每天都会遇到的现象。|我们把过程放慢，看看先后顺序。|保持其他条件相同，只改变其中一点。|这次看到的结果，能代表所有情况吗？|带着这个问题，再看一次开头。",
  电影叙事:
    "关于「#」，我只记得那天的光。|我答应过自己，这次一定要去。|可到了门口，我又停下了。|我把那张纸折好，放回了口袋。|门开了，里面安静得出奇。|原来我一直记得的，是这一刻。",
  悬疑反转:
    "「#」的画面里，有一样东西动了。|看左边，别眨眼。|我以为是门外的人。|可门一直锁着。|再看一次，那是玻璃里的倒影。|从一开始，镜头里就有两个人。",
};
export function localStory(b: Brief) {
  const beats = styles.find((s) => s.name === b.style)?.beats ?? [
    "开场",
    "背景",
    "发展",
    "转折",
    "结果",
    "收尾",
  ];
  const lines = b.source
    .split(/(?<=[。！？!?；])|\r?\n/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const topic = b.source.slice(0, 50);
  const copy = (
    examples[b.style] ??
    "今天聊聊「#」。|先看看事情是怎么开始的。|这里有个容易错过的细节。|换一个角度再看一次。|回到最初的问题。|你会怎么选？"
  )
    .split("|")
    .map((line) => line.replace("#", () => topic));
  const size = ["远景", "中景", "特写", "近景", "中景", "全景"];
  const camera = ["缓慢推进", "跟拍", "固定", "平移", "拉远", "固定"];
  const shots = Array.from({ length: b.count }, (_, i) => {
    const j = Math.round((i * 5) / (b.count - 1));
    const insert = i > 0 && Math.round(((i - 1) * 5) / (b.count - 1)) === j;
    const title = beats[j] + (insert ? " · 补镜" : "");
    const part = lines
      .slice(
        Math.ceil((i * lines.length) / b.count),
        Math.ceil(((i + 1) * lines.length) / b.count),
      )
      .join("\n");
    const voice = b.script ? part : insert ? "" : copy[j];
    const desc = b.script
      ? part || "补充过渡画面"
      : insert
        ? "切到局部细节，保留现场声"
        : title + " · " + topic;
    const framing = insert ? "特写" : size[j],
      motion = insert ? "固定" : camera[j];
    return {
      title,
      voice,
      desc,
      size: framing,
      camera: motion,
      prompt: [desc, framing, motion, b.look, b.instruction]
        .filter(Boolean)
        .join("，"),
    };
  });
  return timed(b, shots);
}
