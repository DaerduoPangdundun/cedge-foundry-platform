import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL,
  PLATFORM_DATASET_KERNEL_CONTRACT,
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY,
  PLATFORM_MIRROR_KERNEL,
  PLATFORM_MIRROR_KERNEL_CONTRACT,
  PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY,
  PLATFORM_MIRROR_KERNEL_VERSION,
  PLATFORM_STORAGE_KERNEL,
  PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX,
  PLATFORM_STORAGE_KERNEL_CATALOG_ID,
  PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
  PLATFORM_STORAGE_KERNEL_CONTRACT,
  PLATFORM_STORAGE_KERNEL_MEMBERS,
  PLATFORM_STORAGE_KERNEL_MEMBER_INDEX,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_INDEX,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX,
  PLATFORM_STORAGE_KERNEL_PROVIDER_INDEX,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_VERSION,
  agentRunRecord,
  assertCapabilityIndexMatchesAdapters,
  logicEvalRunRecord,
  logicRunRecord,
  mirroredRowEvent,
  mirroredRowRecordFromEvent,
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewFromDataConnectionRows,
  platformDatasetKernelActiveViewFromProjectResourceFiles,
  platformDatasetKernelActiveViewMetadataFromProvider,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelCapabilityIndex,
  platformDatasetKernelCatalog,
  platformDatasetKernelGovernedDatasetView,
  platformDatasetKernelGovernedDatasetViewFromDataConnection,
  platformDatasetKernelLineageFromDataConnectionRows,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelLineageFromMetadata,
  platformDatasetKernelLineageFromObjectProvider,
  platformDatasetKernelLineageFromOntologyProjection,
  platformDatasetKernelLineageFromProjectResourceFiles,
  platformDatasetKernelLineageFromRowEvents,
  platformDatasetKernelLineageMetadataFromProvider,
  platformDatasetKernelLineageReadModelFromKernelMetadata,
  platformDatasetKernelLineageReadModelFromProvider,
  platformDatasetKernelMetadata,
  platformDatasetKernelMetadataFromDataConnectionRow,
  platformDatasetKernelMetadataFromObjectProvider,
  platformDatasetKernelMetadataFromOntologyProjection,
  platformDatasetKernelMirrorReadModelFromProvider,
  platformDatasetKernelPrimitiveRecordId,
  platformDatasetKernelPrimitiveTableId,
  platformDatasetKernelProviderAdapter,
  platformDatasetKernelProviderAdaptersForCapability,
  platformDatasetKernelProviderCapabilities,
  platformDatasetKernelProviderRegistryCoverage,
  platformDatasetKernelProvidersForCapability,
  platformDatasetKernelReadModel,
  platformDatasetKernelReadModelFromAgentRuns,
  platformDatasetKernelReadModelFromAssetGraphNodes,
  platformDatasetKernelReadModelFromDataConnectionGovernedDataset,
  platformDatasetKernelReadModelFromDataConnectionMirrorGovernance,
  platformDatasetKernelReadModelFromDataConnectionRowEvents,
  platformDatasetKernelReadModelFromDataConnectionRows,
  platformDatasetKernelReadModelFromDataConnectionWriteBackProposals,
  platformDatasetKernelReadModelFromGlobalSearchResults,
  platformDatasetKernelReadModelFromLogicEvalRuns,
  platformDatasetKernelReadModelFromLogicRunAndEvalHistory,
  platformDatasetKernelReadModelFromLogicRuns,
  platformDatasetKernelReadModelFromObjectIndexRecords,
  platformDatasetKernelReadModelFromObjectProviders,
  platformDatasetKernelReadModelFromOntologyProjectionResources,
  platformDatasetKernelReadModelFromProjectResourceFileBranches,
  platformDatasetKernelReadModelFromProjectResourceFileTransactions,
  platformDatasetKernelReadModelFromProjectResourceFiles,
  platformDatasetKernelReadModelFromProvider,
  platformDatasetKernelReadModelFromWorkflowLineageGraph,
  platformDatasetKernelReadModelFromWorkflowLineageRelationships,
  platformDatasetKernelRowEventFromDataConnectionMirror,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernanceFromDataConnectionMirror,
  platformDatasetKernelTransactionFromProjectResourceFile,
  platformDatasetKernelTransactionFromProjectResourceFileCompaction,
  platformDatasetKernelTransactionFromProvider,
  platformKernelCatalogCapabilitySummaries,
  platformMirrorKernelCapabilityIndex,
  platformMirrorKernelCatalog,
  platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror,
  platformMirrorKernelGovernanceFromDataConnection,
  platformMirrorKernelGovernanceSnapshotFromProvider,
  platformMirrorKernelPrimitiveRecordId,
  platformMirrorKernelPrimitiveTableId,
  platformMirrorKernelProviderAdapter,
  platformMirrorKernelProviderAdaptersForCapability,
  platformMirrorKernelProviderCapabilities,
  platformMirrorKernelProviderRegistryCoverage,
  platformMirrorKernelProvidersForCapability,
  platformStorageKernelCapabilityIndex,
  platformStorageKernelCatalog,
  platformStorageKernelCatalogReadModel,
  platformStorageKernelDatabaseConstraint,
  platformStorageKernelDatabaseConstraintIntegrityAudit,
  platformStorageKernelDatabaseConstraintIntegrityAuditFromTables,
  platformStorageKernelDatabaseConstraints,
  platformStorageKernelDatabaseDownstreamDependencyTableIds,
  platformStorageKernelDatabaseGovernanceAudit,
  platformStorageKernelDatabaseGovernanceBaseline,
  platformStorageKernelDatabaseGovernanceBaselineDriftAudit,
  platformStorageKernelDatabaseGovernancePromotionGate,
  platformStorageKernelDatabaseGovernancePromotionLedgerChainAudit,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate,
  platformStorageKernelDatabaseGovernancePromotionLedgerEntry,
  platformStorageKernelDatabaseGovernancePromotionManifest,
  platformStorageKernelDatabaseIncomingRelationEdges,
  platformStorageKernelDatabaseIndex,
  platformStorageKernelDatabaseIndexes,
  platformStorageKernelDatabaseOutgoingRelationEdges,
  platformStorageKernelDatabasePrimaryKey,
  platformStorageKernelDatabaseReadModel,
  platformStorageKernelDatabaseReferencedByConstraints,
  platformStorageKernelDatabaseRelationEdge,
  platformStorageKernelDatabaseRelationEdges,
  platformStorageKernelDatabaseRelationGraphBaseline,
  platformStorageKernelDatabaseRelationGraphCycleTableIds,
  platformStorageKernelDatabaseRelationGraphDependencyLineageIndex,
  platformStorageKernelDatabaseRelationGraphDependencyOrder,
  platformStorageKernelDatabaseRelationGraphDriftAudit,
  platformStorageKernelDatabaseSchema,
  platformStorageKernelDatabaseSchemaBaseline,
  platformStorageKernelDatabaseSchemaDriftAudit,
  platformStorageKernelDatabaseSchemas,
  platformStorageKernelDatabaseTable,
  platformStorageKernelDatabaseTableColumn,
  platformStorageKernelDatabaseTableColumns,
  platformStorageKernelDatabaseTableConstraints,
  platformStorageKernelDatabaseTableDependencyCycleTableIds,
  platformStorageKernelDatabaseTableDependencyOrder,
  platformStorageKernelDatabaseTableIndexes,
  platformStorageKernelDatabaseTableSchema,
  platformStorageKernelDatabaseTableSchemaEntry,
  platformStorageKernelDatabaseTables,
  platformStorageKernelDatabaseUpstreamDependencyTableIds,
  platformStorageKernelMemberForProvider,
  platformStorageKernelMemberIndex,
  platformStorageKernelMemberOwnership,
  platformStorageKernelMembersForCapability,
  platformStorageKernelPrimitiveIndex,
  platformStorageKernelPrimitiveOwnership,
  platformStorageKernelPrimitiveProjectionAudit,
  platformStorageKernelPrimitiveProjectionRecord,
  platformStorageKernelProviderIndex,
  platformStorageKernelProviderOwnership,
  platformStorageKernelProviderPrimitiveRelationId,
  platformStorageKernelProviderPrimitiveRelationIndex,
  platformStorageKernelProviderPrimitiveRelationIntegrity,
  platformStorageKernelProviderPrimitiveRelations,
  platformStorageKernelProvidersForCapability,
  platformStorageKernelTransactionDigest,
  platformStorageKernelTransactionFromDatasetTransaction,
  platformStorageKernelTransactionFromRollbackManifest,
  platformStorageKernelTransactionFromRowEvent,
  platformStorageKernelTransactionHeadViewFromEntries,
  platformStorageKernelTransactionLedgerChainAuditFromEntries,
  platformStorageKernelTransactionLedgerCheckpointDriftAuditFromEntries,
  platformStorageKernelTransactionLedgerCheckpointFromEntries,
  platformStorageKernelTransactionLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelTransactionLedgerEntriesFromRecords,
  platformStorageKernelTransactionRefDriftAudit,
  platformStorageKernelTransactionRefFromView,
  platformStorageKernelTransactionRefUpdateLedgerChainAuditFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAuditFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerEntriesFromManifests,
  platformStorageKernelTransactionRefUpdateManifest,
  platformStorageKernelTransactionRollbackManifestFromView,
  platformStorageKernelTransactionViewFromEntries,
  platformStorageKernelTransactionsFromDatasetKernelReadModel,
  sourceMirrorGovernance,
  storageKernelDatabaseColumnIndex,
  storageKernelDatabaseConstraintIds,
  storageKernelDatabaseConstraintIndex,
  storageKernelDatabaseIndexCatalog,
  storageKernelDatabaseIndexIds,
  storageKernelDatabaseReferencedByConstraintIndex,
  storageKernelDatabaseRelationEdgeTableIndex,
  storageKernelDatabaseRelationEdges,
  storageKernelDatabaseRelationGraphDigest,
  storageKernelDatabaseTableDependencyCycleTableIds,
  storageKernelDatabaseTableDependencyIndexDigest,
  storageKernelDatabaseTableDependencyLineageIndex,
  storageKernelDatabaseTableDependencyOrder,
  storageKernelDatabaseTableSchemaEntry
} from "./_contract_helpers.js";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorGovernanceResponse,
  LogicEvalRunRecord,
  LogicFunctionRunRecord,
  PlatformAgentRunRecord,
  PlatformDatasetKernel,
  PlatformDatasetKernelMetadata,
  PlatformObjectProviderMetadata,
  PlatformStorageKernelDatabaseRelationEdge
} from "./_contract_helpers.js";
describe("platform dataset kernel data connection adapters", () => {
  it("adapts mirrored row events into kernel row events with governance and lineage", () => {
    const event = platformDatasetKernelRowEventFromDataConnectionMirror(mirroredRowEvent());

    assert.equal(event.dataset.datasetId, "dataset-parts");
    assert.equal(event.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event);
    assert.equal(event.recordId, "platform_storage_kernel.primitive.row_event:event-1");
    assert.equal(event.dataset.objectTypeId, "Part");
    assert.equal(event.operation, "upsert");
    assert.equal(event.transactionId, "run-1");
    assert.equal(event.source.provider, "data_connection_mirror");
    assert.equal(event.schemaGovernance?.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance);
    assert.equal(event.schemaGovernance?.recordId, "platform_storage_kernel.primitive.schema_governance:schema-two");
    assert.equal(event.schemaGovernance?.reviewState, "schema_changed_review_recommended");
    assert.equal(event.schemaGovernance?.changeStatus, "changed");
    assert.deepEqual(event.lineage?.downstream.map((ref) => ref.datasetId), ["dataset-parts"]);
  });

  it("aggregates row-event lineage into a read-model lineage contract", () => {
    const first = mirroredRowEvent();
    const second = {
      ...first,
      eventId: "event-2",
      rowId: "row-2",
      sourcePrimaryKey: "WTPart:456"
    };
    const rowEvents = [
      platformDatasetKernelRowEventFromDataConnectionMirror(first),
      platformDatasetKernelRowEventFromDataConnectionMirror(second)
    ];
    const lineage = platformDatasetKernelLineageFromRowEvents(rowEvents);

    assert.deepEqual(lineage.upstream.map((ref) => ref.sourceId), ["source-windchill"]);
    assert.deepEqual(lineage.downstream.map((ref) => ref.datasetId), ["dataset-parts"]);
    assert.equal(lineage.evidence.length, 1);
    assert.match(
      lineage.evidence[0] ?? "",
      /^dataset-kernel-row-event-lineage:fnv1a128:[0-9a-f]{32}$/
    );

    const readModel = platformDatasetKernelReadModelFromDataConnectionRowEvents([first, second], {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    assert.equal(readModel.adapters?.[0]?.provider, "data_connection_mirror");
    assert.deepEqual(readModel.primitiveTableIds, [
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract
    ]);
    assert.equal(readModel.rowEvents?.length, 2);
  });

  it("adapts mirror schema governance into the dataset kernel shape", () => {
    const governance = mirroredRowEvent().provenance.schemaGovernance;
    assert.ok(governance);
    const kernelGovernance = platformDatasetKernelSchemaGovernanceFromDataConnectionMirror(governance, "v2");

    assert.equal(kernelGovernance.schemaDigest, "schema-two");
    assert.equal(kernelGovernance.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance);
    assert.equal(kernelGovernance.recordId, "platform_storage_kernel.primitive.schema_governance:schema-two");
    assert.equal(kernelGovernance.schemaVersion, "v2");
    assert.equal(kernelGovernance.fieldFingerprint, "fields-two");
    assert.equal(kernelGovernance.reviewState, "schema_changed_review_recommended");
    assert.equal(kernelGovernance.changeStatus, "changed");
    assert.deepEqual(kernelGovernance.evidence, ["schema review recommended"]);
  });

  it("summarizes source mirror governance as the first MirrorKernel status snapshot", () => {
    const snapshot = platformMirrorKernelGovernanceFromDataConnection(sourceMirrorGovernance());
    const runtimeSnapshot = platformMirrorKernelGovernanceSnapshotFromProvider("data_connection_source_mirror", {
      generatedAt: "2026-06-22T01:00:00.000Z",
      health: snapshot.health,
      mirrors: snapshot.mirrors,
      checkpoints: snapshot.checkpoints,
      schemaGovernance: snapshot.schemaGovernance
    });
    const readModel = platformDatasetKernelReadModelFromDataConnectionMirrorGovernance(sourceMirrorGovernance());

    assert.equal(snapshot.kernelVersion, PLATFORM_MIRROR_KERNEL_VERSION);
    assert.equal(platformMirrorKernelPrimitiveTableId("governance_snapshot"), PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.governance_snapshot);
    assert.equal(
      platformMirrorKernelPrimitiveRecordId("governance_snapshot", {
        provider: "data_connection_source_mirror",
        generatedAt: "2026-06-22T01:00:00.000Z"
      }),
      "platform_storage_kernel.primitive.governance_snapshot:2026-06-22T01:00:00.000Z"
    );
    assert.equal(snapshot.tableId, PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.governance_snapshot);
    assert.equal(snapshot.recordId, "platform_storage_kernel.primitive.governance_snapshot:2026-06-22T01:00:00.000Z");
    assert.deepEqual(snapshot.primitiveTableIds, [
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.source_mirror,
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.checkpoint,
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance,
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.governance_snapshot
    ]);
    assert.equal(snapshot.provider, "data_connection_source_mirror");
    assert.equal(runtimeSnapshot.kernelVersion, PLATFORM_MIRROR_KERNEL_VERSION);
    assert.equal(runtimeSnapshot.tableId, PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.governance_snapshot);
    assert.equal(runtimeSnapshot.adapters?.[0]?.provider, "data_connection_source_mirror");
    assert.equal(snapshot.adapters?.[0]?.provider, "data_connection_source_mirror");
    assert.equal(snapshot.adapters?.[0]?.module, "platform_mirror_kernel_data_connection");
    assert.deepEqual(snapshot.adapters?.[0]?.capabilities, [
      "source_mirror",
      "checkpoint",
      "schema_governance",
      "governance_snapshot"
    ]);
    assert.equal(snapshot.health.status, "attention");
    assert.equal(snapshot.mirrors.tableId, PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.source_mirror);
    assert.equal(snapshot.mirrors.recordId, "platform_storage_kernel.primitive.source_mirror:2026-06-22T01:00:00.000Z");
    assert.equal(snapshot.mirrors.stale, 1);
    assert.equal(snapshot.checkpoints.tableId, PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.checkpoint);
    assert.equal(snapshot.checkpoints.recordId, "platform_storage_kernel.primitive.checkpoint:2026-06-22T01:00:00.000Z");
    assert.equal(snapshot.checkpoints.replayRequired, 2);
    assert.equal(snapshot.checkpoints.blocked, 1);
    assert.equal(snapshot.schemaGovernance.tableId, PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance);
    assert.equal(snapshot.schemaGovernance.recordId, "platform_storage_kernel.primitive.schema_governance:2026-06-22T01:00:00.000Z");
    assert.equal(snapshot.schemaGovernance.pendingReviews, 3);
    assert.equal(snapshot.schemaGovernance.changedSnapshots, 4);
    assert.equal(readModel.adapters?.[0]?.provider, "data_connection_mirror");
    assert.equal(readModel.mirror?.provider, "data_connection_source_mirror");
    assert.equal(readModel.mirror?.tableId, PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.governance_snapshot);
    assert.equal(readModel.mirror?.recordId, "platform_storage_kernel.primitive.governance_snapshot:2026-06-22T01:00:00.000Z");
    assert.equal(readModel.mirror?.adapters?.[0]?.provider, "data_connection_source_mirror");
    assert.equal(readModel.mirror?.health.status, "attention");
  });

  it("builds a governed dataset active view from mirrored current rows", () => {
    const rowEvent = mirroredRowEvent();
    const view = platformDatasetKernelGovernedDatasetViewFromDataConnection([
      mirroredRowRecordFromEvent(rowEvent)
    ], sourceMirrorGovernance(), {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });

    assert.equal(view.kernelVersion, "2026-06-22");
    assert.equal(view.activeView.dataset.datasetId, "dataset-parts");
    assert.equal(view.activeView.transactionId, "run-1");
    assert.equal(view.activeView.rowCount, 1);
    assert.equal(view.mirror.checkpoints.replayRequired, 2);
    assert.deepEqual(view.lineage.downstream.map((ref) => ref.datasetId), ["dataset-parts"]);
    assert.deepEqual(view.lineage.upstream.map((ref) => ref.sourceId), ["source-windchill"]);
    assert.equal(view.lineage.evidence[0], "mirror-kernel:governance:2026-06-22T01:00:00.000Z");
    assert.match(view.lineage.evidence[1] ?? "", /^data-connection-active-view:fnv1a128:[0-9a-f]{32}$/);

    const readModel = platformDatasetKernelReadModelFromDataConnectionGovernedDataset([
      mirroredRowRecordFromEvent(rowEvent)
    ], sourceMirrorGovernance(), {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    assert.equal(readModel.adapters?.[0]?.provider, "data_connection_mirror");
    assert.equal(readModel.mirror?.checkpoints.replayRequired, 2);
  });

  it("adapts mirrored current rows into dataset kernel lineage", () => {
    const rowEvent = mirroredRowEvent();
    const activeView = platformDatasetKernelActiveViewFromDataConnectionRows([
      mirroredRowRecordFromEvent(rowEvent)
    ], {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    const lineage = platformDatasetKernelLineageFromDataConnectionRows([
      mirroredRowRecordFromEvent(rowEvent)
    ], activeView);

    assert.deepEqual(lineage.downstream.map((ref) => ref.datasetId), ["dataset-parts"]);
    assert.deepEqual(lineage.upstream.map((ref) => ref.sourceId), ["source-windchill"]);
    assert.equal(lineage.evidence.length, 1);
    assert.match(lineage.evidence[0] ?? "", /^data-connection-active-view:fnv1a128:[0-9a-f]{32}$/);

    const readModel = platformDatasetKernelReadModelFromDataConnectionRows([
      mirroredRowRecordFromEvent(rowEvent)
    ], {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    const metadata = platformDatasetKernelMetadataFromDataConnectionRow(mirroredRowRecordFromEvent(rowEvent), {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    assert.equal(readModel.adapters?.[0]?.provider, "data_connection_mirror");
    assert.equal(readModel.activeView?.rowCount, 1);
    assert.equal(metadata.adapters?.[0]?.provider, "data_connection_mirror");
    assert.equal(metadata.activeView?.rowCount, 1);
  });

  it("routes MirrorKernel row writes through the DatasetKernel transaction projection", () => {
    const event = mirroredRowEvent();
    const row = mirroredRowRecordFromEvent(event);
    const bridge = platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror([event], [row], {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    const emptyBridge = platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror([], [], {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    const emptyMirrorRun = {
      runId: "run-empty",
      mirrorId: event.mirrorId,
      projectId: event.projectId,
      resourceId: event.resourceId,
      resourceType: event.resourceType,
      sourceId: event.sourceId,
      sourceName: "Windchill",
      sourceInstanceId: event.sourceInstanceId,
      mode: "snapshot" as const,
      status: "completed" as const,
      targetDatasetId: event.targetDatasetId,
      targetObjectTypeId: event.targetObjectTypeId,
      schemaVersion: event.schemaVersion,
      schemaDigest: event.schemaDigest,
      startedAt: "2026-06-22T01:19:00.000Z",
      finishedAt: "2026-06-22T01:20:00.000Z",
      rowsMirrored: 0,
      bytesMirrored: 0,
      diagnostics: [],
      provenance: {
        provider: "source_mirror" as const,
        registryVersion: "test",
        sourceSystem: event.provenance.sourceSystem,
        schemaGovernance: event.provenance.schemaGovernance
      }
    };
    const emptyRunBridge = platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror([], [], {
      generatedAt: "2026-06-22T01:20:00.000Z",
      mirrorRun: emptyMirrorRun
    });
    const snapshotDeleteEvent = {
      ...event,
      eventId: "event-deleted",
      rowId: "row-deleted",
      sourcePrimaryKey: "wt.part.WTPart:deleted",
      operation: "delete" as const,
      deletedAt: "2026-06-22T01:00:00.000Z"
    };
    const snapshotBridge = platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror(
      [event, snapshotDeleteEvent],
      [row],
      {
        generatedAt: "2026-06-22T01:00:00.000Z",
        mirrorRun: {
          ...emptyMirrorRun,
          runId: event.runId,
          startedAt: "2026-06-22T00:59:00.000Z",
          finishedAt: "2026-06-22T01:00:00.000Z",
          rowsMirrored: 1
        }
      }
    );
    const blockedGovernanceBridge = platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror([], [], {
      generatedAt: "2026-06-22T01:21:00.000Z",
      mirrorRun: emptyMirrorRun,
      transactionId: "run-empty:governance-blocked"
    });

    assert.ok(bridge);
    assert.equal(bridge.kind, "platform_mirror_kernel_dataset_transaction_projection");
    assert.equal(bridge.mirrorProvider, "data_connection_source_mirror");
    assert.equal(bridge.datasetProvider, "data_connection_mirror");
    assert.equal(bridge.projection.projectionPlan.status, "ready");
    assert.equal(bridge.projection.transactions[0]?.transactionId, "run-1");
    assert.equal(bridge.projection.rowEvents[0]?.eventId, "event-1");
    assert.equal(bridge.projection.activeView.transactionId, "run-1");
    assert.equal(bridge.projection.schemaGovernance?.schemaDigest, "schema-two");
    assert.deepEqual(bridge.projection.lineage.upstream.map((ref) => ref.sourceId), ["source-windchill"]);
    assert.equal(emptyBridge, undefined);
    assert.ok(emptyRunBridge);
    assert.equal(emptyRunBridge.projection.transactions[0]?.transactionId, "run-empty");
    assert.equal(emptyRunBridge.projection.transactions[0]?.operation, "snapshot");
    assert.equal(emptyRunBridge.projection.rowEvents.length, 0);
    assert.equal(emptyRunBridge.projection.activeView.transactionId, "run-empty");
    assert.equal(emptyRunBridge.projection.activeView.rowCount, 0);
    assert.equal(emptyRunBridge.projection.projectionPlan.status, "ready");
    assert.equal(emptyRunBridge.projection.projectionPlan.commitContract.rowEventCount, 0);
    assert.ok(snapshotBridge);
    assert.equal(snapshotBridge.projection.transactions[0]?.operation, "snapshot");
    assert.equal(snapshotBridge.projection.transactions[0]?.metrics?.rowCount, 2);
    assert.equal(snapshotBridge.projection.rowEvents.length, 2);
    assert.equal(snapshotBridge.projection.activeView.rowCount, 1);
    assert.deepEqual(snapshotBridge.projection.projectionPlan.blockers, []);
    assert.ok(blockedGovernanceBridge);
    assert.equal(blockedGovernanceBridge.projection.transactions[0]?.transactionId, "run-empty:governance-blocked");
    assert.equal(blockedGovernanceBridge.projection.transactions[0]?.source.runId, "run-empty");
    assert.equal(blockedGovernanceBridge.projection.activeView.transactionId, "run-empty:governance-blocked");
  });

  it("projects bounded Data Connection writeback response pages as read models", () => {
    const proposal = writebackProposal();
    const readModel = platformDatasetKernelReadModelFromDataConnectionWriteBackProposals([proposal], {
      generatedAt: "2026-06-22T02:00:00.000Z"
    });

    assert.equal(readModel.activeView?.rowCount, 1);
    assert.equal(readModel.activeView?.dataset.datasetId, "data-connection-writeback-proposals");
    assert.deepEqual(readModel.lineage.upstream.map((ref) => ref.provider), ["data_connection_writeback"]);
  });
});

function writebackProposal() {
  return {
    proposalId: "proposal-1",
    status: "approved" as const,
    approvalRequired: true,
    executionMode: "dry_run" as const,
    title: "Update tracker item",
    target: "tracker:4322",
    requestedBy: "analyst",
    createdAt: "2026-06-22T01:55:00.000Z",
    dryRun: true,
    nextActions: ["Execute after approval."],
    projectId: "project-one",
    resourceId: "source-one",
    resourceType: "data-connection-source",
    sourceTypeId: "codebeamer-rest",
    objectRef: "tracker:4322",
    operationId: "operation-1",
    action: "update" as const,
    records: [{
      recordId: "1518",
      expectedRevision: "7",
      currentFields: { Name: "Baseline title" },
      fields: { Name: "Proposed title" }
    }],
    recordCount: 1,
    blockedCount: 0,
    completedCount: 1,
    approvedBy: "approver",
    decidedAt: "2026-06-22T02:00:00.000Z"
  };
}
