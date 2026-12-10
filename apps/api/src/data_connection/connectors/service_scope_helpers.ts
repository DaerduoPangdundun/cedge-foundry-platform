import type { DataConnectionSyncScheduleRecord, DataConnectionSyncRunRecord } from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import { requireDataConnectionTenantScope } from "../scope/project_scope.js";
import type { DataConnectionGovernedDatasetQueryScope } from "../service_contract.js";
export function syncScheduleKernelReadRowFilters(
  schedule: DataConnectionSyncScheduleRecord,
  run?: Pick<
    DataConnectionSyncRunRecord,
    "projectId" | "resourceId" | "resourceType" | "sourceId" | "objectRefs" | "materializationTarget"
  >
): DataConnectionGovernedDatasetQueryScope {
  const materializedResourceId = run?.materializationTarget?.kind === "dataset"
    ? run.materializationTarget.resourceId
    : undefined;
  const resourceId = run?.resourceId ?? materializedResourceId ?? schedule.resourceId;
  const targetObjectTypeId = run?.objectRefs?.length === 1 ? run.objectRefs[0] : undefined;
  return {
    ...(run?.projectId ?? schedule.projectId ? { projectId: run?.projectId ?? schedule.projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(run?.resourceType ?? schedule.resourceType ?? materializedResourceId
      ? { resourceType: run?.resourceType ?? schedule.resourceType ?? "dataset" }
      : {}),
    sourceId: run?.sourceId ?? schedule.sourceId,
    ...(targetObjectTypeId ? { targetObjectTypeId } : {})
  };
}

export function syncScheduleDrainLockKey(scope: DataConnectionProjectScope): string {
  const tenant = requireDataConnectionTenantScope(scope);
  return [
    "data-connection-sync-schedule-drain",
    tenant.organizationId,
    tenant.spaceId,
    scope.projectId ?? "global"
  ].join(":");
}

export function requiredDataConnectionAlertActor(actor: string | undefined): string {
  const normalized = actor?.trim();
  if (!normalized) {
    throw new Error("Data Connection source mirror alerts require an authenticated actor");
  }
  return normalized;
}
