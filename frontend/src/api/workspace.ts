import { api, ApiError } from "./client";
import type { initial } from "../service";
import { ref } from "vue";

type Studio = ReturnType<typeof initial>;
type State = Pick<Studio, "projects" | "docs"> & {
  workspaceId: string;
  revision: number;
  preferences: Partial<Omit<Studio, "projects" | "docs">>;
};
let state: State;
export const status = ref("");
export const pending = ref(false);
export const conflict = ref(false);
export const failed = ref(false);
export async function loadWorkspace() {
  state = await api<State>("/frame/workspace");
}
export function workspace(): Studio {
  return {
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
    ...state.preferences,
    projects: state.projects,
    docs: state.docs,
  };
}

// 单通道提交，写入过程中产生的修改在拿到新版本号后再发送。
let saving = false,
  generation = 0,
  timer = 0;
export function schedule(data: Studio, immediate = false) {
  pending.value = true;
  generation++;
  if (saving || (failed.value && !immediate)) return;
  clearTimeout(timer);
  status.value = "等待保存";
  timer = window.setTimeout(() => save(data), immediate ? 0 : 450);
}
async function save(data: Studio) {
  const sent = generation;
  saving = true;
  failed.value = false;
  status.value = "正在保存";
  try {
    const { projects, docs, ...preferences } = data;
    const response = await api<{ revision: number }>(
      "/frame/workspace",
      "PUT",
      {
        workspaceId: state.workspaceId,
        revision: state.revision,
        projects,
        docs: docs.map((d) => ({
          ...d,
          comments: [],
          shots: d.shots.map((s) => ({ ...s, comments: [] })),
        })),
        preferences,
      },
    );
    state.revision = response.revision;
    pending.value = sent !== generation;
    status.value = "已保存";
  } catch (e) {
    conflict.value = e instanceof ApiError && e.status === 409;
    failed.value = true;
    status.value =
      e instanceof ApiError && e.status === 401
        ? "登录已失效，请在新标签页登录同一账户后重试"
        : "未保存 · " + (e as Error).message;
  } finally {
    saving = false;
    if (pending.value && !failed.value) schedule(data, true);
  }
}
export const workspaceRevision = () => state.revision;
export const workspaceId = () => state.workspaceId;

export async function flush(data: Studio) {
  schedule(data, true);
  while (pending.value) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    if (failed.value && !saving) throw Error(status.value);
  }
}

export async function versionCommand(
  id: string,
  note: string,
  restore?: number,
  name?: string,
) {
  const data = workspaceData;
  if (!data) throw Error("工作空间尚未加载");
  await flush(data);
  const sent = generation;
  saving = true;
  pending.value = true;
  status.value = "正在保存版本";
  try {
    const result = await api<{
      revision: number;
      data: Studio["docs"][number];
    }>("/frame/documents/" + id + "/versions", "POST", {
      workspaceId: state.workspaceId,
      revision: state.revision,
      note,
      restore,
      name,
    });
    if (sent !== generation)
      throw Error("版本已写入，编辑期间内容有变化，请备份后刷新");
    state.revision = result.revision;
    pending.value = false;
    status.value = "已保存";
    return result.data;
  } catch (e) {
    failed.value = true;
    conflict.value = e instanceof ApiError && e.status === 409;
    status.value = "版本操作未确认 · " + (e as Error).message;
    throw e;
  } finally {
    saving = false;
  }
}
let workspaceData: Studio | undefined;
export function bindWorkspace(data: Studio) {
  workspaceData = data;
}

export async function importDraft(
  data: Studio,
  next: Studio,
  history: unknown[],
) {
  await flush(data);
  saving = true;
  pending.value = true;
  const sent = generation;
  try {
    const { projects, docs, ...preferences } = next;
    const response = await api<{ revision: number }>("/frame/import", "POST", {
      state: {
        workspaceId: state.workspaceId,
        revision: state.revision,
        projects,
        docs,
        preferences,
      },
      history,
    });
    if (sent !== generation) throw Error("导入期间文档被编辑，请备份并刷新");
    state.revision = response.revision;
    pending.value = false;
  } catch (e) {
    failed.value = true;
    status.value = "导入未确认 · " + (e as Error).message;
    throw e;
  } finally {
    saving = false;
  }
}
