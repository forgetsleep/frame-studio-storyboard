export const displayOptions = {
  grid: "以网格展示",
  playback: "允许动态分镜播放",
  dark: "深色模式",
  borders: "显示画面边框",
  numbers: "显示镜头编号",
  labels: "显示镜头标题",
  icons: "显示字段图标",
  status: "显示分镜状态",
  version: "显示版本号",
};
export const countModes = {
  off: "关闭",
  all: "全部文字",
  title: "镜头标题",
  voice: "旁白",
  dialogue: "台词",
  desc: "动作",
  sound: "音效",
  sub: "屏幕文字",
};
export const discussionOptions = {
  hideResolved: "隐藏已解决的讨论",
  whole: "允许整份分镜评论",
  older: "允许在历史版本评论",
};
export type Appearance = Record<keyof typeof discussionOptions, boolean> &
  Record<keyof typeof displayOptions, boolean> & {
    count: keyof typeof countModes;
  };
