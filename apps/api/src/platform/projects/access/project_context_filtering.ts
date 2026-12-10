import type { PlatformPersistenceRecordPayloadTextFilter } from "../../../core/persistence/platform_persistence_primitives.js";

export interface PlatformProjectContextFilters {
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
}

export function projectContextFilters(value: { projectId?: unknown; branchId?: unknown; resourceId?: unknown; resourceType?: unknown } = {}): PlatformProjectContextFilters {
  const projectId = stringValue(value.projectId);
  const branchId = stringValue(value.branchId);
  const resourceId = stringValue(value.resourceId);
  const resourceType = stringValue(value.resourceType);
  return {
    ...(projectId ? { projectId } : {}),
    ...(branchId ? { branchId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

export function projectContextFiltersFromUrl(url: URL): PlatformProjectContextFilters {
  return projectContextFilters({
    projectId: url.searchParams.get("projectId"),
    branchId: url.searchParams.get("branchId"),
    resourceId: url.searchParams.get("resourceId"),
    resourceType: url.searchParams.get("resourceType")
  });
}

export function projectContextMatches(
  record: { projectId?: string | null | undefined; branchId?: string | null | undefined; resourceId?: string | null | undefined; resourceType?: string | null | undefined },
  filters: PlatformProjectContextFilters = {}
): boolean {
  return (!filters.projectId || record.projectId === filters.projectId)
    && (!filters.branchId || record.branchId === filters.branchId)
    && (!filters.resourceId || record.resourceId === filters.resourceId)
    && (!filters.resourceType || record.resourceType === filters.resourceType);
}

export function projectContextPayloadTextFilters(
  filters: PlatformProjectContextFilters = {}
): PlatformPersistenceRecordPayloadTextFilter[] {
  return [
    ...(filters.projectId ? [{ path: ["projectId"], equals: filters.projectId }] : []),
    ...(filters.branchId ? [{ path: ["branchId"], equals: filters.branchId }] : []),
    ...(filters.resourceId ? [{ path: ["resourceId"], equals: filters.resourceId }] : []),
    ...(filters.resourceType ? [{ path: ["resourceType"], equals: filters.resourceType }] : [])
  ];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
