import type { DataConnectionSourceMirrorRunRecord } from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  DataConnectionMirrorGenerationChanges,
  DataConnectionMirrorGenerationIdentity,
  DataConnectionMirrorGenerationPersistence,
  DataConnectionMirrorGenerationSummary
} from "../storage/data_connection_mirror_generation_persistence.js";

export function mirrorGenerationWasPublished(generation: Pick<DataConnectionMirrorGenerationSummary, "status"> | null | undefined): boolean {
  return generation?.status === "published" || generation?.status === "retired";
}

export async function findPublishedMirrorRun(
  persistence: Pick<PlatformPersistenceService, "dataConnectionAudit">,
  scope: DataConnectionMirrorGenerationIdentity,
  expected: DataConnectionSourceMirrorRunRecord,
  expectedRows: number
): Promise<DataConnectionSourceMirrorRunRecord | undefined> {
  const receipt = await persistence.dataConnectionAudit?.listSourceMirrorRunsPage(scope.namespace, {
    organizationId: scope.organizationId, spaceId: scope.spaceId, mirrorId: scope.mirrorId, runId: expected.runId,
    projectId: expected.projectId, resourceId: expected.resourceId, status: "completed", limit: 1
  });
  const run = receipt?.runs[0];
  if (run && (run.runId !== expected.runId || run.mirrorId !== scope.mirrorId
    || run.projectId !== expected.projectId || run.resourceId !== expected.resourceId || run.resourceType !== expected.resourceType
    || run.targetDatasetId !== expected.targetDatasetId || run.targetObjectTypeId !== expected.targetObjectTypeId
    || run.status !== "completed" || run.rowsMirrored !== expectedRows)) {
    throw new Error(`Mirror generation ${scope.generationId} has a conflicting run receipt.`);
  }
  return run;
}

export async function mirrorPublicationCounts(
  generations: DataConnectionMirrorGenerationPersistence,
  scope: DataConnectionMirrorGenerationIdentity & { deletedAt: string },
  sealed: DataConnectionMirrorGenerationSummary,
  observed: DataConnectionMirrorGenerationChanges,
  resumedSealed: boolean
): Promise<DataConnectionMirrorGenerationChanges & { reobservedUnchanged: number }> {
  const changes = resumedSealed || totalObserved(observed) !== sealed.stagedRowCount
    ? await generations.summarizeChanges(scope)
    : observed;
  const reobservedUnchanged = sealed.publishEventCount - changes.insertedRows - changes.updatedRows - changes.deletedRows;
  if (totalObserved(changes) !== sealed.expectedRowCount || reobservedUnchanged < 0 || reobservedUnchanged > changes.unchangedRows) {
    throw new Error(`Mirror generation ${scope.generationId} counts do not match its sealed rows and events.`);
  }
  return { ...changes, reobservedUnchanged };
}

export async function confirmMirrorPublication(
  generations: DataConnectionMirrorGenerationPersistence,
  pending: readonly DataConnectionMirrorGenerationIdentity[]
): Promise<boolean> {
  const confirmations = await Promise.allSettled(pending.map(scope => generations.read(scope)));
  return confirmations.every(confirmation => confirmation.status === "fulfilled" && mirrorGenerationWasPublished(confirmation.value));
}

function totalObserved(changes: DataConnectionMirrorGenerationChanges): number {
  return changes.insertedRows + changes.updatedRows + changes.unchangedRows;
}
