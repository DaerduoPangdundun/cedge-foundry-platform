// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import type {
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "#shared/projects";
import { MAP_TEMPLATE_RESOURCE_TYPE } from "#shared/projects";
import { apiGet } from "../../../shared/api";

export async function loadWorkshopMapTemplates(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  const resources: PlatformProjectResourceRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const params = new URLSearchParams({
      limit: "100",
      resourceType: MAP_TEMPLATE_RESOURCE_TYPE
    });
    if (cursor) params.set("cursor", cursor);
    const response = await apiGet<PlatformProjectResourceListResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/resources?${params.toString()}`,
      { signal }
    );
    resources.push(...response.resources.filter((resource) => resource.status !== "deleted"));
    const nextCursor = response.nextCursor?.trim();
    if (nextCursor && seenCursors.has(nextCursor)) {
      throw new Error("Map template resource pagination did not advance");
    }
    cursor = nextCursor || undefined;
    if (cursor) seenCursors.add(cursor);
  } while (cursor);
  return resources;
}

export function loadWorkshopMapTemplate(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceResponse> {
  return apiGet<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`,
    { signal }
  );
}
