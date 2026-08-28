import type { PlatformPersistenceRecordPayloadTextFilter } from "../../core/persistence/platform_persistence_primitives.js";
import {
  dataConnectionProjectScope,
  type DataConnectionProjectScope
} from "./project_scope.js";

export function dataConnectionProjectScopePayloadTextFilters(
  scope: DataConnectionProjectScope = {}
): PlatformPersistenceRecordPayloadTextFilter[] {
  const filters = dataConnectionProjectScope(scope);
  return [
    ...(filters.projectId ? [{ path: ["projectId"], equals: filters.projectId }] : []),
    ...(filters.resourceId ? [{ path: ["resourceId"], equals: filters.resourceId }] : []),
    ...(filters.resourceType ? [{ path: ["resourceType"], equals: filters.resourceType }] : [])
  ];
}
