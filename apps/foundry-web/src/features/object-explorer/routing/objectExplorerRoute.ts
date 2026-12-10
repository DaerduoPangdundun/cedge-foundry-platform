import { projectIdFromWorkspaceRoute } from "../../../shared/workspace-route-state";
import type { ObjectExplorerObjectTypeTarget } from "../domain/objectExplorerSelection";

export type ObjectExplorerRecordTarget = ObjectExplorerObjectTypeTarget & { objectId: string };

const OBJECT_TYPE_PARAM = "objectExplorerObjectTypeId";
const OBJECT_ID_PARAM = "objectExplorerObjectId";
const RESOURCE_ID_PARAM = "objectExplorerResourceId";
const RESOURCE_TYPE_PARAM = "objectExplorerResourceType";

export function objectExplorerObjectTypeTarget(search: string): ObjectExplorerObjectTypeTarget | null {
  return readObjectTypeTarget(new URLSearchParams(search));
}

export function objectExplorerRecordTarget(
  search: string
): ObjectExplorerRecordTarget | null {
  const params = new URLSearchParams(search);
  const target = readObjectTypeTarget(params);
  const objectId = routeIdentity(params.get(OBJECT_ID_PARAM));
  return target && objectId ? { ...target, objectId } : null;
}

export function objectExplorerRecordRoute(
  currentHref: string,
  target: ObjectExplorerRecordTarget & { projectId?: string }
): string {
  const url = objectExplorerUrl(currentHref, target.projectId);
  setObjectTypeTarget(url.searchParams, target);
  url.searchParams.set(OBJECT_ID_PARAM, requiredRouteIdentity(
    target.objectId,
    "objectId"
  ));
  return `${url.pathname}${url.search}`;
}

export function objectExplorerObjectTypeRoute(
  currentHref: string,
  target: ObjectExplorerObjectTypeTarget & { projectId?: string }
): string {
  const url = objectExplorerUrl(currentHref, target.projectId);
  setObjectTypeTarget(url.searchParams, target);
  return `${url.pathname}${url.search}`;
}

export function clearObjectExplorerTargetParams(params: URLSearchParams) {
  for (const param of [OBJECT_TYPE_PARAM, OBJECT_ID_PARAM, RESOURCE_ID_PARAM, RESOURCE_TYPE_PARAM]) params.delete(param);
}

function readObjectTypeTarget(params: URLSearchParams): ObjectExplorerObjectTypeTarget | null {
  const objectTypeId = routeIdentity(params.get(OBJECT_TYPE_PARAM));
  if (!objectTypeId) return null;
  const resourceId = routeIdentity(params.get(RESOURCE_ID_PARAM));
  const resourceType = resourceId ? routeIdentity(params.get(RESOURCE_TYPE_PARAM)) : undefined;
  return { objectTypeId, ...(resourceId ? { resourceId } : {}), ...(resourceType ? { resourceType } : {}) };
}

function setObjectTypeTarget(params: URLSearchParams, target: ObjectExplorerObjectTypeTarget) {
  params.set(OBJECT_TYPE_PARAM, requiredRouteIdentity(target.objectTypeId, "objectTypeId"));
  if (target.resourceId?.trim()) {
    params.set(RESOURCE_ID_PARAM, requiredRouteIdentity(target.resourceId, "resourceId"));
    if (target.resourceType?.trim()) params.set(RESOURCE_TYPE_PARAM, requiredRouteIdentity(target.resourceType, "resourceType"));
  }
}

function objectExplorerUrl(currentHref: string, targetProjectId?: string): URL {
  const url = new URL(currentHref);
  const projectId = routeIdentity(targetProjectId) ?? routeIdentity(projectIdFromWorkspaceRoute(currentHref, null));
  url.pathname = "/foundry/";
  url.search = "";
  url.hash = "";
  url.searchParams.set("section", "objectExplorer");
  if (projectId) url.searchParams.set("projectId", projectId);
  return url;
}

function requiredRouteIdentity(value: string, field: string): string {
  const normalized = routeIdentity(value);
  if (!normalized) throw new Error(`Object Explorer ${field} is required`);
  return normalized;
}

function routeIdentity(value: string | null | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized && normalized.length <= 2_048 ? normalized : undefined;
}
