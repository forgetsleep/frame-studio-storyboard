import { blank, project } from "../src/service.ts";
export const themes = [
  [
    "在城市边缘露营",
    "和朋友骑车到河畔露营，拍一支 30 秒的治愈系短片，从午后拍到入夜。",
    [0, 1, 2, 3, 4, 5],
    ["河岸初见", "收拾行装", "沿河骑行", "搭起帐篷", "水声渐起", "入夜时分"],
    [
      "树影摇曳，河畔的帐篷与远处的城市天际线同框。",
      "双手扣紧背包的搭扣，金属水壶轻轻碰响。",
      "三位好友沿河堤骑行，阳光穿过树叶落在肩上。",
      "三人合力撑起帐篷，相视一笑。",
      "壶嘴升起白雾，炉火在微风里轻晃。",
      "灯火在河面铺开，三人围坐，笑声渐远。",
    ],
  ],
  [
    "一杯冰拿铁",
    "用近景和环境音记录一杯冰拿铁的诞生。",
    [7, 8, 9, 10, 11, 6],
    ["烘焙香气", "萃取", "落冰", "牛奶", "交融", "窗边"],
    [
      "晨光照亮桌面的咖啡豆。",
      "浓缩咖啡滴落杯底。",
      "冰块撞响透明杯壁。",
      "鲜奶沿着冰块淌下。",
      "深棕与乳白交织出旋涡。",
      "镜头退到窗边，留一杯拿铁在午后。",
    ],
  ],
  [
    "校园的最后一天",
    "用 30 秒记住毕业前的校园。",
    [12, 13, 14, 15, 16, 17],
    ["校门", "林荫道", "自习室", "最后一课", "跑道", "告别"],
    [
      "风吹过红砖门廊。",
      "好友回头，招呼镜头跟上。",
      "光斑缓慢掠过摊开的书页。",
      "老师擦去最后一行板书。",
      "跑道上的身影慢慢远去。",
      "晚霞照亮屋顶，片尾响起下课铃。",
    ],
  ],
];
export const sizes = ["远景", "全景", "中景", "近景", "特写"],
  moves = ["固定", "缓慢推进", "跟拍", "横移", "拉远", "手持"];
export function make(idea, seconds, platform, index = -1, imported = false) {
  const preset = themes[index],
    ref =
      preset ||
      themes[/咖啡|拿铁/.test(idea) ? 1 : /校园|大学|毕业/.test(idea) ? 2 : 0];
  const matched =
    !imported &&
    (preset ||
      (/咖啡|拿铁|校园|大学|毕业|露营|帐篷/.test(idea) ? ref : undefined));
  const topic =
    idea
      .replace(/^我想(拍摄|拍|做)(一条|一个|一支)?/, "")
      .split(/[，。\n]/)[0]
      .slice(0, 18) || "新作品";
  const rows = imported
    ? idea.split(/\n+/).filter((s) => s.trim())
    : matched?.[4] || [
        topic + "。先用一个安静的全景交代地点和时间。",
        "靠近主体，捕捉一个动作开始前的细节。",
        "跟随主体移动，用现场声音带出节奏。",
        "换到反方向，拍下动作完成后的反应。",
        "切到特写，停留片刻，让环境声浮现。",
        "回到开场的构图，用发生变化的细节收尾。",
      ];
  const scenes = rows.map((desc, i) => ({
    ...blank(),
    desc,
    title:
      matched?.[3][i] ||
      ["开场", "细节", "展开", "转折", "停顿", "收尾"][i] ||
      "场景 " + (i + 1),
    sec:
      Math.floor(seconds / rows.length) + (i < seconds % rows.length ? 1 : 0),
    size: ["远景", "特写", "中景", "中景", "特写", "全景"][i % 6],
    camera: moves[[1, 0, 2, 3, 1, 4][i % 6]],
    images: ["/" + ref[2][i % 6] + ".jpg"],
  }));
  return {
    ...project(preset?.[0] || topic),
    idea,
    platform,
    scenes,
    shots: preset ? structuredClone(scenes) : [],
    history: [],
    dirty: false,
    chat: [
      { user: true, text: idea },
      {
        text: preset
          ? "我把故事拆成了三个段落，每段用两个镜头。可以先浏览分镜，也可以选中画面告诉我想改哪里。"
          : imported
            ? "已按段落整理剧本，请核对内容和时长。"
            : "已根据你的创意搭好六段式草稿。点击正文就能改写，确认后再拆分镜头。",
        card: true,
      },
    ],
  };
}
