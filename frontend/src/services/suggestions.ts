import type { Doc } from "../service";
export const actions = [
  "创作方案",
  "生成脚本",
  "拆分分镜",
  "优化旁白",
  "画面描述",
  "推荐景别",
  "推荐运镜",
  "音效与音乐",
  "调整节奏",
  "统一提示词",
];
export type Field =
  | "body"
  | "voice"
  | "desc"
  | "size"
  | "camera"
  | "sound"
  | "sec"
  | "prompt"
  | "plan"
  | "script"
  | "split";
export type Change = {
  doc: string;
  shot: string;
  field: Field;
  before: string;
  after: string;
  checked: boolean;
  label: string;
};
export function candidates(
  doc: Doc,
  ids: string[],
  task: number,
  input: string,
  round: number,
): Change[] {
  const changes: Change[] = [];
  function add(
    field: Field,
    before: string | number,
    after: string,
    shot = "",
    label = "",
  ) {
    changes.push({
      doc: doc.id,
      shot,
      field,
      before: String(before),
      after,
      checked: true,
      label: doc.name + " " + label,
    });
  }
  const source =
    doc.body ||
    doc.shots
      .filter((s) => !ids.length || ids.includes(s.id))
      .map((s) => s.voice || s.desc || s.title)
      .join("\n");
  const idea = input || doc.name;
  const opening = round % 2 ? "你有没有想过，" : "先看这一刻：";
  if (task === 0)
    add(
      "plan",
      "",
      idea +
        "\n开场：" +
        opening +
        doc.name +
        "\n展开：" +
        (source || idea) +
        "\n收束：用开场画面呼应主题。",
    );
  else if (task === 1 || (doc.type === "脚本" && task !== 2)) {
    const text = (source || idea).split(/[。！？\n]+/).filter(Boolean);
    const script = [
      opening + text[0] + "？",
      ...text.slice(1),
      /小红书/.test(input)
        ? "收藏起来，下次一起试试。"
        : "这就是" + doc.name + "。",
    ].join("\n");
    add(doc.type === "脚本" ? "body" : "script", doc.body, script);
  } else if (task === 2) {
    for (const line of (source || idea).split(/[。！？\n]+/).filter(Boolean))
      add("split", "", line);
  } else {
    const shots = doc.shots.filter((s) => !ids.length || ids.includes(s.id));
    const secs = Number(input.match(/([\d.]+)\s*秒/)?.[1]) || 30;
    const total = shots.reduce((a, s) => a + s.sec, 0);
    let time = 0,
      assigned = 0;
    shots.forEach((s, i) => {
      const label = "镜头 " + (doc.shots.indexOf(s) + 1);
      const value = s.desc || s.title || s.voice || idea;
      const size =
        input.match(/极远景|大特写|远景|全景|中景|近景|特写/)?.[0] ||
        ["远景", "中景", "特写"][(i + round) % 3];
      const motion = /航拍/.test(input)
        ? "航拍推进"
        : ["推镜", "跟拍", "环绕"][(i + round) % 3];
      time += s.sec;
      const duration = Math.round((100 * secs * time) / total) - assigned;
      assigned += duration;
      const rec: [Field, string | number, string][] = [
        [
          "voice",
          s.voice,
          (/小红书/.test(input) ? "分享给你，" : opening) +
            (s.voice || value).replace(/[。！]$/, "") +
            "！",
        ],
        [
          "desc",
          s.desc,
          value +
            (/动作/.test(input)
              ? "，人物抬头，向前迈出一步。"
              : "，前景掠过，焦点落在主体。"),
        ],
        ["size", s.size, size],
        ["camera", s.camera, motion],
        [
          "sound",
          s.sound,
          round % 2
            ? "环境声渐入，配轻快木吉他"
            : "现场底噪与脚步声，铺入轻柔钢琴",
        ],
        ["sec", s.sec, String(Math.max(0.1, Math.min(3600, duration / 100)))],
        [
          "prompt",
          s.prompt,
          [
            input || "统一电影感，自然侧光",
            value,
            s.size || size,
            s.camera,
          ].join("，"),
        ],
      ];
      for (const [field, before, after] of [
        rec[task - 3],
        ...(/航拍/.test(input) && task === 5 ? [rec[3]] : []),
      ])
        add(field, before, after, s.id, label);
    });
  }
  return changes;
}
