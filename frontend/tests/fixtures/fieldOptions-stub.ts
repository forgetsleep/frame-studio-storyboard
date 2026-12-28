// harness 专用桩：基准副本第三批模拟合并缺 src/api/fieldOptions.ts（Mac 正式树有），
// table-task harness 用 vite alias 指到本桩，不污染正式源码。
export async function loadFieldOptions(): Promise<void> {}
export function shotFieldContext(): undefined {
  return undefined;
}
