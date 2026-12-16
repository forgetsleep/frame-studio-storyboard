import { user } from "./auth";
import { manager, team } from "./spaces";
import type { project } from "../service";

export type Project = ReturnType<typeof project>;

export function rights(p?: Project) {
  const actor = user.value?.id ?? "";
  const manage =
    !team.value || manager.value || (!!actor && p?.leaderId === actor);
  const edit = manage || !!p?.participantIds?.includes(actor);
  const approve = manage || !!p?.approverIds?.includes(actor);
  const label = manage
    ? "管理"
    : edit && approve
      ? "编辑与审批"
      : edit
        ? "编辑"
        : approve
          ? "审批"
          : "审阅";
  return { manage, edit, approve, label };
}

export function maySetStatus(p: Project | undefined, status: string) {
  const permission = rights(p);
  return ["已完成", "要求修改"].includes(status)
    ? permission.approve
    : permission.edit;
}
