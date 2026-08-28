export type ObjectExplorerRecordTarget = {
  objectTypeId: string;
  objectId: string;
};

const OBJECT_TYPE_PARAM = "objectExplorerObjectTypeId";
const OBJECT_ID_PARAM = "objectExplorerObjectId";

export function objectExplorerObjectTypeTarget(search: string): string | null {
  return routeIdentity(new URLSearchParams(search).get(OBJECT_TYPE_PARAM)) ?? null;
}

export function objectExplorerRecordTarget(
  search: string
): ObjectExplorerRecordTarget | null {
  const params = new URLSearchParams(search);
  const objectTypeId = routeIdentity(params.get(OBJECT_TYPE_PARAM));
  const objectId = routeIdentity(params.get(OBJECT_ID_PARAM));
  return objectTypeId && objectId ? { objectTypeId, objectId } : null;
}

export function objectExplorerRecordRoute(
  currentHref: string,
  target: ObjectExplorerRecordTarget & { projectId?: string }
): string {
  const url = new URL(currentHref);
  const currentProjectId = routeIdentity(url.searchParams.get("projectId"));
  url.search = "";
  url.hash = "";
  url.searchParams.set("section", "objectExplorer");
  const projectId = routeIdentity(target.projectId) ?? currentProjectId;
  if (projectId) url.searchParams.set("projectId", projectId);
  url.searchParams.set(OBJECT_TYPE_PARAM, requiredRouteIdentity(
    target.objectTypeId,
    "objectTypeId"
  ));
  url.searchParams.set(OBJECT_ID_PARAM, requiredRouteIdentity(
    target.objectId,
    "objectId"
  ));
  return `${url.pathname}${url.search}`;
}

export function objectExplorerObjectTypeRoute(
  currentHref: string,
  target: { objectTypeId: string; projectId?: string }
): string {
  const url = new URL(currentHref);
  const currentProjectId = routeIdentity(url.searchParams.get("projectId"));
  url.search = "";
  url.hash = "";
  url.searchParams.set("section", "objectExplorer");
  const projectId = routeIdentity(target.projectId) ?? currentProjectId;
  if (projectId) url.searchParams.set("projectId", projectId);
  url.searchParams.set(OBJECT_TYPE_PARAM, requiredRouteIdentity(
    target.objectTypeId,
    "objectTypeId"
  ));
  return `${url.pathname}${url.search}`;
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
