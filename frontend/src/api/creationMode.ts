import { computed } from "vue";
import { team } from "./spaces";
import { demo } from "./client";
import { statuses } from "../service";

// The original standalone demo also showcases review tools.
export const collaborative = computed(
  () =>
    team.value ||
    (demo &&
      (import.meta.env.VITE_STUDIO_6B !== "1" ||
        import.meta.env.VITE_TEAM_PREVIEW === "1")),
);

export function availableStatuses(current: string) {
  return collaborative.value
    ? statuses
    : statuses.filter(
        (status) =>
          status === current || !["审阅中", "要求修改"].includes(status),
      );
}
