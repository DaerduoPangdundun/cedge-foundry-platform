import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformMaterializationJobRecord } from "../../core/persistence/platform_materialization_persistence.js";
import type { OntologyObjectIndexState } from "#shared/ontology";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "./platform_object_index_security_plan.js";

export interface OntologyObjectIndexReadOptions extends PlatformTenantScope {
  projectId?: string;
  resourceId?: string;
  scope?: "global" | "project" | "all";
}

export interface OntologyObjectIndexReadResult {
  state: OntologyObjectIndexState;
  objectTypes?: Record<string, number>;
}

export interface OntologyObjectIndexRebuildInput {
  ontologyVersionId: string;
  namespace: string;
  tenant?: PlatformTenantScope;
  requestedAt: string;
  createdBy: string;
  reason: string;
  /** Project-bound ontology publications replace only their project projection. */
  projectId?: string;
  expectedSnapshotId?: string | null;
  idempotencyKey?: string;
  approvalId?: string;
}

export interface ObjectIndexProjectionRefreshInput {
  refreshId: string;
  namespace: string;
  tenant?: PlatformTenantScope;
  projectId: string;
  expectedSnapshotId: string;
  approvalId: string;
  requestedAt: string;
  createdBy: string;
  reason: string;
  diagnostics?: string[];
}

export function ontologyObjectIndexRebuildJobId(ontologyVersionId: string): string {
  return `object-index:ontology-version:${ontologyVersionId}`;
}

export function objectIndexProjectionRefreshJobId(refreshId: string): string {
  return `object-index:projection-refresh:${refreshId}`;
}

export function ontologyObjectIndexRebuildJob(
  input: OntologyObjectIndexRebuildInput
): PlatformMaterializationJobRecord {
  const jobId = ontologyObjectIndexRebuildJobId(input.ontologyVersionId);
  return {
    jobId,
    materializationId: jobId,
    kind: "object_index_rebuild",
    status: "queued",
    target: {
      kind: "projection",
      projectionId: "object-index",
      stream: "objects",
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.projectId ? { expectedSnapshotId: input.expectedSnapshotId ?? null } : {}),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      ...(input.approvalId ? { approvalId: input.approvalId } : {})
    },
    trigger: "projection_lag",
    requestedAt: input.requestedAt,
    queuedAt: input.requestedAt,
    updatedAt: input.requestedAt,
    priority: 100,
    createdBy: input.createdBy,
    inputSnapshotId: input.ontologyVersionId,
    progress: {
      phase: "queued",
      current: 0,
      total: 1,
      message: "waiting to rebuild Object Index for the published ontology version"
    },
    diagnostics: [
      `ontologyVersionId=${input.ontologyVersionId}`,
      `reason=${input.reason}`,
      ...(input.projectId ? [`projectId=${input.projectId}`] : [])
    ]
  };
}

export function ontologyObjectIndexRebuildOperation(
  input: OntologyObjectIndexRebuildInput
): PlatformPersistenceWriteOperation {
  return {
    kind: "materialization-job.upsert",
    namespace: input.namespace,
    ...(input.tenant ?? {}),
    job: ontologyObjectIndexRebuildJob(input)
  };
}

export function objectIndexProjectionRefreshOperation(
  input: ObjectIndexProjectionRefreshInput
): PlatformPersistenceWriteOperation {
  const jobId = objectIndexProjectionRefreshJobId(input.refreshId);
  return {
    kind: "materialization-job.upsert",
    namespace: input.namespace,
    ...(input.tenant ?? {}),
    job: {
      jobId,
      materializationId: jobId,
      kind: "object_index_rebuild",
      status: "queued",
      target: {
        kind: "projection",
        projectionId: "object-index",
        stream: "objects",
        projectId: input.projectId,
        expectedSnapshotId: input.expectedSnapshotId,
        idempotencyKey: input.refreshId,
        approvalId: input.approvalId
      },
      trigger: "projection_lag",
      requestedAt: input.requestedAt,
      queuedAt: input.requestedAt,
      updatedAt: input.requestedAt,
      priority: 100,
      createdBy: input.createdBy,
      progress: {
        phase: "queued",
        current: 0,
        total: 1,
        message: "waiting to refresh Object Index after governed source activation"
      },
      diagnostics: [
        `reason=${input.reason}`,
        `projectId=${input.projectId}`,
        `expectedSnapshotId=${input.expectedSnapshotId}`,
        `approvalId=${input.approvalId}`,
        ...(input.diagnostics ?? [])
      ]
    }
  };
}

/**
 * Reads the only authoritative object-count frame: an Object Index snapshot
 * produced by the currently active ontology version. Counts are never copied
 * from an older snapshot or inferred from ontology samples.
 */
export async function readActiveOntologyObjectIndex(
  persistence: PlatformPersistenceService | undefined,
  input: {
    namespace: string;
    options?: OntologyObjectIndexReadOptions;
  }
): Promise<OntologyObjectIndexReadResult> {
  const objectIndex = persistence?.objectIndex;
  const ontologyDefinitions = persistence?.ontologyDefinitions;
  const options = input.options ?? {};
  if (!objectIndex || !ontologyDefinitions?.getActiveVersion) {
    return { state: { status: "unavailable" } };
  }
  const tenant: PlatformTenantScope = {
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {})
  };
  const [activeVersion, snapshot] = await Promise.all([
    ontologyDefinitions.getActiveVersion(input.namespace, tenant),
    objectIndex.getLatestSnapshot(input.namespace, tenant)
  ]);
  if (!activeVersion) {
    return {
      state: {
        status: "unavailable",
        ...(snapshot?.snapshotId ? { snapshotId: snapshot.snapshotId } : {}),
        ...(snapshot?.ontologyVersionId ? { snapshotOntologyVersionId: snapshot.ontologyVersionId } : {}),
        ...(snapshot?.indexedAt ? { indexedAt: snapshot.indexedAt } : {})
      }
    };
  }
  if (snapshot?.ontologyVersionId === activeVersion.versionId) {
    const counts = await objectIndex.countObjectsByType(input.namespace, {
      ...tenant,
      security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.resourceId ? { resourceId: options.resourceId } : {}),
      scope: options.scope ?? (options.projectId ? "project" : "global")
    });
    return {
      state: {
        status: "ready",
        activeOntologyVersionId: activeVersion.versionId,
        snapshotId: snapshot.snapshotId,
        snapshotOntologyVersionId: snapshot.ontologyVersionId,
        indexedAt: snapshot.indexedAt
      },
      objectTypes: counts.objectTypes
    };
  }
  const job = await persistence?.materializations?.getMaterializationJob(
    input.namespace,
    ontologyObjectIndexRebuildJobId(activeVersion.versionId),
    tenant
  );
  return {
    state: {
      status: job?.status === "queued" || job?.status === "running"
        ? "indexing"
        : snapshot
          ? "stale"
          : "unavailable",
      activeOntologyVersionId: activeVersion.versionId,
      ...(snapshot?.snapshotId ? { snapshotId: snapshot.snapshotId } : {}),
      ...(snapshot?.ontologyVersionId ? { snapshotOntologyVersionId: snapshot.ontologyVersionId } : {}),
      ...(snapshot?.indexedAt ? { indexedAt: snapshot.indexedAt } : {})
    }
  };
}

/**
 * Restores the durable publish invariant after a process crash or an upgrade
 * from a runtime that did not enqueue version-bound Object Index rebuilds.
 */
export async function reconcileActiveOntologyObjectIndex(
  persistence: PlatformPersistenceService,
  input: {
    namespace: string;
    tenant?: PlatformTenantScope;
    actor: string;
    now?: string;
  }
): Promise<"ready" | "queued" | "unversioned"> {
  const tenant = input.tenant ?? {};
  const activeVersion = await persistence.ontologyDefinitions?.getActiveVersion?.(input.namespace, tenant);
  if (!activeVersion) return "unversioned";
  const snapshot = await persistence.objectIndex?.getLatestSnapshot(input.namespace, tenant);
  if (snapshot?.ontologyVersionId === activeVersion.versionId) return "ready";

  const job = ontologyObjectIndexRebuildJob({
    ontologyVersionId: activeVersion.versionId,
    namespace: input.namespace,
    tenant,
    requestedAt: input.now ?? new Date().toISOString(),
    createdBy: input.actor,
    reason: "runtime-reconciliation"
  });
  const existing = await persistence.materializations?.getMaterializationJob(input.namespace, job.jobId, tenant);
  if (existing?.status === "queued" || existing?.status === "running") return "queued";
  await persistence.writeBatch([{
    kind: "materialization-job.upsert",
    namespace: input.namespace,
    ...tenant,
    job
  }]);
  return "queued";
}
