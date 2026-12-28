import { ref } from "vue";
import { api, demo } from "./client";
import { fieldPresets, fields, type Doc, type Shot } from "../service";

/**
 * 我的选项（第三批自定义表单）：用户级持久化，正式模式走真实接口
 * /api/frame/field-options（按账号隔离，跨镜头跨项目复用），禁止 localStorage 伪装。
 * demo 模式无后端，仅本次会话内存保存，界面明示。
 */
export type FieldOption = {
  id: string;
  fieldKey: string;
  value: string;
  description: string;
};

export const myOptions = ref<FieldOption[]>([]);
export const fieldOptionsLoaded = ref(false);
let loading: Promise<void> | null = null;

export function loadFieldOptions(force = false): Promise<void> {
  if (demo) {
    fieldOptionsLoaded.value = true;
    return Promise.resolve();
  }
  if (fieldOptionsLoaded.value && !force) return Promise.resolve();
  if (loading && !force) return loading;
  loading = api<{ options: FieldOption[] }>("/frame/field-options")
    .then((data) => {
      myOptions.value = Array.isArray(data.options) ? data.options : [];
      fieldOptionsLoaded.value = true;
    })
    .catch(() => {
      // 加载失败不阻断编辑：菜单只显示系统预置，存选项时以服务端返回为准。
      fieldOptionsLoaded.value = true;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export const optionsFor = (fieldKey: string) =>
  myOptions.value.filter((o) => o.fieldKey === fieldKey);

export const findMyOption = (fieldKey: string, value: string) =>
  myOptions.value.find((o) => o.fieldKey === fieldKey && o.value === value);

export const isPreset = (fieldKey: string, value: string) =>
  (fieldPresets[fieldKey] || []).includes(value);

/** 自写表达：有值、非预置、非我的选项 → 可存为我的选项。 */
export const isCustomValue = (fieldKey: string, value: string) =>
  !!value.trim() && !isPreset(fieldKey, value.trim()) && !findMyOption(fieldKey, value.trim());

let demoSeq = 0;
export async function createMyOption(fieldKey: string, value: string, description: string) {
  const v = value.trim();
  const d = description.trim();
  if (demo) {
    if (findMyOption(fieldKey, v)) throw Error("我的选项里已有「" + v + "」");
    myOptions.value = [...myOptions.value, { id: "demo-" + ++demoSeq, fieldKey, value: v, description: d }];
    return;
  }
  const data = await api<{ options: FieldOption[] }>("/frame/field-options", "POST", {
    fieldKey,
    value: v,
    description: d,
  });
  myOptions.value = data.options;
}

export async function updateMyOption(id: string, value: string, description: string) {
  const v = value.trim();
  const d = description.trim();
  if (demo) {
    const clash = myOptions.value.find((o) => o.id !== id && o.value === v &&
      o.fieldKey === myOptions.value.find((x) => x.id === id)?.fieldKey);
    if (clash) throw Error("我的选项里已有「" + v + "」");
    myOptions.value = myOptions.value.map((o) => (o.id === id ? { ...o, value: v, description: d } : o));
    return;
  }
  const data = await api<{ options: FieldOption[] }>(
    "/frame/field-options/" + encodeURIComponent(id),
    "PUT",
    { value: v, description: d },
  );
  myOptions.value = data.options;
}

/** 删除我的选项：已填镜头保留原值（值存镜头本身，此处只删选项库）。 */
export async function deleteMyOption(id: string) {
  if (demo) {
    myOptions.value = myOptions.value.filter((o) => o.id !== id);
    return;
  }
  const data = await api<{ options: FieldOption[] }>(
    "/frame/field-options/" + encodeURIComponent(id),
    "DELETE",
  );
  myOptions.value = data.options;
}

/** 选项说明拼装：自写词带说明进生成 prompt 与绘镜助手上下文，预置/无说明只写值。 */
export function describeFieldValue(fieldKey: string, value: string): string {
  const v = (value || "").trim();
  if (!v) return "";
  const mine = findMyOption(fieldKey, v);
  return mine?.description ? `${v}（${mine.description}）` : v;
}

/** 一镜的字段上下文：景别/运镜/自定义字段，含我的选项说明。生成与助手共用同一拼装。 */
export function shotFieldContext(doc: Doc, shot: Shot): string {
  const parts: string[] = [];
  if (shot.size) parts.push(`${fields.size}：${describeFieldValue("size", shot.size)}`);
  if (shot.camera) parts.push(`${fields.camera}：${describeFieldValue("camera", shot.camera)}`);
  for (const f of doc.customFields || []) {
    const v = shot.customValues?.[f.id];
    if (v) parts.push(`${f.name}：${describeFieldValue("custom:" + f.name.trim(), v)}`);
  }
  return parts.join("；");
}
