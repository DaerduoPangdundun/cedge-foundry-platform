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
  platformDatasetKernelSchemaGovernanceFromProjectResourceFiles,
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
describe("platform dataset kernel project resource adapters", () => {
  it("adapts project resource file transactions into dataset kernel transactions", () => {
    const governance = platformDatasetKernelSchemaGovernanceFromProjectResourceFiles([{
      projectId: "demo",
      resourceId: "parts",
      fileId: "file-a",
      fileName: "parts.csv",
      mimeType: "text/csv",
      sizeBytes: 10,
      sha256: "sha-a",
      createdAt: "2026-06-22T00:59:00.000Z",
      createdBy: "operator"
    }]);
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-1",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T01:00:00.000Z",
      createdAt: "2026-06-22T00:59:00.000Z",
      createdBy: "operator",
      fileCount: 3
    }, { schemaGovernance: governance });

    assert.equal(transaction.dataset.datasetId, "project-resource:demo:parts");
    assert.equal(transaction.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction);
    assert.equal(transaction.recordId, "platform_storage_kernel.primitive.dataset_transaction:tx-1");
    assert.equal(transaction.operation, "snapshot");
    assert.equal(transaction.status, "committed");
    assert.equal(transaction.source.provider, "project_resource_files");
    assert.equal(transaction.schemaGovernance?.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance);
    assert.match(
      transaction.schemaGovernance?.schemaDigest ?? "",
      /^project-resource-files:demo:parts:resource:project-resource-file-schema:fnv1a128:[0-9a-f]{32}$/
    );
    assert.deepEqual(transaction.metrics, { fileCount: 3, rowCount: 3 });
    assert.deepEqual(transaction.lineage?.downstream.map((ref) => ref.datasetId), ["project-resource:demo:parts"]);
    assert.deepEqual(transaction.lineage?.upstream.map((ref) => ref.runId), ["tx-1"]);
    assert.deepEqual(transaction.lineage?.evidence, ["project-resource-file-transaction:tx-1"]);

    const readModel = platformDatasetKernelReadModelFromProjectResourceFileTransactions({
      generatedAt: "2026-06-22T01:10:00.000Z",
      transactions: [transaction]
    });
    assert.equal(readModel.adapters?.[0]?.provider, "project_resource_files");
    assert.equal(readModel.transactions?.[0]?.transactionId, "tx-1");

    const compaction = platformDatasetKernelTransactionFromProjectResourceFileCompaction({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "compact-1",
      committedAt: "2026-06-22T01:20:00.000Z",
      createdBy: "operator",
      fileCount: 2
    });
    assert.equal(compaction.operation, "compact");
    assert.equal(compaction.status, "committed");
    assert.equal(compaction.dataset.datasetId, "project-resource:demo:parts");
    assert.deepEqual(compaction.metrics, { fileCount: 2, rowCount: 2 });
    assert.deepEqual(compaction.lineage?.evidence, [
      "project-resource-file-compaction:demo:parts:compact-1"
    ]);
  });

  it("adapts project resource files into dataset kernel active views", () => {
    const files = [
      {
        projectId: "demo",
        resourceId: "parts",
        fileId: "file-b",
        fileName: "b.csv",
        sizeBytes: 20,
        sha256: "sha-b",
        createdAt: "2026-06-22T01:00:00.000Z",
        createdBy: "operator"
      },
      {
        projectId: "demo",
        resourceId: "parts",
        fileId: "file-a",
        fileName: "a.csv",
        sizeBytes: 10,
        sha256: "sha-a",
        createdAt: "2026-06-22T00:59:00.000Z",
        createdBy: "operator"
      }
    ];
    const view = platformDatasetKernelActiveViewFromProjectResourceFiles(files, {
      generatedAt: "2026-06-22T01:10:00.000Z",
      branchName: "feature/input",
      resolvedBranchName: "master"
    });
    const lineage = platformDatasetKernelLineageFromProjectResourceFiles(files, view);

    assert.equal(view.dataset.datasetId, "project-resource:demo:parts");
    assert.equal(view.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view);
    assert.equal(view.recordId, "platform_storage_kernel.primitive.active_view:project-resource-files:active-view:project-resource:demo:parts:master|project:demo|resource:parts");
    assert.equal(view.dataset.projectId, "demo");
    assert.equal(view.dataset.resourceId, "parts");
    assert.equal(view.branchName, "master");
    assert.equal(view.fileCount, 2);
    assert.match(view.contentDigest ?? "", /^project-resource-files:fnv1a128:[0-9a-f]{32}$/);
    assert.match(
      view.schemaDigest ?? "",
      /^project-resource-files:demo:parts:resource:project-resource-file-schema:fnv1a128:[0-9a-f]{32}$/
    );
    assert.deepEqual(lineage.downstream.map((ref) => ref.datasetId), ["project-resource:demo:parts"]);
    assert.deepEqual(lineage.upstream.map((ref) => ref.sourceId), ["project-resource:demo:parts"]);
    assert.deepEqual(lineage.evidence, [view.contentDigest]);

    const readModel = platformDatasetKernelReadModelFromProjectResourceFiles(files, {
      generatedAt: "2026-06-22T01:10:00.000Z",
      branchName: "feature/input",
      resolvedBranchName: "master"
    });
    assert.equal(readModel.adapters?.[0]?.provider, "project_resource_files");
    assert.equal(readModel.activeView?.fileCount, 2);
    assert.equal(readModel.schemaGovernance?.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance);
    assert.match(
      readModel.schemaGovernance?.fieldFingerprint ?? "",
      /^project-resource-file-schema:fnv1a128:[0-9a-f]{32}$/
    );
    assert.deepEqual(readModel.schemaGovernance?.evidence, [
      `project-resource-file-schema:${readModel.schemaGovernance?.fieldFingerprint}`
    ]);
    assert.deepEqual(readModel.primitiveTableIds, [
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract
    ]);
  });

  it("adapts project resource file branches through runtime metadata composition", () => {
    const branches = [
      {
        projectId: "demo",
        resourceId: "parts",
        branchName: "master",
        transactionId: "tx-branch-1",
        transactionCommittedAt: "2026-06-22T01:00:00.000Z",
        createdAt: "2026-06-22T00:00:00.000Z",
        createdBy: "operator",
        updatedAt: "2026-06-22T01:00:00.000Z",
        updatedBy: "operator"
      },
      {
        projectId: "demo",
        resourceId: "parts",
        branchName: "feature/input",
        transactionId: "tx-branch-2",
        transactionCommittedAt: "2026-06-22T01:05:00.000Z",
        createdAt: "2026-06-22T00:05:00.000Z",
        createdBy: "operator",
        updatedAt: "2026-06-22T01:05:00.000Z",
        updatedBy: "operator"
      }
    ];
    const readModel = platformDatasetKernelReadModelFromProjectResourceFileBranches(branches, {
      generatedAt: "2026-06-22T01:10:00.000Z"
    });

    assert.equal(readModel?.adapters?.[0]?.provider, "project_resource_files");
    assert.deepEqual(readModel?.lineage.downstream.map((ref) => ref.datasetId), ["project-resource:demo:parts"]);
    assert.deepEqual(readModel?.lineage.upstream.map((ref) => ref.runId), ["tx-branch-1", "tx-branch-2"]);
    assert.deepEqual(readModel?.lineage.evidence, [
      "project-resource-file-branch:demo:parts:master",
      "project-resource-file-branch:demo:parts:feature/input"
    ]);
  });
});
