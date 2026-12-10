import type { PlatformFreeApplicationPublication } from "#shared/applications";
import type { PlatformProjectResourceRecord, Selection } from "../../../shared/types";

export type ProjectFreeApplication = { resourceId: string; projectId: string; publication: PlatformFreeApplicationPublication };

export function projectFreeApplications(resources: PlatformProjectResourceRecord[], projectId: string): ProjectFreeApplication[] {
  return resources.flatMap(resource => {
    if (resource.projectId !== projectId || resource.resourceType !== "runtime-free-application" || resource.status !== "active") return [];
    const publication = resource.metadata?.freeApplicationPublication as PlatformFreeApplicationPublication | undefined;
    if (!publication || publication.schemaVersion !== 1 || typeof publication.title !== "string" || !publication.title.trim()
      || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(publication.slug) || !Number.isSafeInteger(publication.version) || publication.version < 1) return [];
    return [{ resourceId: resource.resourceId, projectId, publication }];
  });
}

export function freeApplicationSelectionTitle(selection: Selection, projectId?: string): string | undefined {
  if (selection?.type !== "freeApplication" || !selection.payload || typeof selection.payload !== "object") return undefined;
  const payload = selection.payload as Record<string, unknown>;
  return payload.projectId === projectId && typeof payload.title === "string" && payload.title.trim() ? payload.title.trim() : undefined;
}
