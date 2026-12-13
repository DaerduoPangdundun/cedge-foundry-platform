import type {
  DataConnectionOperationCursor,
  DataConnectionConnectorAgentCursor,
  DataConnectionSyncRunCursor,
  DataConnectionSyncScheduleCursor,
  DataConnectionSyncSnapshotCursor
} from "#shared/data-connection";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import { assertProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";

export interface DataConnectionProjectScope {
  /** Internal multi-table CAD read pin, supplied by the verified runtime rather than tool arguments. */
  cadUnitPolicyIdentity?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  branchName?: string;
  fallbackBranchNames?: string[];
  actor?: PlatformProjectAccessOptions["actor"];
  actorGroups?: PlatformProjectAccessOptions["actorGroups"];
  organizationId?: PlatformProjectAccessOptions["organizationId"];
  spaceId?: PlatformProjectAccessOptions["spaceId"];
  unrestricted?: PlatformProjectAccessOptions["unrestricted"];
  elevation?: PlatformProjectAccessOptions["elevation"];
  sourceAccessMode?: "read" | "operate" | "manage";
}

export interface DataConnectionTenantScope {
  organizationId: string;
  spaceId: string;
}

export function requireDataConnectionTenantScope(
  scope: Pick<DataConnectionProjectScope, "organizationId" | "spaceId">
): DataConnectionTenantScope {
  const organizationId = stringValue(scope.organizationId);
  const spaceId = stringValue(scope.spaceId);
  if (!organizationId || !spaceId) {
    throw new Error("Data Connection operation requires explicit organizationId and spaceId");
  }
  return { organizationId, spaceId };
}

export interface DataConnectionSyncRunListScope extends DataConnectionProjectScope {
  cursor?: DataConnectionSyncRunCursor;
  sourceId?: string;
  syncId?: string;
  /** Internal exclusive completion bound. Paging remains ordered by start time and run ID. */
  finishedAfter?: string;
}

export interface DataConnectionSyncScheduleListScope extends DataConnectionProjectScope {
  cursor?: DataConnectionSyncScheduleCursor;
}

export interface DataConnectionOperationListScope extends DataConnectionProjectScope {
  cursor?: DataConnectionOperationCursor;
}

export interface DataConnectionConnectorAgentListScope extends DataConnectionProjectScope {
  limit?: number;
  cursor?: DataConnectionConnectorAgentCursor;
}

export interface DataConnectionSyncSnapshotListScope extends DataConnectionProjectScope {
  cursor?: DataConnectionSyncSnapshotCursor;
}

export interface DataConnectionScopedRecord {
  projectId?: string | null | undefined;
  resourceId?: string | null | undefined;
  resourceType?: string | null | undefined;
}

const DATA_CONNECTION_APPLICATION_RESOURCE_TYPES = new Set([
  "data-pipeline",
  "runtime-agent",
  "runtime-analysis",
  "runtime-logic",
  "runtime-workshop"
]);

export function dataConnectionProjectScope(
  value: {
    projectId?: unknown;
    resourceId?: unknown;
    resourceType?: unknown;
    branchName?: unknown;
    fallbackBranchNames?: unknown;
    actor?: unknown;
    actorGroups?: unknown;
    organizationId?: unknown;
    spaceId?: unknown;
    unrestricted?: unknown;
    elevation?: unknown;
    sourceAccessMode?: unknown;
  } = {}
): DataConnectionProjectScope {
  const projectId = stringValue(value.projectId);
  const resourceId = stringValue(value.resourceId);
  const resourceType = stringValue(value.resourceType);
  const branchName = stringValue(value.branchName);
  const fallbackBranchNames = stringArrayValue(value.fallbackBranchNames)
    .filter((candidate) => candidate !== branchName);
  const actor = stringValue(value.actor);
  const actorGroups = stringArrayValue(value.actorGroups);
  const organizationId = stringValue(value.organizationId);
  const spaceId = stringValue(value.spaceId);
  const sourceAccessMode = value.sourceAccessMode === "manage"
    ? "manage"
    : value.sourceAccessMode === "operate"
      ? "operate"
      : value.sourceAccessMode === "read"
        ? "read"
        : undefined;
  const elevation = value.elevation && typeof value.elevation === "object" && !Array.isArray(value.elevation)
    ? value.elevation as PlatformProjectAccessOptions["elevation"]
    : undefined;
  const scope: DataConnectionProjectScope = {
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(branchName ? { branchName } : {}),
    ...(fallbackBranchNames.length ? { fallbackBranchNames } : {}),
    ...(actor ? { actor } : {}),
    ...(actorGroups.length ? { actorGroups } : {}),
    ...(organizationId ? { organizationId } : {}),
    ...(spaceId ? { spaceId } : {}),
    ...(value.unrestricted === true ? { unrestricted: true } : {}),
    ...(elevation ? { elevation } : {}),
    ...(sourceAccessMode ? { sourceAccessMode } : {})
  };
  assertProjectAccessElevation(scope);
  return scope;
}

export function dataConnectionArtifactBranchName(
  record: { branchName?: string | null | undefined }
): string {
  return stringValue(record.branchName) || "main";
}

export function dataConnectionArtifactBranchMatches(
  record: { branchName?: string | null | undefined },
  branchName: string
): boolean {
  return dataConnectionArtifactBranchName(record) === (stringValue(branchName) || "main");
}

export function dataConnectionBranchResolutionOrder(
  scope: Pick<DataConnectionProjectScope, "branchName" | "fallbackBranchNames"> = {}
): string[] {
  const currentBranch = stringValue(scope.branchName) || "main";
  return Array.from(new Set([
    currentBranch,
    ...stringArrayValue(scope.fallbackBranchNames).filter((candidate) => candidate !== currentBranch)
  ]));
}

export function dataConnectionProjectScopeMatches(
  record: DataConnectionScopedRecord,
  scope: DataConnectionProjectScope = {}
): boolean {
  return (!scope.projectId || record.projectId === scope.projectId)
    && (!scope.resourceId || record.resourceId === scope.resourceId)
    && (!scope.resourceType || record.resourceType === scope.resourceType);
}

export function dataConnectionProjectScopeTargetsApplicationResource(
  scope: DataConnectionProjectScope = {}
): boolean {
  return Boolean(scope.resourceType && DATA_CONNECTION_APPLICATION_RESOURCE_TYPES.has(scope.resourceType));
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value)
    ? Array.from(new Set(value.map(stringValue).filter(Boolean)))
    : [];
}
