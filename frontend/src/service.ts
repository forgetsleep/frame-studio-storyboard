export const id = (): string => crypto.randomUUID();
export type Direction = { id: string; name: string; value: string };
export type EntityKind = "角色" | "场景" | "道具";
export type EntitySnapshot = {
  id:string; kind:EntityKind; name:string; description:string; revision:number;
  fields:{name:string;value:string;visual:boolean}[];
  references:string[];
};
export type ProjectEntity = EntitySnapshot & {
  history?: (EntitySnapshot & { archivedAt:number })[];
};
export type EntityLink = {id:string; revision:number; override?:string};
export type ScriptLink = {
  shotId:string;
  voice:string;
  desc:string;
  written:{voice:string;desc:string};
  protected?: ("voice"|"desc")[];
};
export type SyncState = {links:ScriptLink[];settings:Direction[];dual:boolean};
export type QualityRule = {
  id: string;
  label: string;
  kind: "剧情连续性" | "角色一致性" | "镜头合理性" | "拍摄可行性" | "台词时长" | "必填" | "最大值" | "最小值" | "禁止包含" | "前后相同" | "语义检查";
  level: "警告" | "建议";
  enabled: boolean;
  field: string;
  value: string;
};
export type ReviewConfig = { genre:string; constraints:string; rules:QualityRule[] };
export type Column = {
  purpose?: "shootingPlan";
  id: string;
  name: string;
  kind: "文本" | "长文本" | "数字" | "单选" | "日期" | "勾选";
  options?: string[];
  directionId?: string;
  hidden?: boolean;
};
export const statuses = ["草稿", "制作中", "审阅中", "要求修改", "已完成"];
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
export type Feedback = {
  id?: string;
  parent?: string;
  authorId?: string;
  createdAt?: number;
  updatedAt?: number;
  text: string;
  done: boolean;
  offset: number | null;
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
  entityLinks: undefined as EntityLink[] | undefined,
  cells: undefined as Record<string, string> | undefined,
  // Missing key inherits the script. null explicitly disables the direction.
  directions: undefined as Record<string, string | null> | undefined,
  id: id(),
  title: "",
  voice: "",
  dialogue: "",
  desc: "",
  size: "",
  cast: "",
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
  angle: "平视",
  negative: "",
  edit: "",
  custom: "",
  reference: "",
  camera: "固定",
  style: "手绘",
});
export type Shot = ReturnType<typeof blank>;
export const project = (name: string, parent = "") => ({
  entities: undefined as ProjectEntity[] | undefined,
  participantIds: [] as string[],
  approverIds: [] as string[],
  leaderId: "",
  creatorId: "",
  id: id(),
  name,
  parent,
  brief: "",
  archived: false,
  favorite: false,
  coverAssetId: "",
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
  entityLinks: undefined as EntityLink[] | undefined,
  columns: undefined as Column[] | undefined,
  quality: undefined as ReviewConfig | undefined,
  directions: undefined as Direction[] | undefined,
  sourceScriptId: undefined as string | undefined,
  syncState: undefined as SyncState | undefined,
  status: statuses[0],
  time: Date.now(),
  comments: [] as (string | Feedback)[],
  version: 1,
  timeline: { loop: false, captions: true, magnify: 1 },
  tracks: [] as Track[],
  body: "",
  dual: false,
  visual: "",
  order: Object.keys(fields) as (keyof typeof fields)[],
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
