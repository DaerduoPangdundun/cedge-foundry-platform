import { createHash } from "node:crypto";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorRunRecord
} from "#shared/data-connection";

export function dataConnectionMirroredDatasetDeleteEventFromRow(
  row: DataConnectionMirroredDatasetRowRecord,
  run: DataConnectionSourceMirrorRunRecord
): DataConnectionMirroredDatasetRowEventRecord {
  const committedAt = run.finishedAt || run.startedAt;
  const contentDigest = dataConnectionMirrorEventDigest({
    operation: "delete",
    rowId: row.rowId,
    priorContentDigest: row.contentDigest
  });
  return {
    eventId: `mirrored-row-event:${dataConnectionMirrorEventDigest(`${run.runId}:${row.rowId}:delete:${row.contentDigest}`).slice(0, 32)}`,
    rowId: row.rowId,
    mirrorId: run.mirrorId,
    runId: run.runId,
    ...(row.projectId ?? run.projectId ? { projectId: row.projectId ?? run.projectId } : {}),
    ...(row.resourceId ?? run.resourceId ? { resourceId: row.resourceId ?? run.resourceId } : {}),
    ...(row.resourceType ?? run.resourceType ? { resourceType: row.resourceType ?? run.resourceType } : {}),
    sourceId: row.sourceId || run.sourceId,
    ...(row.sourceInstanceId ?? run.sourceInstanceId
      ? { sourceInstanceId: row.sourceInstanceId ?? run.sourceInstanceId }
      : {}),
    sourcePrimaryKey: row.sourcePrimaryKey,
    operation: "delete",
    ...(row.targetDatasetId ?? run.targetDatasetId
      ? { targetDatasetId: row.targetDatasetId ?? run.targetDatasetId }
      : {}),
    ...(row.targetObjectTypeId ?? run.targetObjectTypeId
      ? { targetObjectTypeId: row.targetObjectTypeId ?? run.targetObjectTypeId }
      : {}),
    ...(run.schemaVersion ?? row.schemaVersion ? { schemaVersion: run.schemaVersion ?? row.schemaVersion } : {}),
    ...(run.schemaDigest ?? row.schemaDigest ? { schemaDigest: run.schemaDigest ?? row.schemaDigest } : {}),
    contentDigest,
    payload: {},
    committedAt,
    ingestedAt: committedAt,
    deletedAt: committedAt,
    ...(row.security ?? run.security
      ? { security: cloneDataConnectionMirrorSecurity(row.security ?? run.security!) }
      : {}),
    diagnostics: Array.from(new Set([
      ...row.diagnostics,
      "Row deleted because it was absent from the latest SNAPSHOT transaction."
    ])),
    provenance: {
      provider: "source_mirror",
      registryVersion: run.provenance.registryVersion ?? row.provenance.registryVersion,
      sourceSystem: run.provenance.sourceSystem,
      schemaGovernance: run.provenance.schemaGovernance ?? row.provenance.schemaGovernance
    }
  };
}

export function dataConnectionMirrorEventDigest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function cloneDataConnectionMirrorSecurity<T extends NonNullable<DataConnectionMirroredDatasetRowRecord["security"]>>(
  security: T
): T {
  return {
    ...(security.policyId ? { policyId: security.policyId } : {}),
    markings: [...security.markings],
    ...(security.read ? { read: { actors: [...security.read.actors], groups: [...security.read.groups] } } : {}),
    ...(security.operate ? { operate: { actors: [...security.operate.actors], groups: [...security.operate.groups] } } : {}),
    ...(security.manage ? { manage: { actors: [...security.manage.actors], groups: [...security.manage.groups] } } : {})
  } as T;
}
