export type WorkshopRuntimeScope = {
  projectId: string;
  resourceId?: string | null;
  draftId?: string | null;
};

export function workshopRuntimeScopeMatches(
  current: {
    projectId: string;
    resourceId: string | null;
    draftId: string | null;
  },
  requested: WorkshopRuntimeScope
): boolean {
  if (current.projectId !== requested.projectId) return false;
  if (
    requested.resourceId
    && current.resourceId
    && current.resourceId !== requested.resourceId
  ) return false;
  if (
    requested.draftId
    && current.draftId
    && current.draftId !== requested.draftId
  ) return false;
  return true;
}
