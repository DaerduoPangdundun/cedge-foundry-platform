import { HttpRouteError } from "../../http/route_helpers.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";

export type OntologyRouteScope = {
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
};

export function ontologyScopeFromUrl(url: URL): OntologyRouteScope {
  const projectId = url.searchParams.get("projectId")?.trim();
  if (!projectId) return {};
  const resourceId = url.searchParams.get("resourceId")?.trim();
  const resourceType = url.searchParams.get("resourceType")?.trim();
  const branchId = url.searchParams.get("branchId")?.trim();
  return {
    projectId,
    ...(branchId ? { branchId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

export function ontologyObjectScopeFromUrl(url: URL): Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType" | "scope"> {
  const { branchId: _branchId, ...scope } = ontologyScopeFromUrl(url);
  return {
    ...scope,
    scope: scope.projectId ? "project" : url.searchParams.get("scope")?.trim() === "all" ? "all" : "global"
  };
}

export function requiredOntologyWorkingStateScope(
  url: URL
): Required<Pick<OntologyRouteScope, "projectId">> & OntologyRouteScope {
  const scope = ontologyScopeFromUrl(url);
  if (!scope.projectId) throw new HttpRouteError("ontology working state access requires projectId", 400);
  return { ...scope, projectId: scope.projectId };
}

export function positiveInteger(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new HttpRouteError("limit must be a positive integer", 400);
  return Math.min(parsed, 500);
}
