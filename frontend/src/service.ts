export const id = (): string => crypto.randomUUID();
export const statuses = ["草稿", "制作中", "审阅中", "要求修改", "已完成"];
/** 状态色（色点/胶囊底/字色），与 StudioHub st0-st4 同口径，自定义状态菜单共用。 */
export const statusTone: Record<string, { dot: string; bg: string; color: string }> = {
  草稿: { dot: "#9a9a92", bg: "#ececea", color: "#5f5f58" },
  制作中: { dot: "#315bdb", bg: "#e3ecfd", color: "#315bdb" },
  审阅中: { dot: "#e8b34b", bg: "#fdf0d3", color: "#8a6414" },
  要求修改: { dot: "#d95f52", bg: "#fbe3e0", color: "#b43b30" },
  已完成: { dot: "#2e9e57", bg: "#dff2e4", color: "#1e7a3c" },
};
export const fields = {
  title: "标题",
  voice: "旁白",
  dialogue: "台词",
  camera: "运镜",
  desc: "动作",
  size: "景别",
  cast: "角色",
  sound: "音效",
  sub: "屏幕文字",
  sec: "时长",
};
/** 景别/运镜系统预置（第三批自定义表单，原型 2026-12-28 验收）：菜单「系统预置」组，不可改删。 */
export const fieldPresets: Record<string, string[]> = {
  size: ["大远景", "远景", "全景", "中景", "近景", "特写", "大特写"],
  camera: ["固定", "推", "拉", "摇", "移", "跟", "升降"],
};
/** 自定义单选字段定义（挂现有 Fields 扩展，存文档）；值存镜头 customValues[fieldId]。 */
export type CustomField = { id: string; name: string };
/** 我的选项的字段标识：景别/运镜用 size/camera，自定义字段按字段名跨项目复用。 */
export const optionFieldKey = (key: string, customName?: string) =>
  customName ? "custom:" + customName.trim() : key;
export type Feedback = {
  id?: string;
  parent?: string;
  authorId?: string;
  createdAt?: number;
  updatedAt?: number;
  text: string;
  done: boolean;
  offset: number | null;
  /** 发表时的文档版本；缺失视为 v1（旧评论）。 */
  version?: number;
  /** 解决时所在的文档版本；重新打开时清除。 */
  resolvedInVersion?: number;
};
export function stamp(t: number) {
  const cs = Math.max(0, Math.round(t * 100));
  return (
    Math.floor(cs / 6000) +
    ":" +
    String(Math.floor(cs / 100) % 60).padStart(2, "0") +
    "." +
    String(cs % 100).padStart(2, "0")
  );
}
export const blank = () => ({
  id: id(),
  title: "",
  voice: "",
  dialogue: "",
  desc: "",
  size: "",
  cast: "",
  roleProfile: undefined as undefined | { name: string; appearance: string; style: string },
  sound: "",
  sub: "",
  sec: 3,
  comments: [] as (string | Feedback)[],
  attachments: [] as { key: string; role: string }[],
  imageHistory: [] as {
    assetId?: string;
    reference?: string;
    canvas?: string;
    model?: string;
    at: number;
    source: string;
    prompt: string;
  }[],
  images: [] as string[],
  rev: 0,
  locked: false,
  prompt: "",
  mentions: {} as Record<string, string>,
  narration: undefined as undefined | NarrationTake,
  narrationTakes: undefined as undefined | NarrationTake[],
  status: "" as string,
  angle: "平视",
  negative: "",
  edit: "",
  custom: "",
  customValues: {} as Record<string, string>,
  reference: "",
  camera: "固定",
  style: "手绘",
});
export type NarrationTake = { key: string; duration: number; text: string; recordedAt: number; voicePack?: string };
export type Shot = ReturnType<typeof blank>;
/** 脚本段落与镜头的联动基线（ScriptSync，2026-12-28 吸收合作者逻辑）。
 * voice/desc 为上次核对时脚本原文，written 为当时镜头文字；
 * protected 表示该通道镜头文字与脚本不同且已被用户明确保留（keep）。 */
export type ScriptLink = {
  shotId: string;
  voice: string;
  desc: string;
  written: { voice: string; desc: string };
  protected?: ("voice" | "desc")[];
};
/** settings 为创作设定（Directions）预留：该模块未吸收，恒为空数组兼容旧/未来数据。 */
export type SyncSetting = { id: string; name: string; value: string };
export type SyncState = { links: ScriptLink[]; settings: SyncSetting[]; dual: boolean };
export const project = (name: string, parent = "") => ({
  participantIds: [] as string[],
  approverIds: [] as string[],
  leaderId: "",
  creatorId: "",
  id: id(),
  name,
  parent,
  brief: "",
  archived: false,
  favorite: false, // 仅 demo 本地星标；正式模式星标按账号存后端（api/stars.ts）
  coverAssetId: "",
  platform: undefined as string | undefined,
  seconds: undefined as number | undefined,
  deadline: undefined as string | undefined,
  coverPreset: undefined as number | undefined,
  time: Date.now(),
});
export type Track = {
  id: string;
  key: string;
  kind: string;
  name: string;
  start: number;
  trim: number;
  end: number;
  duration: number;
  volume: number;
  mute: boolean;
  fadeIn: number;
  fadeOut: number;
  peaks: number[];
};
export const documentOf = (
  name: string,
  parent: string,
  type: string,
  shots: Shot[] = [],
) => ({
  id: id(),
  name,
  parent,
  type,
  shots,
  status: statuses[0],
  time: Date.now(),
  comments: [] as (string | Feedback)[],
  assignment: undefined as undefined | {owner:string; reviewer:string; due:string},
  version: 1,
  // 个人版：当前稿的名字（新建时填的名字给新稿）；basedOn 为回退来源版本。
  versionName: "",
  basedOn: undefined as undefined | number,
  timeline: { loop: false, captions: true, magnify: 1 },
  tracks: [] as Track[],
  body: "",
  dual: false,
  visual: "",
  // 分镜由脚本拆出时记录来源与拆分时脚本指纹，用于提示脚本已变更、镜头可能受影响。
  sourceScriptId: "",
  sourceScriptHash: "",
  sourceShotHash: "",
  // 脚本联动基线；可选字段，旧数据缺失视为未建立关联（走配对流程）。
  syncState: undefined as SyncState | undefined,
  order: Object.keys(fields) as (keyof typeof fields)[],
  customFields: [] as CustomField[],
  hidden: ["dialogue", "camera"] as string[],
  selected: shots[0]?.id || "",
});
export type Doc = ReturnType<typeof documentOf>;
export function initial() {
  const p = {
    ...project("海岸线计划"),
    id: "coast",
    brief: "一趟沿海列车，一封写给夏天的信。30 秒动画短片。",
  };
  const shots = [
    "沿海列车|夏天，从第一班车开始。|红色列车驶过临海的高架桥。|大远景|列车|浪声、铁轨声",
    "靠窗的座位|我选了靠海的那一边。|少女倚在窗边，望向远方。|中景|小满|车厢轻响",
    "白色的翅膀|海鸥陪我们飞了一站。|海鸥掠过起伏的蓝色海面。|近景|海鸥|风声",
    "灯塔|再往前，就是故乡。|镜头越过礁石，露出灯塔。|远景|灯塔|汽笛",
    "穿过隧道|一瞬间，天黑了。|列车冲进隧道。|全景|列车|回声",
    "远帆|又亮了。|白帆从窗前闪过。|远景|帆船|水声",
    "晴空|云跑得比我们还快。|仰拍掠过的飞鸟。|仰拍|海鸥|鸟鸣",
    "经过小镇|熟悉的屋顶一闪而过。|列车缓缓减速。|全景|列车|刹车声",
    "海的来信|你听见了吗？|她转头看向窗外。|近景|小满|钢琴",
    "归航|是海在叫我的名字。|夕阳笼罩灯塔。|远景|灯塔|潮声",
    "下一站|下一站，夏天。|列车驶向落日。|远景|列车|音乐淡出",
  ].map((row, i) => {
    const [title, voice, desc, size, cast, sound] = row.split("|");
    return {
      ...blank(),
      title,
      voice,
      desc,
      size,
      cast,
      sound,
      images: ["./coast/" + i + ".svg"],
      sec: [1, 4, 6].includes(i) ? 2 : 3,
      sub: i === 10 ? "下一站，夏天" : "",
      comments: i === 0 ? ["保留开场的海浪声。"] : [],
    };
  });
  const board = {
    ...documentOf("下一站，夏天", p.id, "分镜", shots),
    id: "summer",
    status: "审阅中",
  };
  const script = {
    ...documentOf("海岸线 · 旁白稿", p.id, "脚本"),
    id: "story",
    body: shots.map((s) => s.voice).join("\n"),
  };
  const old = JSON.parse(localStorage.getItem("studio1") || "{}");
  const projects = [p, project("前期筹备", p.id)],
    docs = [script, board];
  for (const a of old.projects || []) {
    projects.push({ ...project(a.name), ...a, parent: "", shots: undefined });
    docs.push({
      ...documentOf(
        a.name,
        a.id,
        "分镜",
        a.shots.map((s: Shot & { img: string }) => ({
          ...blank(),
          ...s,
          images: s.img ? [s.img] : [],
        })),
      ),
      id: a.id,
      time: a.time,
      status:
        ({ 待审核: "审阅中", 进行中: "制作中" } as Record<string, string>)[
          a.status
        ] || a.status,
    });
  }
  return {
    projects,
    docs,
    assets: (old.assets || []) as string[],
    scenes: {} as Record<string, string>,
    sources: {} as Record<string, string[]>,
    catalog: {} as Record<string, import("./storage/media").Asset>,
    folders: [] as string[],
    members: old.members || [],
    logs: old.logs || [],
    welcome: old.welcome ?? true,
    view: 0,
    sort: 0,
  };
}
