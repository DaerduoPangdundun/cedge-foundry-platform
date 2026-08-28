import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop";

export const WORKSHOP_SHARE_APP_QUERY_PARAM = "workshopAppId";
export const WORKSHOP_SHARE_VIEW_QUERY_PARAM = "workshopView";
export const WORKSHOP_SHARE_VIEW_VALUE = "published";

export interface WorkshopPublishedAppRouteTarget {
  draftId: string;
  projectId: string;
  resourceId?: string;
  resourceType: typeof WORKSHOP_RESOURCE_TYPE;
}

export interface WorkshopPublishedAppShareUrlInput extends WorkshopPublishedAppRouteTarget {
  origin?: string;
}

function stringValue(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function workshopPublishedAppRouteTargetFromSearch(search: string): WorkshopPublishedAppRouteTarget | null {
  const params = new URLSearchParams(search);
  const draftId = stringValue(params.get(WORKSHOP_SHARE_APP_QUERY_PARAM));
  const projectId = stringValue(params.get("projectId"));
  const resourceType = stringValue(params.get("resourceType")) ?? WORKSHOP_RESOURCE_TYPE;
  if (!draftId || !projectId || resourceType !== WORKSHOP_RESOURCE_TYPE) return null;
  const resourceId = stringValue(params.get("resourceId"));
  return {
    draftId,
    projectId,
    ...(resourceId ? { resourceId } : {}),
    resourceType: WORKSHOP_RESOURCE_TYPE
  };
}

export function workshopPublishedAppRouteTargetFromWindow(): WorkshopPublishedAppRouteTarget | null {
  if (typeof window === "undefined") return null;
  return workshopPublishedAppRouteTargetFromSearch(window.location.search);
}

export function buildWorkshopPublishedAppShareUrl({
  draftId,
  origin,
  projectId,
  resourceId,
  resourceType
}: WorkshopPublishedAppShareUrlInput): string {
  const baseOrigin = origin ?? (typeof window === "undefined" ? "" : window.location.origin);
  const url = baseOrigin
    ? new URL("/foundry/", baseOrigin)
    : new URL("http://localhost/foundry/");
  url.searchParams.set("section", "workshop");
  url.searchParams.set(WORKSHOP_SHARE_APP_QUERY_PARAM, draftId);
  url.searchParams.set("projectId", projectId);
  if (resourceId) url.searchParams.set("resourceId", resourceId);
  url.searchParams.set("resourceType", resourceType);
  url.searchParams.set(WORKSHOP_SHARE_VIEW_QUERY_PARAM, WORKSHOP_SHARE_VIEW_VALUE);
  const value = url.toString();
  return baseOrigin ? value : value.replace("http://localhost", "");
}
