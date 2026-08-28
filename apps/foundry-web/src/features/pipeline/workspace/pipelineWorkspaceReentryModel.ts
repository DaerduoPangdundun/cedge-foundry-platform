import type { Selection } from "../../../shared/types";

export function pipelineWorkspaceRemoteReentryKey(
  activeResourceId: string | null | undefined,
  selection: Selection
): string {
  return activeResourceId && selection?.id === activeResourceId
    ? `${selection.type}:${selection.id}`
    : "route";
}
