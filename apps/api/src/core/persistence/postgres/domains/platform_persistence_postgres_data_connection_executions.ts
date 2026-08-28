import pg from "pg";
import type {
  DataConnectionOperationRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import type {
  DataConnectionOperationUpsertOperation,
  DataConnectionSourceMirrorRunUpsertOperation,
  DataConnectionSyncRunUpsertOperation,
  DataConnectionSyncSnapshotUpsertOperation
} from "../../platform_persistence_extensions.js";
import type {
  PlatformExecutionKindDefinition,
  PlatformExecutionUpsert
} from "../../../../platform/executions/platform_execution_kernel.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";

import { registerPostgresPlatformExecutionKind } from "./platform_persistence_postgres_execution_kernel.js";

export const DATA_CONNECTION_OPERATION_EXECUTION_KIND = "platform.data-connection.operation";
export const DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND = "platform.data-connection.sync-run";
export const DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND = "platform.data-connection.sync-snapshot";
export const DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND = "platform.data-connection.source-mirror-run";

export type DataConnectionExecutionKind =
  | typeof DATA_CONNECTION_OPERATION_EXECUTION_KIND
  | typeof DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND
  | typeof DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND
  | typeof DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND;

export function dataConnectionOperationExecutionId(operationId: string): string {
  return `data-connection/operation/${operationId}`;
}

export function dataConnectionSyncRunExecutionId(runId: string): string {
  return `data-connection/sync-run/${runId}`;
}

export function dataConnectionSyncSnapshotExecutionId(snapshotId: string): string {
  return `data-connection/sync-snapshot/${snapshotId}`;
}

export function dataConnectionSourceMirrorRunExecutionId(runId: string): string {
  return `data-connection/source-mirror-run/${runId}`;
}

export function dataConnectionOperationExecutionInput(
  operation: DataConnectionOperationUpsertOperation
): PlatformExecutionUpsert<DataConnectionOperationRecord> {
  const record = operation.operation;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: dataConnectionOperationExecutionId(record.operationId),
    kindId: DATA_CONNECTION_OPERATION_EXECUTION_KIND,
    projectId: record.projectId,
    resourceId: record.resourceId,
    correlationId: record.targetId,
    status: record.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: record.createdAt,
    startedAt: record.createdAt,
    finishedAt: record.finishedAt,
    body: record,
    metadata: {
      owner: "data-connection",
      resourceType: record.resourceType,
      operationType: record.operationType,
      targetKind: record.targetKind,
      targetId: record.targetId,
      sourceId: record.sourceId
    },
    changedAt: record.finishedAt,
    changedBy: record.provenance.requestedBy
  };
}

export function dataConnectionSyncRunExecutionInput(
  operation: DataConnectionSyncRunUpsertOperation
): PlatformExecutionUpsert<DataConnectionSyncRunRecord> {
  const run = operation.run;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: dataConnectionSyncRunExecutionId(run.runId),
    kindId: DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND,
    projectId: run.projectId,
    resourceId: run.resourceId,
    correlationId: run.syncId,
    status: run.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: run.startedAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    body: run,
    metadata: {
      owner: "data-connection",
      resourceType: run.resourceType,
      sourceId: run.sourceId,
      sourceInstanceId: run.sourceInstanceId,
      snapshotId: run.snapshotId,
      mode: run.mode
    },
    changedAt: run.finishedAt
  };
}

export function dataConnectionSyncSnapshotExecutionInput(
  operation: DataConnectionSyncSnapshotUpsertOperation
): PlatformExecutionUpsert<DataConnectionSyncSnapshot> {
  const snapshot = operation.snapshot;
  const attemptBody = { ...snapshot };
  delete attemptBody.artifacts;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: dataConnectionSyncSnapshotExecutionId(snapshot.snapshotId),
    kindId: DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND,
    projectId: snapshot.projectId,
    resourceId: snapshot.resourceId,
    correlationId: snapshot.syncId,
    status: snapshot.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: snapshot.startedAt,
    startedAt: snapshot.startedAt,
    finishedAt: snapshot.finishedAt,
    body: snapshot,
    attemptBody,
    metadata: {
      owner: "data-connection",
      resourceType: snapshot.resourceType,
      runId: snapshot.runId,
      sourceId: snapshot.sourceId,
      sourceInstanceId: snapshot.sourceInstanceId,
      mode: snapshot.mode,
      schemaDigest: snapshot.schemaDigest,
      contentDigest: snapshot.contentDigest
    },
    changedAt: snapshot.finishedAt
  };
}

export function dataConnectionSourceMirrorRunExecutionInput(
  operation: DataConnectionSourceMirrorRunUpsertOperation
): PlatformExecutionUpsert<DataConnectionSourceMirrorRunRecord> {
  const run = operation.run;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: dataConnectionSourceMirrorRunExecutionId(run.runId),
    kindId: DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND,
    projectId: run.projectId,
    resourceId: run.resourceId,
    correlationId: run.mirrorId,
    status: run.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: run.startedAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    body: run,
    metadata: {
      owner: "data-connection",
      resourceType: run.resourceType,
      sourceId: run.sourceId,
      sourceInstanceId: run.sourceInstanceId,
      mode: run.mode,
      targetDatasetId: run.targetDatasetId,
      targetObjectTypeId: run.targetObjectTypeId,
      schemaDigest: run.schemaDigest
    },
    changedAt: run.finishedAt ?? run.startedAt
  };
}

export async function registerDataConnectionExecutionKind(
  client: pg.PoolClient,
  operation: { namespace: string } & PlatformTenantScope,
  kindId: DataConnectionExecutionKind,
  updatedAt: string
): Promise<void> {
  await registerPostgresPlatformExecutionKind(client, {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    ...dataConnectionExecutionKindDefinition(kindId),
    updatedAt
  });
}

export async function registerDataConnectionExecutionKindsForOperations<
  T extends
    | DataConnectionOperationUpsertOperation
    | DataConnectionSyncRunUpsertOperation
    | DataConnectionSyncSnapshotUpsertOperation
    | DataConnectionSourceMirrorRunUpsertOperation
>(
  client: pg.PoolClient,
  operations: T[],
  kindId: DataConnectionExecutionKind,
  updatedAt: (operation: T) => string
): Promise<void> {
  const scopes = new Map<string, T>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    scopes.set(`${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`, operation);
  }
  for (const operation of scopes.values()) {
    await registerDataConnectionExecutionKind(client, operation, kindId, updatedAt(operation));
  }
}

function dataConnectionExecutionKindDefinition(
  kindId: DataConnectionExecutionKind
): Omit<PlatformExecutionKindDefinition, keyof PlatformTenantScope | "namespace" | "updatedAt"> {
  if (kindId === DATA_CONNECTION_OPERATION_EXECUTION_KIND) {
    return {
      kindId,
      displayName: "Data Connection operation",
      description: "Canonical connector and registry operation execution.",
      scope: "mixed",
      lifecycle: "task",
      allowedStatuses: ["queued", "completed", "blocked"],
      terminalStatuses: ["completed", "blocked"],
      defaultMaxAttempts: 1,
      jsonSchema: { type: "object", required: ["operationId", "operationType", "status", "createdAt", "finishedAt"] },
      metadata: { owner: "data-connection", correlation: "targetId" }
    };
  }
  if (kindId === DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND) {
    return {
      kindId,
      displayName: "Data Connection source mirror run",
      description: "Canonical source-mirror execution and immutable terminal evidence.",
      scope: "mixed",
      lifecycle: "run",
      allowedStatuses: ["queued", "running", "completed", "failed", "canceled"],
      terminalStatuses: ["completed", "failed", "canceled"],
      defaultMaxAttempts: 1,
      jsonSchema: { type: "object", required: ["runId", "mirrorId", "sourceId", "status", "startedAt"] },
      metadata: { owner: "data-connection", correlation: "mirrorId" }
    };
  }
  const snapshot = kindId === DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND;
  return {
    kindId,
    displayName: snapshot ? "Data Connection sync snapshot" : "Data Connection sync run",
    description: snapshot
      ? "Canonical durable output of a Data Connection sync execution."
      : "Canonical Data Connection sync execution.",
    scope: "mixed",
    lifecycle: snapshot ? "task" : "run",
    allowedStatuses: ["queued", "completed", "blocked"],
    terminalStatuses: ["completed", "blocked"],
    defaultMaxAttempts: 1,
    jsonSchema: {
      type: "object",
      required: snapshot
        ? ["snapshotId", "runId", "syncId", "sourceId", "status", "startedAt", "finishedAt"]
        : ["runId", "syncId", "sourceId", "status", "startedAt", "finishedAt"]
    },
    metadata: { owner: "data-connection", correlation: "syncId" }
  };
}
