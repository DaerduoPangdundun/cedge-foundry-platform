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
describe("platform dataset kernel runtime read models", () => {
  it("defines a shared kernel metadata envelope for product surfaces", () => {
    const metadata: PlatformDatasetKernelMetadata = platformDatasetKernelMetadata({
      lineage: {
        upstream: [{
          provider: "ontology_projection",
          sourceId: "DataConnectionMirroredRow"
        }],
        downstream: [{
          datasetId: "data-connection:mirror",
          objectTypeId: "DataConnectionMirroredRow"
        }],
        evidence: ["ontology-object-type:DataConnectionMirroredRow"]
      }
    });

    assert.equal(metadata.contractVersion, "2026-06-22");
    assert.deepEqual(metadata.primitiveTableIds, [PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract]);
    assert.equal(metadata.lineage?.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract);
    assert.match(
      metadata.lineage?.recordId ?? "",
      /^platform_storage_kernel\.primitive\.lineage_contract:lineage:fnv1a128:[0-9a-f]{32}$/
    );
    assert.deepEqual(metadata.lineage?.upstream.map((ref) => ref.provider), ["ontology_projection"]);
    assert.deepEqual(metadata.lineage?.downstream.map((ref) => ref.datasetId), ["data-connection:mirror"]);
  });

  it("defines a shared kernel read model for product data-plane surfaces", () => {
    const readModel = platformDatasetKernelReadModel({
      generatedAt: "2026-06-22T00:00:00.000Z",
      transactions: [],
      rowEvents: [],
      activeView: {
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        viewId: "project-resource-files:active-view:project-resource:demo:parts",
        fileCount: 0,
        generatedAt: "2026-06-22T00:00:00.000Z"
      }
    });

    assert.equal(readModel.contractVersion, "2026-06-22");
    assert.equal(platformDatasetKernelPrimitiveTableId("active_view"), PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view);
    assert.equal(
      platformDatasetKernelPrimitiveRecordId("active_view", readModel.activeView),
      "platform_storage_kernel.primitive.active_view:project-resource-files:active-view:project-resource:demo:parts|project:demo|resource:parts"
    );
    assert.deepEqual(readModel.primitiveTableIds, [PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view]);
    assert.equal(readModel.generatedAt, "2026-06-22T00:00:00.000Z");
    assert.equal(readModel.activeView.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view);
    assert.equal(readModel.activeView.recordId, "platform_storage_kernel.primitive.active_view:project-resource-files:active-view:project-resource:demo:parts|project:demo|resource:parts");
    assert.equal(readModel.activeView.dataset.datasetId, "project-resource:demo:parts");
  });

  it("centralizes provider envelope construction in the DatasetKernel runtime", () => {
    const metadata = platformDatasetKernelLineageMetadataFromProvider("ontology_projection", {
      lineage: {
        upstream: [{
          provider: "ontology_projection",
          sourceId: "Part"
        }],
        downstream: [{
          datasetId: "source.parts",
          objectTypeId: "Part"
        }],
        evidence: ["ontology-object-type:Part"]
      }
    });
    const activeViewMetadata = platformDatasetKernelActiveViewMetadataFromProvider("project_resource_files", {
      activeView: platformDatasetKernelActiveView({
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        viewId: "project-resource-files:active-view:project-resource:demo:parts",
        fileCount: 1,
        generatedAt: "2026-06-22T00:04:00.000Z"
      }),
      lineage: metadata.lineage
    });
    const readModel = platformDatasetKernelReadModelFromProvider("ontology_projection", {
      generatedAt: "2026-06-22T00:05:00.000Z",
      lineage: metadata.lineage
    });
    const lineageReadModel = platformDatasetKernelLineageReadModelFromProvider("ontology_projection", {
      generatedAt: "2026-06-22T00:06:00.000Z",
      lineage: metadata.lineage
    });
    const activeViewReadModel = platformDatasetKernelActiveViewReadModelFromProvider("project_resource_files", {
      generatedAt: "2026-06-22T00:07:00.000Z",
      activeView: platformDatasetKernelActiveView({
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        viewId: "project-resource-files:active-view:project-resource:demo:parts",
        fileCount: 1,
        generatedAt: "2026-06-22T00:07:00.000Z"
      }),
      lineage: metadata.lineage
    });
    const mirrorReadModel = platformDatasetKernelMirrorReadModelFromProvider("data_connection_mirror", {
      generatedAt: "2026-06-22T00:08:00.000Z",
      mirror: platformMirrorKernelGovernanceFromDataConnection(sourceMirrorGovernance())
    });
    const governedDatasetView = platformDatasetKernelGovernedDatasetView({
      activeView: activeViewReadModel.activeView,
      mirror: mirrorReadModel.mirror,
      lineage: activeViewReadModel.lineage
    });
    const transaction = platformDatasetKernelTransactionFromProvider("project_resource_files", {
      transactionId: "tx-runtime",
      dataset: {
        datasetId: "project-resource:demo:parts",
        projectId: "demo",
        resourceId: "parts"
      },
      operation: "snapshot",
      status: "committed",
      committedAt: "2026-06-22T00:09:00.000Z",
      source: {
        sourceId: "project-resource:demo:parts",
        runId: "tx-runtime"
      }
    });
    const rowEvent = platformDatasetKernelRowEventFromProvider("data_connection_mirror", {
      eventId: "row-event-runtime",
      rowId: "row-runtime",
      dataset: {
        datasetId: "dataset-parts",
        objectTypeId: "Part"
      },
      operation: "upsert",
      payload: { number: "P-100" },
      committedAt: "2026-06-22T00:10:00.000Z",
      diagnostics: [],
      source: {
        sourceId: "source-windchill",
        mirrorId: "mirror-runtime",
        runId: "run-runtime"
      }
    });

    assert.equal(metadata.contractVersion, "2026-06-22");
    assert.deepEqual(metadata.primitiveTableIds, [PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract]);
    assert.equal(metadata.adapters?.[0]?.provider, "ontology_projection");
    assert.equal(activeViewMetadata.activeView.fileCount, 1);
    assert.deepEqual(activeViewMetadata.primitiveTableIds, [
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract
    ]);
    assert.equal(activeViewMetadata.activeView.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view);
    assert.equal(activeViewMetadata.adapters?.[0]?.provider, "project_resource_files");
    assert.equal(readModel.contractVersion, "2026-06-22");
    assert.equal(readModel.adapters?.[0]?.module, "platform_dataset_kernel_metadata");
    assert.deepEqual(readModel.lineage?.downstream.map((ref) => ref.objectTypeId), ["Part"]);
    assert.equal(lineageReadModel.lineage.evidence[0], "ontology-object-type:Part");
    assert.equal(activeViewReadModel.activeView.fileCount, 1);
    assert.equal(mirrorReadModel.mirror.provider, "data_connection_source_mirror");
    assert.equal(governedDatasetView.kernelVersion, "2026-06-22");
    assert.equal(governedDatasetView.activeView.viewId, "project-resource-files:active-view:project-resource:demo:parts");
    assert.equal(transaction.kernelVersion, "2026-06-22");
    assert.equal(transaction.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction);
    assert.equal(transaction.recordId, "platform_storage_kernel.primitive.dataset_transaction:tx-runtime");
    assert.equal(transaction.source.provider, "project_resource_files");
    assert.equal(rowEvent.kernelVersion, "2026-06-22");
    assert.equal(rowEvent.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event);
    assert.equal(rowEvent.recordId, "platform_storage_kernel.primitive.row_event:row-event-runtime");
    assert.equal(rowEvent.source.provider, "data_connection_mirror");
  });

  it("composes cross-provider lineage read models in the DatasetKernel runtime", () => {
    const objectIndex = platformDatasetKernelLineageMetadataFromProvider("object_index", {
      lineage: {
        upstream: [{
          provider: "object_index",
          sourceId: "object-provider:parts"
        }],
        downstream: [{
          datasetId: "object-index:parts",
          objectTypeId: "Part"
        }],
        evidence: ["object-provider:parts"]
      }
    });
    const ontologyProjection = platformDatasetKernelLineageMetadataFromProvider("ontology_projection", {
      lineage: {
        upstream: [{
          provider: "ontology_projection",
          sourceId: "ontology:Part"
        }],
        downstream: [{
          datasetId: "ontology-projection:parts",
          objectTypeId: "Part"
        }],
        evidence: ["ontology-object-type:Part"]
      }
    });
    const readModel = platformDatasetKernelLineageReadModelFromKernelMetadata(
      ["object_index", "ontology_projection"],
      {
        generatedAt: "2026-06-22T00:09:30.000Z",
        metadata: [objectIndex, ontologyProjection]
      }
    );

    assert.deepEqual(readModel?.adapters?.map((adapter) => adapter.provider), [
      "object_index",
      "ontology_projection"
    ]);
    assert.deepEqual(readModel?.lineage.upstream.map((ref) => ref.provider), [
      "object_index",
      "ontology_projection"
    ]);
    assert.deepEqual(readModel?.lineage.downstream.map((ref) => ref.datasetId), [
      "object-index:parts",
      "ontology-projection:parts"
    ]);
    assert.deepEqual(readModel?.lineage.evidence, [
      "object-provider:parts",
      "ontology-object-type:Part"
    ]);
  });

  it("aggregates product metadata lineage for read-model surfaces", () => {
    const first = platformDatasetKernelMetadata({
      lineage: {
        upstream: [{
          provider: "object_index",
          sourceId: "source-one"
        }],
        downstream: [{
          datasetId: "dataset-one",
          objectTypeId: "Part"
        }],
        evidence: ["object-record:P-100"]
      }
    });
    const second = platformDatasetKernelMetadata({
      lineage: {
        upstream: [{
          provider: "object_index",
          sourceId: "source-one"
        }],
        downstream: [{
          datasetId: "dataset-two",
          objectTypeId: "Part"
        }],
        evidence: ["object-record:P-200"]
      }
    });
    const lineage = platformDatasetKernelLineageFromMetadata([
      first,
      second
    ]);
    const objectIndexReadModel = platformDatasetKernelReadModelFromObjectIndexRecords([
      { properties: { kernel: first } },
      { properties: { kernel: second } }
    ], {
      generatedAt: "2026-06-22T00:10:00.000Z"
    });
    const globalSearchReadModel = platformDatasetKernelReadModelFromGlobalSearchResults([
      { raw: { kernel: first } },
      { raw: { kernel: second } }
    ], {
      generatedAt: "2026-06-22T00:11:00.000Z"
    });
    const assetGraphReadModel = platformDatasetKernelReadModelFromAssetGraphNodes([
      { kernel: first },
      { kernel: second }
    ], {
      generatedAt: "2026-06-22T00:12:00.000Z"
    });

    assert.deepEqual(lineage?.upstream.map((ref) => ref.sourceId), ["source-one"]);
    assert.deepEqual(lineage?.downstream.map((ref) => ref.datasetId), ["dataset-one", "dataset-two"]);
    assert.deepEqual(lineage?.evidence, ["object-record:P-100", "object-record:P-200"]);
    assert.equal(objectIndexReadModel?.adapters?.[0]?.provider, "object_index");
    assert.equal(objectIndexReadModel?.lineage.downstream.length, 2);
    assert.equal(globalSearchReadModel?.adapters?.[0]?.provider, "global_search");
    assert.equal(globalSearchReadModel?.generatedAt, "2026-06-22T00:11:00.000Z");
    assert.equal(assetGraphReadModel?.adapters?.[0]?.provider, "asset_graph");
    assert.equal(assetGraphReadModel?.lineage.evidence.length, 2);
  });
});
