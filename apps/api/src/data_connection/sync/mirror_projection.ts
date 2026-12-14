import {emptyMirrorProjectionResult} from './mirror_projection_empty_result.js';
import { digest, stableDigest, stableJsonValue } from './mirror_projection_digest.js';
import { mirrorArtifactRowIdentity } from './mirror_projection_artifact_row.js';
import { createHash } from "node:crypto";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirrorSchemaChangeSummary,
  DataConnectionMirrorSchemaGovernance,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSyncArtifact,
  DataConnectionSyncConfiguration,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  createPlatformDatasetKernelDataConnectionActiveViewDigestAccumulator,
  platformDatasetKernelStreamingTransactionProjection
} from "#shared/platform-dataset-kernel";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import { platformDatasetKernelStreamingProjectionPublishWriteOperations } from "../../core/persistence/platform_dataset_kernel_streaming_projection_writer.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror
} from "#shared/platform-mirror-kernel";
import { DATA_CONNECTION_AUDIT_AREA } from "../storage/audit_store.js";
import { dataConnectionMirrorSchemaReviewFromRun } from "../storage/mirror_schema_review_store.js";
import {
  dataConnectionSourceMirrorModeForTransactionType,
  dataConnectionSyncTransactionType
} from "./transaction_type.js";
import {
  dataConnectionMirrorSchemaSnapshotFromRun,
  dataConnectionSourceMirrorCheckpointFromRun,
  dataConnectionSourceMirrorFromRun
} from "../storage/source_mirror_store.js";
import {
  type DataConnectionMirrorOntologyDefinitionProjection,
  mirroredDatasetOntologyDefinitionsFromSnapshot
} from "./mirror_projection_ontology.js";
import { ontologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import { dataConnectionMirrorOutputResourceId } from "./materialization_identity.js";
import { loadPreviousDataConnectionSourceMirrors } from "./mirror_projection_reads.js";
import { dataConnectionPersistenceOperationsWithoutNul } from "./mirror_projection_payload.js";
import { confirmMirrorPublication, findPublishedMirrorRun, mirrorGenerationWasPublished, mirrorPublicationCounts } from "./mirror_projection_recovery.js";
import type { DataConnectionMirrorGenerationIdentity } from "../storage/data_connection_mirror_generation_persistence.js";
import type { DataConnectionConnectorArtifactStore } from "../connectors/connector_artifact_store.js";
import { mirrorObjectIndexRefreshOperations } from "./mirror_object_index_refresh.js";

const DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_KIND = "data_connection.mirror_output_dataset";
const DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_VERSION = 1;
const DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE = "dataset";
const DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_EVENTS = 250;
const DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_BYTES = 8 * 1024 * 1024;
const DATA_CONNECTION_MIRROR_GENERATION_RECORD_MAX_BYTES = 12 * 1024 * 1024;

export interface DataConnectionMirrorProjectionOptions {
  /** Cancellation can stop staging until the atomic publication batch is dispatched. */
  signal?: AbortSignal;
  /** Authenticated orchestration actor, never supplied by connector artifacts. */
  executionActor?: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  organizationId?: string;
  spaceId?: string;
  atomicOperations?: PlatformPersistenceWriteOperation[];
  artifactStore?: DataConnectionConnectorArtifactStore;
}

export interface DataConnectionMirrorProjectionResult {
  mirrorRuns: DataConnectionSourceMirrorRunRecord[];
  rowEvents: DataConnectionMirroredDatasetRowEventRecord[];
  ontologyDefinitions: DataConnectionMirrorOntologyDefinitionProjection[];
  summary: {
    mirrorRuns: number;
    rowEvents: number;
    ontologyDefinitions: number;
    rowsMirrored: number;
    bytesMirrored: number;
  };
}

export async function writeDataConnectionSyncMirrorProjections(
  registry: DataConnectionRegistryResponse,
  runs: DataConnectionSyncRunRecord[],
  snapshots: DataConnectionSyncSnapshot[],
  options: DataConnectionMirrorProjectionOptions = {}
): Promise<DataConnectionMirrorProjectionResult> {
  options.signal?.throwIfAborted();
  if (!options.persistence) {
    if (options.atomicOperations?.length) {
      throw new Error("Data Connection sync persistence is required for atomic run and mirror commits");
    }
    return emptyMirrorProjectionResult();
  }

  const referenceArtifacts = snapshots.flatMap((snapshot) => snapshot.artifacts ?? [])
    .filter((artifact) => artifact.rowDataReference);
  if (referenceArtifacts.length) {
    return writeReferencedDataConnectionSyncMirrorProjections(registry, runs, snapshots, options);
  }
  const runById = new Map(runs.map((run) => [run.runId, run]));
  const hasInlineMirrorArtifacts = snapshots.some((snapshot) => {
    const run = runById.get(snapshot.runId);
    return Boolean(
      run
      && shouldMirrorSyncRun(run, snapshot)
      && (snapshot.artifacts ?? []).some((artifact) => !artifact.rowDataReference)
    );
  });
  if (hasInlineMirrorArtifacts) {
    throw new Error(
      "Data Connection mirror publication requires reference-backed streaming artifacts; inline full-row snapshots are no longer a production write path."
    );
  }
  try {
    await options.persistence.writeBatch(dataConnectionPersistenceOperationsWithoutNul(options.atomicOperations ?? []));
  } catch (error) {
    rethrowConfiguredPersistenceError(
      options.persistence,
      error,
      "Persist Data Connection sync run and mirror projections"
    );
    throw error;
  }
  return emptyMirrorProjectionResult();
}

async function writeReferencedDataConnectionSyncMirrorProjections(
  registry: DataConnectionRegistryResponse,
  runs: DataConnectionSyncRunRecord[],
  snapshots: DataConnectionSyncSnapshot[],
  options: DataConnectionMirrorProjectionOptions
): Promise<DataConnectionMirrorProjectionResult> {
  const persistence = options.persistence!;
  const { signal } = options;
  const generations = persistence.dataConnectionMirrorGenerations;
  if (!generations || !options.artifactStore) {
    throw new Error("Reference-backed mirror publication requires the generation persistence domain and connector artifact store.");
  }
  const namespace = persistenceNamespace(options.storage?.namespace);
  const tenant = dataConnectionMirrorProjectionTenant(options);
  const sourceById = new Map(registry.sources.map((source) => [source.id, source]));
  const snapshotByRunId = new Map(snapshots.map((snapshot) => [snapshot.runId, snapshot]));
  const work: Array<{
    source: DataConnectionSource;
    run: DataConnectionSyncRunRecord;
    snapshot: DataConnectionSyncSnapshot;
    mirrorId: string;
  }> = [];
  for (const run of runs) {
    const source = sourceById.get(run.sourceId);
    const snapshot = snapshotByRunId.get(run.runId);
    if (!source || !snapshot || !shouldMirrorSyncRun(run, snapshot)) continue;
    for (const slice of dataConnectionMirrorProjectionSlices(run, snapshot)) {
      const outputRun = dataConnectionSyncRunWithMirrorOutputBinding(slice.run, slice.outputObjectTypeId);
      const boundSnapshot = dataConnectionSyncSnapshotWithMirrorOutputBinding(slice.snapshot, outputRun);
      const configuredSync = registry.syncs.find((candidate) =>
        candidate.id === outputRun.syncId || candidate.connectorSyncId === outputRun.syncId
      );
      if (configuredSync?.configuration?.timestampWithoutTimezone) {
        throw new Error("Reference-backed mirror publication requires timestamp normalization in the connector stream; inline post-processing is disabled.");
      }
      const artifacts = boundSnapshot.artifacts ?? [];
      if (!artifacts.length || artifacts.some((artifact) => !artifact.rowDataReference || (artifact.rows?.length ?? 0) > 0)) {
        throw new Error(`Mirror run ${outputRun.runId} must contain only reference-backed row artifacts.`);
      }
      work.push({ source, run: outputRun, snapshot: boundSnapshot, mirrorId: dataConnectionMirrorId(outputRun) });
    }
  }
  if (!work.length) {
    await persistence.writeBatch(dataConnectionPersistenceOperationsWithoutNul(options.atomicOperations ?? []));
    return emptyMirrorProjectionResult();
  }

  const preliminaryRuns = work.map(({ source, run, snapshot, mirrorId }) =>
    dataConnectionSourceMirrorRunFromSyncRun(
      registry,
      source,
      run,
      snapshot,
      mirrorId,
      mirrorSchemaGovernance(registry, source, run, snapshot, mirrorId)
    )
  );
  const previousMirrors = await loadPreviousDataConnectionSourceMirrors(
    namespace,
    preliminaryRuns,
    persistence.dataConnectionAudit,
    tenant
  );
  const completedRuns: DataConnectionSourceMirrorRunRecord[] = [];
  const ontologyDefinitions: DataConnectionMirrorOntologyDefinitionProjection[] = [];
  const finalOperations: PlatformPersistenceWriteOperation[] = [];
  const pending: Array<{ scope: DataConnectionMirrorGenerationIdentity; staging: boolean }> = [];
  let commitAttempted = false;
  let totalPublishEvents = 0;
  let totalRows = 0;
  let totalBytes = 0;
  try {
    for (const item of work) {
      signal?.throwIfAborted();
      let governance = mirrorSchemaGovernance(
        registry,
        item.source,
        item.run,
        item.snapshot,
        item.mirrorId,
        previousMirrors.get(item.mirrorId)
      );
      let baseRun = dataConnectionSourceMirrorRunFromSyncRun(
        registry, item.source, item.run, item.snapshot, item.mirrorId, governance
      );
      if (baseRun.mode !== "snapshot") {
        throw new Error(`Immutable mirror generations currently accept snapshot runs only; ${baseRun.mode} must use a dedicated append log.`);
      }
      const artifacts = item.snapshot.artifacts ?? [];
      const references = artifacts.map((artifact) => artifact.rowDataReference!);
      const expectedRows = references.reduce((sum, reference) => sum + reference.rowCount, 0);
      if (expectedRows !== item.snapshot.rows) {
        throw new Error(`Mirror run ${item.run.runId} reference row count does not match its snapshot contract.`);
      }
      const generationId = `mirror-generation:${digest({
        mirrorId: item.mirrorId,
        runId: item.run.runId,
        references
      }).slice(0, 40)}`;
      const generationScope = { ...tenant, namespace, mirrorId: item.mirrorId, generationId };
      const persisted = await generations.read(generationScope);
      if (!persisted && await findPublishedMirrorRun(persistence, generationScope, baseRun, expectedRows)) {
        throw new Error(`Mirror run ${baseRun.runId} is already published with a different or retired generation.`);
      }
      const approvedSchemaReview = mirrorGenerationWasPublished(persisted)
        ? undefined
        : await assertDataConnectionMirrorGenerationGovernance(persistence, namespace, baseRun, governance, tenant);
      if (approvedSchemaReview) {
        governance = {
          ...governance,
          publication: {
            ...governance.publication,
            reviewState: "schema_changed_review_approved",
            reason: "The changed mirror schema was explicitly approved before generation publication."
          }
        };
        baseRun = dataConnectionSourceMirrorRunFromSyncRun(
          registry, item.source, item.run, item.snapshot, item.mirrorId, governance
        );
      }
      const sourceFinishedAt = item.run.finishedAt || item.snapshot.finishedAt;
      const generationStartedAt = Date.now();
      const createdAt = new Date(generationStartedAt).toISOString();
      const expiresAt = new Date(generationStartedAt + 24 * 60 * 60 * 1000).toISOString();
      const manifestDigest = digest(references);
      signal?.throwIfAborted();
      const begin = await generations.begin({
        ...generationScope,
        runId: item.run.runId,
        targetDatasetId: baseRun.targetDatasetId ?? baseRun.mirrorId,
        ...(baseRun.targetObjectTypeId ? { targetObjectTypeId: baseRun.targetObjectTypeId } : {}),
        expectedRowCount: expectedRows,
        artifactSha256: manifestDigest,
        artifactSizeBytes: references.reduce((sum, reference) => sum + reference.sizeBytes, 0),
        createdAt,
        expiresAt
      });
      if (mirrorGenerationWasPublished(begin)) {
        const recordedRun = await findPublishedMirrorRun(persistence, generationScope, baseRun, expectedRows);
        if (!recordedRun) throw new Error(`Published Mirror generation ${generationId} has no matching run receipt.`);
        const recordedGovernance = recordedRun.provenance.schemaGovernance;
        const ontology = recordedGovernance && mirroredDatasetOntologyDefinitionsFromSnapshot(
          registry, item.source, item.run, item.snapshot, item.mirrorId, recordedGovernance
        );
        if (ontology) ontologyDefinitions.push(ontology);
        completedRuns.push(recordedRun);
        totalPublishEvents += begin.publishEventCount;
        totalRows += expectedRows;
        totalBytes += recordedRun.bytesMirrored ?? 0;
        continue;
      }

      const resumedSealed = begin.status === "sealed";
      const generation = { scope: generationScope, staging: !resumedSealed };
      pending.push(generation);
      const activeView = createPlatformDatasetKernelDataConnectionActiveViewDigestAccumulator();
      let inserted = 0;
      let updated = 0;
      let unchanged = 0;
      let deleted = 0;
      let bytesMirrored = 0;
      let sourceRowIndex = 0;
      let batch: DataConnectionMirroredDatasetRowEventRecord[] = [];
      let batchBytes = 0;
      const flush = async () => {
        signal?.throwIfAborted();
        if (!batch.length) return;
        const rowBatch = { ...generationScope, events: batch };
        if (resumedSealed) {
          await generations.verifySealedRows(rowBatch);
        } else {
          const staged = await generations.stageRows(rowBatch);
          inserted += staged.insertedRows;
          updated += staged.updatedRows;
          unchanged += staged.unchangedRows;
        }
        signal?.throwIfAborted();
        batch = [];
        batchBytes = 0;
      };
      for (const artifact of artifacts) {
        signal?.throwIfAborted();
        let artifactRowIndex = 0;
        for await (const referencedRow of options.artifactStore.readRows(artifact.rowDataReference!, { signal })) {
          signal?.throwIfAborted();
          if (referencedRow.changeOperation === "delete") {
            throw new Error(`Snapshot artifact ${artifact.artifactId} contains a delete row; absence is the only delete authority for generations.`);
          }
          const event = mirroredDatasetRowEventFromArtifactRow(
            registry,
            item.source,
            item.run,
            item.snapshot,
            artifact,
            item.mirrorId,
            governance,
            referencedRow.row ?? [],
            artifactRowIndex,
            referencedRow.rowKey,
            referencedRow.changeOperation,
            referencedRow.payload
          );
          activeView.add(event.rowId, event.contentDigest);
          const payloadBytes = Buffer.byteLength(JSON.stringify(event.payload), "utf8");
          bytesMirrored += payloadBytes;
          artifactRowIndex += 1;
          sourceRowIndex += 1;
          const eventBytes = Buffer.byteLength(JSON.stringify(event), "utf8");
          if (eventBytes > DATA_CONNECTION_MIRROR_GENERATION_RECORD_MAX_BYTES) {
            throw new Error(
              `Mirror row ${event.rowId} exceeds the ${DATA_CONNECTION_MIRROR_GENERATION_RECORD_MAX_BYTES}-byte generation record limit.`
            );
          }
          if (batch.length && batchBytes + eventBytes > DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_BYTES) {
            await flush();
          }
          batch.push(event);
          batchBytes += eventBytes;
          if (
            batch.length >= DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_EVENTS
            || batchBytes >= DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_BYTES
          ) await flush();
        }
        if (artifactRowIndex !== artifact.rowDataReference!.rowCount) {
          throw new Error(`Mirror artifact ${artifact.artifactId} yielded ${artifactRowIndex} rows after declaring ${artifact.rowDataReference!.rowCount}.`);
        }
      }
      await flush();
      if (sourceRowIndex !== expectedRows || activeView.rowCount !== expectedRows) {
        throw new Error(`Mirror generation ${generationId} did not stage its complete active view.`);
      }
      if (!resumedSealed) {
        let deleteCursor: { rowId: string } | undefined;
        do {
          signal?.throwIfAborted();
          const stagedDeletes = await generations.stageDeletes({
            ...generationScope,
            deletedAt: sourceFinishedAt,
            publicationSchema: {
              schemaVersion: baseRun.schemaVersion,
              schemaDigest: baseRun.schemaDigest,
              provenance: baseRun.provenance
            },
            ...(deleteCursor ? { cursor: deleteCursor } : {}),
            limit: 1_000
          });
          deleted += stagedDeletes.deletedRows;
          deleteCursor = stagedDeletes.nextCursor;
        } while (deleteCursor);
      }
      signal?.throwIfAborted();
      generation.staging = false;
      const sealed = await generations.seal({
        ...generationScope,
        activeViewContentDigest: activeView.contentDigest(),
        sealedAt: new Date().toISOString()
      });
      signal?.throwIfAborted();
      const changes = await mirrorPublicationCounts(generations, { ...generationScope, deletedAt: sourceFinishedAt }, sealed, {
        insertedRows: inserted, updatedRows: updated, unchangedRows: unchanged, deletedRows: deleted
      }, resumedSealed);
      const completedRun: DataConnectionSourceMirrorRunRecord = {
        ...baseRun,
        rowsMirrored: activeView.rowCount,
        bytesMirrored,
        changesInserted: changes.insertedRows,
        changesUpdated: changes.updatedRows,
        changesDeleted: changes.deletedRows,
        diagnostics: Array.from(new Set([
          ...baseRun.diagnostics,
          `${changes.unchangedRows} rows were unchanged relative to generation ${begin.baseGenerationId ?? "empty"}.`,
          ...(changes.reobservedUnchanged > 0
            ? [`Published ${changes.reobservedUnchanged} current observations of unchanged rows with missing prior event evidence.`]
            : []),
          `Published through immutable generation ${generationId}.`
        ]))
      };
      const ontology = mirroredDatasetOntologyDefinitionsFromSnapshot(
        registry, item.source, item.run, item.snapshot, item.mirrorId, governance
      );
      if (ontology) ontologyDefinitions.push(ontology);
      const projectionBase = platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror(
        [],
        [],
        { generatedAt: sourceFinishedAt, mirrorRun: completedRun, transactionId: completedRun.runId }
      );
      if (!projectionBase) throw new Error(`Dataset Kernel projection could not be built for generation ${generationId}.`);
      const baseTransaction = projectionBase.projection.transactions[0]!;
      const streamingProjection = platformDatasetKernelStreamingTransactionProjection({
        provider: "data_connection_mirror",
        generatedAt: sourceFinishedAt,
        transaction: {
          ...baseTransaction,
          metrics: {
            ...baseTransaction.metrics,
            rowCount: sealed.publishEventCount,
            byteCount: bytesMirrored
          }
        },
        activeView: {
          ...projectionBase.projection.activeView,
          rowCount: activeView.rowCount,
          contentDigest: activeView.contentDigest(),
          transactionId: completedRun.runId,
          transactionCommittedAt: completedRun.finishedAt
        },
        rowEventSummary: {
          count: sealed.publishEventCount,
          ...(sealed.publishEventCount > 0 && sealed.rowEventRecordIdsDigest
            ? { recordIdsDigest: sealed.rowEventRecordIdsDigest }
            : {})
        },
        ...(projectionBase.projection.schemaGovernance
          ? { schemaGovernance: projectionBase.projection.schemaGovernance }
          : {}),
        lineage: projectionBase.projection.lineage
      });
      finalOperations.push(
        {
          kind: "data-connection.mirror-generation.activate",
          ...tenant,
          namespace,
          mirrorId: item.mirrorId,
          generationId,
          ...(begin.baseGenerationId ? { expectedBaseGenerationId: begin.baseGenerationId } : {}),
          activatedAt: new Date().toISOString()
        },
        ...dataConnectionMirrorMetadataWriteOperations(
          namespace,
          { mirrorRuns: [completedRun], ontologyDefinitions: ontology ? [ontology] : [] },
          tenant
        ).filter((operation) => !approvedSchemaReview
          || operation.kind !== "data-connection.mirror-schema-review.upsert"),
        ...platformDatasetKernelStreamingProjectionPublishWriteOperations(streamingProjection, {
          namespace,
          ...tenant,
          dataConnectionRowEventStorage: "mirror_event_reference"
        })
      );
      completedRuns.push(completedRun);
      totalPublishEvents += sealed.publishEventCount;
      totalRows += activeView.rowCount;
      totalBytes += bytesMirrored;
    }
    if (pending.length) {
      if (pending.length !== work.length) throw new Error("A Mirror publication batch mixes completed and unpublished generations.");
      const operations = dataConnectionPersistenceOperationsWithoutNul([
        ...(options.atomicOperations ?? []),
        ...finalOperations,
        ...await mirrorObjectIndexRefreshOperations(persistence, namespace, tenant, completedRuns, options.executionActor)
      ]);
      // Once dispatched, only the durable receipt can determine the outcome.
      signal?.throwIfAborted();
      commitAttempted = true;
      await persistence.writeBatch(operations);
    }
  } catch (error) {
    if (!commitAttempted) {
      await Promise.allSettled(pending.filter(generation => generation.staging).map((generation) => generations.abort({
        ...generation.scope,
        abortedAt: new Date().toISOString()
      })));
      throw error;
    }
    if (!await confirmMirrorPublication(generations, pending.map(generation => generation.scope))) throw error;
  }
  return {
    mirrorRuns: completedRuns,
    rowEvents: [],
    ontologyDefinitions,
    summary: {
      mirrorRuns: completedRuns.length,
      rowEvents: totalPublishEvents,
      ontologyDefinitions: ontologyDefinitions.length,
      rowsMirrored: totalRows,
      bytesMirrored: totalBytes
    }
  };
}

async function assertDataConnectionMirrorGenerationGovernance(
  persistence: PlatformPersistenceService,
  namespace: string,
  run: DataConnectionSourceMirrorRunRecord,
  governance: DataConnectionMirrorSchemaGovernance,
  tenant: PlatformTenantScope
): Promise<boolean> {
  const reviewRequired = governance.publication.reviewState === "schema_changed_review_recommended";
  const audit = persistence.dataConnectionAudit;
  if (!audit) {
    if (!reviewRequired) return false;
    throw mirrorGenerationGovernanceConflict(
      `Mirror generation ${run.runId} requires an approved schema review, but schema-review persistence is unavailable.`
    );
  }
  const approved = await audit.listMirrorSchemaReviewsPage(namespace, {
    limit: 1,
    ...tenant,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    mirrorId: run.mirrorId,
    sourceId: run.sourceId,
    ...(run.sourceInstanceId ? { sourceInstanceId: run.sourceInstanceId } : {}),
    fieldFingerprint: governance.fieldFingerprint,
    schemaDigest: governance.schemaDigest,
    status: "approved"
  });
  if (!approved.reviews.length) {
    if (!reviewRequired) return false;
    const review = dataConnectionMirrorSchemaReviewFromRun(run);
    if (review) {
      await persistence.writeBatch(dataConnectionPersistenceOperationsWithoutNul([{
        kind: "data-connection.mirror-schema-review.upsert",
        namespace,
        ...tenant,
        review
      }]));
    }
    throw mirrorGenerationGovernanceConflict(
      `Mirror generation ${run.runId} requires an approved schema review for ${governance.fieldFingerprint}.`
    );
  }
  return true;
}

function mirrorGenerationGovernanceConflict(message: string): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 409;
  return error;
}

function dataConnectionMirrorProjectionSlices(
  run: DataConnectionSyncRunRecord,
  snapshot: DataConnectionSyncSnapshot
): Array<{
  run: DataConnectionSyncRunRecord;
  snapshot: DataConnectionSyncSnapshot;
  outputObjectTypeId?: string;
}> {
  const artifacts = snapshot.artifacts ?? [];
  const groupedArtifacts = new Map<string, DataConnectionSyncArtifact[]>();
  for (const artifact of artifacts) {
    const key = artifact.entityRef?.trim() || "unscoped";
    groupedArtifacts.set(key, [...(groupedArtifacts.get(key) ?? []), artifact]);
  }
  if (groupedArtifacts.size <= 1) return [{ run, snapshot }];

  return Array.from(groupedArtifacts.entries()).map(([objectTypeId, sliceArtifacts]) => {
    const sliceToken = digest(objectTypeId).slice(0, 10);
    const sliceRunId = `${run.runId}:${sliceToken}`;
    const rowCount = sliceArtifacts.reduce((total, artifact) => total + (artifact.rowCount ?? artifact.rows?.length ?? 0), 0);
    return {
      run: {
        ...run,
        runId: sliceRunId,
        snapshotId: `${snapshot.snapshotId}:${sliceToken}`,
        rows: rowCount,
        artifacts: sliceArtifacts
      },
      snapshot: {
        ...snapshot,
        snapshotId: `${snapshot.snapshotId}:${sliceToken}`,
        runId: sliceRunId,
        rows: rowCount,
        artifacts: sliceArtifacts,
        schemaDigest: digest({ base: snapshot.schemaDigest, objectTypeId, artifacts: sliceArtifacts.map((artifact) => artifact.artifactId) }),
        contentDigest: digest({ base: snapshot.contentDigest, objectTypeId, artifacts: sliceArtifacts.map((artifact) => artifact.artifactId) }),
        sourceCursor: snapshot.sourceCursor
      },
      ...(objectTypeId === "unscoped" ? {} : { outputObjectTypeId: objectTypeId })
    };
  });
}

export function dataConnectionMirrorMetadataWriteOperations(
  namespace: string,
  projections: Pick<DataConnectionMirrorProjectionResult, "mirrorRuns" | "ontologyDefinitions">,
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation[] {
  const operations: PlatformPersistenceWriteOperation[] = [];
  for (const run of projections.mirrorRuns) {
    const schemaChange = run.provenance.schemaGovernance?.change;
    const schemaSnapshot = dataConnectionMirrorSchemaSnapshotFromRun(run);
    const outputResource = dataConnectionMirrorOutputProjectResourceFromRun(run);
    operations.push(
      ...(outputResource ? [{
        kind: "project-resource.upsert" as const,
        namespace,
        ...tenant,
        resource: outputResource
      }] : []),
      {
        kind: "data-connection.source-mirror.upsert",
        namespace,
        ...tenant,
        mirror: dataConnectionSourceMirrorFromRun(run)
      },
      {
        kind: "data-connection.source-mirror-run.upsert",
        namespace,
        ...tenant,
        run
      },
      {
        kind: "data-connection.source-mirror-checkpoint.upsert",
        namespace,
        ...tenant,
        checkpoint: dataConnectionSourceMirrorCheckpointFromRun(run),
        fromRun: true
      },
      ...(schemaSnapshot ? [{
        kind: "data-connection.mirror-schema-snapshot.upsert" as const,
        namespace,
        ...tenant,
        snapshot: schemaSnapshot
      }] : []),
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.source_mirror_run.recorded",
          recordId: run.runId,
          payload: {
            runId: run.runId,
            mirrorId: run.mirrorId,
            projectId: run.projectId,
            resourceId: run.resourceId,
            resourceType: run.resourceType,
            sourceId: run.sourceId,
            sourceInstanceId: run.sourceInstanceId,
            status: run.status,
            mode: run.mode,
            targetDatasetId: run.targetDatasetId,
            targetObjectTypeId: run.targetObjectTypeId,
            checkpointBefore: run.checkpointBefore,
            checkpointAfter: run.checkpointAfter,
            watermark: run.watermark,
            schemaVersion: run.schemaVersion,
            schemaDigest: run.schemaDigest,
            schemaGovernance: run.provenance.schemaGovernance,
            rowsMirrored: run.rowsMirrored,
            bytesMirrored: run.bytesMirrored,
            changesInserted: run.changesInserted,
            changesUpdated: run.changesUpdated,
            changesDeleted: run.changesDeleted,
            errorCode: run.errorCode,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt
          }
        }
      }
    );
    if (schemaChange && schemaChange.status !== "unchanged") {
      const review = dataConnectionMirrorSchemaReviewFromRun(run);
      if (review) {
        operations.push({
          kind: "data-connection.mirror-schema-review.upsert",
          namespace,
          ...tenant,
          review
        });
      }
      operations.push({
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.source_mirror_schema.governance_recorded",
          recordId: `${run.runId}:schema`,
          payload: {
            runId: run.runId,
            mirrorId: run.mirrorId,
            projectId: run.projectId,
            resourceId: run.resourceId,
            resourceType: run.resourceType,
            sourceId: run.sourceId,
            schemaDigest: run.schemaDigest,
            fieldFingerprint: run.provenance.schemaGovernance?.fieldFingerprint,
            reviewId: review?.reviewId,
            reviewState: run.provenance.schemaGovernance?.publication.reviewState,
            change: schemaChange
          }
        }
      });
    }
  }
  for (const projection of projections.ontologyDefinitions) {
    operations.push({
      kind: "ontology-definition.projections.replace",
      namespace,
      ...tenant,
      status: "published",
      sourceKind: "ontology",
      ...projection
    });
  }
  return operations;
}

function dataConnectionMirrorProjectionTenant(scope: PlatformTenantScope = {}): PlatformTenantScope {
  return {
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
}

function shouldMirrorSyncRun(
  run: DataConnectionSyncRunRecord,
  snapshot: DataConnectionSyncSnapshot
): boolean {
  const hasIncompleteArtifact = [
    ...(run.artifacts ?? []),
    ...(snapshot.artifacts ?? [])
  ].some(artifactIsIncomplete);
  return run.status === "completed"
    && snapshot.status === "completed"
    && !run.dryRun
    && !snapshot.dryRun
    && !hasIncompleteArtifact;
}

function artifactIsIncomplete(
  artifact: DataConnectionSyncArtifact
): boolean {
  if (artifact.kind !== "snapshot_table" && artifact.kind !== "change_events") return false;
  if (artifact.truncated === true) return true;
  if (artifact.rowDataReference) {
    return typeof artifact.rowCount === "number"
      && artifact.rowCount !== artifact.rowDataReference.rowCount;
  }
  return typeof artifact.rowCount === "number"
    && artifact.rowCount !== (artifact.rows?.length ?? 0);
}

function dataConnectionSourceMirrorRunFromSyncRun(
  registry: DataConnectionRegistryResponse,
  source: DataConnectionSource,
  run: DataConnectionSyncRunRecord,
  snapshot: DataConnectionSyncSnapshot,
  mirrorId: string,
  schemaGovernance: DataConnectionMirrorSchemaGovernance
): DataConnectionSourceMirrorRunRecord {
  const targetObjectTypeId = sourceMirrorRunTargetObjectTypeId(snapshot);
  const targetDatasetId = dataConnectionMirrorTargetDatasetId(run, snapshot);
  const transactionType = dataConnectionSyncTransactionType({ plan: snapshot, request: run });
  const changeCounts = mirrorRunChangeCounts(snapshot.artifacts ?? [], 0, transactionType);
  return {
    runId: run.runId,
    mirrorId,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    sourceId: run.sourceId,
    sourceName: run.sourceName,
    sourceInstanceId: snapshot.sourceInstanceId,
    mode: sourceMirrorModeForSnapshot(snapshot, transactionType),
    status: "completed",
    targetDatasetId,
    ...(targetObjectTypeId ? { targetObjectTypeId } : {}),
    ...(run.checkpointBefore ? { checkpointBefore: run.checkpointBefore } : {}),
    checkpointAfter: snapshot.sourceCursor ?? run.finishedAt,
    watermark: snapshot.sourceCursor ?? run.finishedAt,
    schemaVersion: registry.version,
    schemaDigest: snapshot.schemaDigest,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    rowsMirrored: 0,
    bytesMirrored: 0,
    changesInserted: changeCounts.inserted,
    changesUpdated: changeCounts.updated,
    changesDeleted: changeCounts.deleted,
    ...(snapshot.security ? { security: cloneSourceSecurity(snapshot.security) } : {}),
    diagnostics: mirrorProjectionDiagnostics(snapshot),
    provenance: {
      provider: "source_mirror",
      registryVersion: registry.version,
      sourceSystem: source.system,
      schemaGovernance
    }
  };
}

function sourceMirrorModeForSnapshot(
  snapshot: DataConnectionSyncSnapshot,
  transactionType: NonNullable<DataConnectionSyncRunRecord["transactionType"]>
) {
  if (snapshot.artifacts?.some((artifact) => artifact.metadata?.changeSemantics === "incremental_upsert_poll")) {
    return "incremental" as const;
  }
  if (snapshot.artifacts?.some((artifact) => artifact.kind === "change_events" && Boolean(artifact.metadata?.cdcSlot))) {
    return "cdc" as const;
  }
  return dataConnectionSourceMirrorModeForTransactionType(transactionType);
}

function sourceMirrorRunTargetObjectTypeId(snapshot: DataConnectionSyncSnapshot): string | undefined {
  const objectTypeIds = Array.from(new Set((snapshot.artifacts ?? [])
    .map((artifact) => artifact.entityRef?.trim())
    .filter((value): value is string => Boolean(value))));
  return objectTypeIds.length === 1 ? objectTypeIds[0] : undefined;
}



function mirroredDatasetRowEventFromArtifactRow(
  registry: DataConnectionRegistryResponse,
  source: DataConnectionSource,
  run: DataConnectionSyncRunRecord,
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  mirrorId: string,
  schemaGovernance: DataConnectionMirrorSchemaGovernance,
  row: string[],
  rowIndex: number,
  explicitRowKey?: string,
  changeOperation?: "insert" | "update" | "delete",
  explicitPayload?: Record<string, unknown>
): DataConnectionMirroredDatasetRowEventRecord {
  const { sourcePrimaryKey, payload, contentDigest, rowId, eventId } = mirrorArtifactRowIdentity({
    artifact, mirrorId, runId: run.runId, row, rowIndex, explicitRowKey, explicitPayload
  });
  const operation = changeOperation === "delete" ? "delete" : "upsert";
  const committedAt = run.finishedAt || snapshot.finishedAt;
  return {
    eventId,
    rowId,
    mirrorId,
    runId: run.runId,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    sourceId: run.sourceId,
    sourceInstanceId: snapshot.sourceInstanceId,
    sourcePrimaryKey,
    operation,
    targetDatasetId: dataConnectionMirrorTargetDatasetId(run, snapshot),
    ...(artifact.entityRef ? { targetObjectTypeId: artifact.entityRef } : {}),
    schemaVersion: registry.version,
    schemaDigest: snapshot.schemaDigest,
    contentDigest,
    payload,
    searchText: (explicitPayload ? JSON.stringify(explicitPayload) : row.filter(Boolean).join(" ")).slice(0, 4096),
    committedAt,
    ingestedAt: committedAt,
    ...(operation === "delete" ? { deletedAt: committedAt } : {}),
    ...(snapshot.security ? { security: cloneSourceSecurity(snapshot.security) } : {}),
    diagnostics: artifact.truncated
      ? [...mirrorProjectionDiagnostics(snapshot), `Artifact ${artifact.artifactId} was truncated during connector sync.`]
      : mirrorProjectionDiagnostics(snapshot),
    provenance: {
      provider: "source_mirror",
      registryVersion: registry.version,
      sourceSystem: source.system,
      schemaGovernance
    }
  };
}

function cloneSourceSecurity<T extends NonNullable<DataConnectionSyncSnapshot["security"]>>(security: T): T {
  return {
    ...(security.policyId ? { policyId: security.policyId } : {}),
    markings: [...security.markings],
    ...(security.read ? { read: { actors: [...security.read.actors], groups: [...security.read.groups] } } : {}),
    ...(security.operate ? { operate: { actors: [...security.operate.actors], groups: [...security.operate.groups] } } : {}),
    ...(security.manage ? { manage: { actors: [...security.manage.actors], groups: [...security.manage.groups] } } : {})
  } as T;
}

function mirrorSchemaGovernance(
  registry: DataConnectionRegistryResponse,
  source: DataConnectionSource,
  run: DataConnectionSyncRunRecord,
  snapshot: DataConnectionSyncSnapshot,
  mirrorId: string,
  previousMirror?: DataConnectionSourceMirrorRecord
): DataConnectionMirrorSchemaGovernance {
  const artifacts = (snapshot.artifacts ?? []).map((artifact) => ({
    artifactId: artifact.artifactId,
    name: artifact.name,
    ...(artifact.entityRef ? { entityRef: artifact.entityRef } : {}),
    fieldCount: artifact.fields?.length ?? 0,
    ...(typeof artifact.rowCount === "number" ? { rowCount: artifact.rowCount } : {}),
    ...(typeof artifact.truncated === "boolean" ? { truncated: artifact.truncated } : {}),
    fields: (artifact.fields ?? []).map((field) => ({
      name: field.name,
      ...(field.type ? { type: field.type } : {}),
      ...(field.origin ? { origin: field.origin } : {}),
      ...(typeof field.linked === "number" ? { linked: field.linked } : {})
    }))
  }));
  const fieldFingerprint = digest({
    registryVersion: registry.version,
    sourceId: source.id,
    syncId: run.syncId,
    artifacts: artifacts.map((artifact) => ({
      identity: mirrorSchemaArtifactIdentity(artifact),
      fields: artifact.fields.map((field) => [field.name, field.type ?? "", field.origin ?? ""])
    }))
  });
  const previousGovernance = previousMirror?.provenance.schemaGovernance;
  const change = mirrorSchemaChangeSummary(
    previousGovernance,
    {
      ...(snapshot.schemaDigest ? { schemaDigest: snapshot.schemaDigest } : {}),
      fieldFingerprint,
      artifacts
    },
    run.finishedAt || snapshot.finishedAt
  );
  const reviewState = change.status === "changed"
    ? "schema_changed_review_recommended"
    : "published_without_manual_approval";
  return {
    ...(snapshot.schemaDigest ? { schemaDigest: snapshot.schemaDigest } : {}),
    fieldFingerprint,
    artifacts,
    publication: {
      mode: "auto_published_projection",
      reviewState,
      reason: change.status === "changed"
        ? "Connector sync changed the mirrored schema fingerprint; the platform published the governed projection and marked the schema for review."
        : "Connector sync completed as a non-dry-run mirror projection; schema evidence was published with the mirrored data plane."
    },
    change,
    evidence: [
      `Data Connection source ${source.id}`,
      `Sync ${run.syncId}`,
      `Run ${run.runId}`,
      `Mirror ${mirrorId}`,
      ...(snapshot.schemaDigest ? [`Schema digest ${snapshot.schemaDigest}`] : [])
    ]
  };
}

function mirrorSchemaChangeSummary(
  previous: DataConnectionMirrorSchemaGovernance | undefined,
  current: Pick<DataConnectionMirrorSchemaGovernance, "schemaDigest" | "fieldFingerprint" | "artifacts">,
  changedAt: string
): DataConnectionMirrorSchemaChangeSummary {
  const currentFields = mirrorSchemaFieldMap(current);
  if (!previous) {
    return {
      status: "first_seen",
      changedAt,
      addedFields: sortedKeys(currentFields),
      removedFields: [],
      changedFields: []
    };
  }
  if (previous.fieldFingerprint === current.fieldFingerprint) {
    return {
      status: "unchanged",
      changedAt,
      previousFieldFingerprint: previous.fieldFingerprint,
      ...(previous.schemaDigest ? { previousSchemaDigest: previous.schemaDigest } : {}),
      addedFields: [],
      removedFields: [],
      changedFields: []
    };
  }
  const previousFields = mirrorSchemaFieldMap(previous);
  const addedFields = sortedKeys(currentFields).filter((field) => !previousFields.has(field));
  const removedFields = sortedKeys(previousFields).filter((field) => !currentFields.has(field));
  const changedFields = sortedKeys(currentFields).filter((field) =>
    previousFields.has(field) && previousFields.get(field) !== currentFields.get(field)
  );
  if (!addedFields.length && !removedFields.length && !changedFields.length) {
    return {
      status: "unchanged",
      changedAt,
      previousFieldFingerprint: previous.fieldFingerprint,
      ...(previous.schemaDigest ? { previousSchemaDigest: previous.schemaDigest } : {}),
      addedFields,
      removedFields,
      changedFields
    };
  }
  return {
    status: "changed",
    changedAt,
    previousFieldFingerprint: previous.fieldFingerprint,
    ...(previous.schemaDigest ? { previousSchemaDigest: previous.schemaDigest } : {}),
    addedFields,
    removedFields,
    changedFields
  };
}

function mirrorSchemaFieldMap(
  governance: Pick<DataConnectionMirrorSchemaGovernance, "artifacts">
): Map<string, string> {
  const fields = new Map<string, string>();
  for (const artifact of governance.artifacts) {
    const artifactIdentity = mirrorSchemaArtifactIdentity(artifact);
    for (const field of artifact.fields) {
      fields.set(
        `${artifactIdentity}.${field.name}`,
        [field.type ?? "", field.origin ?? "", field.linked ?? ""].join("\0")
      );
    }
  }
  return fields;
}

function mirrorSchemaArtifactIdentity(
  artifact: Pick<DataConnectionMirrorSchemaGovernance["artifacts"][number], "artifactId" | "entityRef">
): string {
  return artifact.entityRef || artifact.artifactId;
}

function sortedKeys(map: Map<string, unknown>): string[] {
  return Array.from(map.keys()).sort((left, right) => left.localeCompare(right));
}

function dataConnectionMirrorId(run: DataConnectionSyncRunRecord): string {
  return [
    "source-mirror",
    run.projectId ?? "global",
    run.resourceType ?? "no-resource-type",
    run.resourceId ?? "no-resource",
    run.sourceId,
    run.syncId
  ].map(stableMirrorToken).join(":");
}

function dataConnectionSyncRunWithMirrorOutputBinding(
  run: DataConnectionSyncRunRecord,
  outputObjectTypeId?: string
): DataConnectionSyncRunRecord {
  const resourceId = dataConnectionMirrorOutputResourceId(run, outputObjectTypeId);
  if (!run.projectId || !resourceId) return run;
  return {
    ...run,
    resourceId,
    resourceType: DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE
  };
}

function dataConnectionSyncSnapshotWithMirrorOutputBinding(
  snapshot: DataConnectionSyncSnapshot,
  run: DataConnectionSyncRunRecord
): DataConnectionSyncSnapshot {
  if (!run.projectId || !run.resourceId) return snapshot;
  return {
    ...snapshot,
    projectId: run.projectId,
    resourceId: run.resourceId,
    resourceType: run.resourceType
  };
}

function dataConnectionMirrorTargetDatasetId(
  run: Pick<DataConnectionSyncRunRecord, "projectId" | "resourceId" | "sourceId">,
  snapshot: Pick<DataConnectionSyncSnapshot, "ontologyDataSources">
): string {
  if (run.projectId && run.resourceId) {
    return ontologyProjectDatasetDataSourceId(run.projectId, run.resourceId);
  }
  return snapshot.ontologyDataSources[0] ?? `data-connection:${run.sourceId}`;
}

function dataConnectionMirrorOutputProjectResourceFromRun(
  run: DataConnectionSourceMirrorRunRecord
): PlatformProjectResourceRecord | undefined {
  if (!run.projectId || !run.resourceId || run.resourceType !== DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE) {
    return undefined;
  }
  const updatedAt = run.finishedAt ?? run.startedAt;
  const sourceUrl = dataConnectionMirrorOutputSourceUrl(run);
  return {
    projectId: run.projectId,
    resourceId: run.resourceId,
    name: `${run.sourceName} - ${run.targetObjectTypeId ?? run.sourceId}`,
    kind: "file",
    resourceType: DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE,
    status: "active",
    icon: "database",
    section: "datasetPreview",
    ...(sourceUrl ? { sourceUrl } : {}),
    createdAt: run.startedAt,
    createdBy: "system:data_connection_mirror",
    updatedAt,
    updatedBy: "system:data_connection_mirror",
    tags: Array.from(new Set([
      "data-connection",
      "mirror",
      "dataset",
      run.sourceId,
      ...(run.targetObjectTypeId ? [run.targetObjectTypeId] : []),
      ...(run.security?.markings.map((marking) => `marking:${marking}`) ?? [])
    ])),
    metadata: {
      dataConnection: {
        kind: DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_KIND,
        version: DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_VERSION,
        sourceId: run.sourceId,
        sourceName: run.sourceName,
        ...(run.sourceInstanceId ? { sourceInstanceId: run.sourceInstanceId } : {}),
        mirrorId: run.mirrorId,
        lastRunId: run.runId,
        mode: run.mode,
        ...(run.targetDatasetId ? { targetDatasetId: run.targetDatasetId } : {}),
        ...(run.targetObjectTypeId ? { targetObjectTypeId: run.targetObjectTypeId } : {}),
        ...(run.watermark ? { watermark: run.watermark } : {}),
        ...(run.checkpointAfter ? { checkpointAfter: run.checkpointAfter } : {}),
        ...(run.schemaDigest ? { schemaDigest: run.schemaDigest } : {}),
        rowsMirrored: run.rowsMirrored ?? 0,
        bytesMirrored: run.bytesMirrored ?? 0,
        ...(run.security ? { security: cloneSourceSecurity(run.security) } : {}),
        updatedAt
      }
    }
  };
}

function dataConnectionMirrorOutputSourceUrl(run: DataConnectionSourceMirrorRunRecord): string | undefined {
  if (!run.projectId) return undefined;
  const params = new URLSearchParams({
    section: "dataConnection",
    projectId: run.projectId,
    sourceId: run.sourceId,
    sourceTab: "editSyncs"
  });
  const syncId = dataConnectionMirrorSyncIdFromRun(run);
  if (syncId) params.set("syncId", syncId);
  return `/foundry/?${params.toString()}`;
}

function dataConnectionMirrorSyncIdFromRun(run: DataConnectionSourceMirrorRunRecord): string | undefined {
  const parts = run.mirrorId.split(":");
  return parts.length ? parts[parts.length - 1] : undefined;
}

function stableMirrorToken(value: string): string {
  const trimmed = value.trim();
  return trimmed ? trimmed.replaceAll(/\s+/g, "-") : "blank";
}

function mirrorRunChangeCounts(
  artifacts: DataConnectionSyncArtifact[],
  rowEventCount: number,
  transactionType: NonNullable<DataConnectionSyncRunRecord["transactionType"]>
): { deleted: number; inserted: number; updated: number } {
  if (artifacts.some((artifact) => artifact.metadata?.changeSemantics === "incremental_upsert_poll")) {
    return { deleted: 0, inserted: 0, updated: 0 };
  }
  const operations = artifacts.flatMap((artifact) => artifact.changeOperations ?? []);
  if (operations.length) {
    return {
      deleted: operations.filter((operation) => operation === "delete").length,
      inserted: operations.filter((operation) => operation === "insert").length,
      updated: operations.filter((operation) => operation === "update").length
    };
  }
  if (transactionType === "update") return { deleted: 0, inserted: 0, updated: rowEventCount };
  return { deleted: 0, inserted: rowEventCount, updated: 0 };
}

function mirrorProjectionDiagnostics(snapshot: DataConnectionSyncSnapshot): string[] {
  const diagnostics = [...snapshot.diagnostics];
  if (snapshot.artifacts?.some((artifact) => artifact.metadata?.changeSemantics === "incremental_upsert_poll")) {
    diagnostics.push("Incremental rows were applied as upserts; insert/update attribution and source-delete capture are unavailable for this polling contract.");
  }
  return Array.from(new Set(diagnostics));
}
