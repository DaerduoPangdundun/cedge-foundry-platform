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
import { platformKernelPublicCatalogContext } from "./public_catalog_context.js";
describe("platform kernel public catalog derivation", () => {
  it("derives public kernel catalogs from the kernel facades (4)", () => {
    const {
      storageCatalog,
      storageDatabaseTableInputs,
      storageDatabaseConstraintExpectations,
      storageDatabaseIndexExpectations,
      storageDatabaseSchemaExpectations,
      storageDatabaseReferencedByConstraintIndex,
      storageDatabaseRelationEdgeExpectations,
      storageDatabaseTableIds,
      storageDatabaseTableDependencyOrder,
      storageDatabaseTableDependencyCycleTableIds,
      storageDatabaseUpstreamTableDependencyIndex,
      storageDatabaseDownstreamTableDependencyIndex,
      storageDatabaseUpstreamDependencyDigest,
      storageDatabaseDownstreamDependencyDigest,
      storageDatabaseRelationGraphDigest,
      storageDatabaseOutgoingRelationEdgeIndex,
      storageDatabaseIncomingRelationEdgeIndex,
      storageDatabaseCatalog,
      staleRelationGraphBaseline,
      storageSchemaBaseline,
      storageGovernanceBaseline,
      staleGovernanceBaseline,
      rootPromotionLedgerEntry,
      nextPromotionLedgerEntry,
      promotionLedgerCheckpoint,
      stalePromotionLedgerCheckpoint,
      brokenPromotionLedgerEntry,
      staleStorageSchemaBaseline,
      invalidRelationStorageCatalog,
      datasetCatalog,
      mirrorCatalog,
      storageCatalogReadModel,
      driftedStorageCatalog,
      baselineDriftedStorageCatalog,
      partialStorageCatalog
    } = platformKernelPublicCatalogContext();

    assert.equal(storageCatalogReadModel.version, storageCatalog.version);
    assert.equal(storageCatalogReadModel.status, storageCatalog.coverage.status);
    assert.equal(storageCatalogReadModel.partialCatalogCount, storageCatalog.coverage.partialCatalogs.length);
    assert.equal(storageCatalogReadModel.gapCount, storageCatalog.coverage.gaps.length);
    assert.equal(
      storageCatalogReadModel.readyCapabilityCount,
      storageCatalog.capabilities.filter((capability) => capability.status === "ready").length
    );
    assert.equal(
      storageCatalogReadModel.partialCapabilityCount,
      storageCatalog.capabilities.filter((capability) => capability.status === "partial").length
    );
    assert.deepEqual(storageCatalogReadModel.catalogs, storageCatalog.catalogs);
    assert.deepEqual(storageCatalogReadModel.capabilities, storageCatalog.capabilities);
    assert.deepEqual(storageCatalogReadModel.contract, storageCatalog.contract);
    assert.deepEqual(storageCatalogReadModel.relationIntegrity, storageCatalog.relationIntegrity);
    assert.deepEqual(storageCatalogReadModel.projectionIntegrity, storageCatalog.projectionIntegrity);
    assert.deepEqual(storageCatalogReadModel.schemaBaseline, storageCatalog.schemaBaseline);
    assert.deepEqual(storageCatalogReadModel.schemaDrift, storageCatalog.schemaDrift);
    assert.deepEqual(storageCatalogReadModel.database, storageCatalog.database);
    assert.deepEqual(storageCatalogReadModel.systemTables, storageCatalog.systemTables);
    assert.deepEqual(storageCatalogReadModel.primitiveTables, storageCatalog.primitiveTables);
    assert.equal(Object.hasOwn(storageCatalogReadModel, "dataset"), false);
    assert.equal(Object.hasOwn(storageCatalogReadModel, "mirror"), false);

    assert.equal(driftedStorageCatalog.status, "partial");
    assert.equal(driftedStorageCatalog.database.status, "partial");
    assert.deepEqual(driftedStorageCatalog.schemaDrift, {
      status: "partial",
      expectedSchemaCount: 2,
      actualSchemaCount: storageCatalog.database.schemaCount,
      issueCount: storageCatalog.database.schemaCount + 1,
      missingSchemaCount: 1,
      unexpectedSchemaCount: storageCatalog.database.schemaCount - 1,
      changedSchemaCount: 1,
      issues: [{
        schemaId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`,
        tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        issueType: "changed_schema",
        expectedDigest: "stale-provider-relations-schema",
        actualDigest: storageCatalog.database.schemaCatalog[`${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`].schemaDigest
      }, {
        schemaId: "platform_storage_kernel.missing_table.schema",
        issueType: "missing_schema",
        expectedDigest: "missing-table-schema"
      }, ...storageCatalog.database.schemaIds.filter((schemaId) =>
        schemaId !== `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`
      ).map((schemaId) => ({
        schemaId,
        tableId: storageCatalog.database.schemaCatalog[schemaId].tableId,
        issueType: "unexpected_schema" as const,
        actualDigest: storageCatalog.database.schemaCatalog[schemaId].schemaDigest
      }))]
    });
    assert.equal(baselineDriftedStorageCatalog.status, "partial");
    assert.equal(baselineDriftedStorageCatalog.database.status, "partial");
    assert.equal(baselineDriftedStorageCatalog.schemaDrift.baselineId, staleStorageSchemaBaseline.id);
    assert.equal(baselineDriftedStorageCatalog.schemaDrift.baselineDigest, staleStorageSchemaBaseline.schemaDigest);
    assert.equal(baselineDriftedStorageCatalog.schemaDrift.issueCount, storageCatalog.database.schemaCount + 1);

    assert.equal(partialStorageCatalog.partialCatalogCount, 1);
    assert.equal(partialStorageCatalog.gapCount, 1);
    assert.equal(partialStorageCatalog.readyCapabilityCount, 6);
    assert.equal(partialStorageCatalog.partialCapabilityCount, 5);
    assert.equal(
      partialStorageCatalog.capabilities.find((capability) =>
        capability.id === "platform_storage_kernel_catalog.primitive.dataset_transaction"
      )?.status,
      "partial"
    );
    assert.equal(
      partialStorageCatalog.capabilities.find((capability) =>
        capability.id === "platform_storage_kernel_catalog.primitive.active_view"
      )?.status,
      "partial"
    );
    assert.deepEqual(
      partialStorageCatalog.capabilities.find((capability) =>
        capability.id === "platform_storage_kernel_catalog.primitive.active_view"
      )?.missingProviders,
      ["project_resource_files"]
    );
    assert.equal(
      partialStorageCatalog.capabilities.find((capability) =>
        capability.id === "platform_storage_kernel_catalog.primitive.lineage_contract"
      )?.status,
      "partial"
    );
    assert.deepEqual(
      partialStorageCatalog.capabilities.find((capability) =>
        capability.id === "platform_storage_kernel_catalog.primitive.schema_governance"
      )?.members,
      ["dataset", "mirror"]
    );
    assert.equal(
      partialStorageCatalog.capabilities.find((capability) =>
        capability.id === "platform_storage_kernel_catalog.primitive.schema_governance"
      )?.status,
      "ready"
    );
    assert.deepEqual(partialStorageCatalog.coverage, {
      status: "partial",
      partialCatalogs: ["dataset"],
      gaps: [{
        catalog: "dataset",
        missingProviders: ["project_resource_files"],
        extraProviders: [],
        uncoveredContractPrimitives: ["dataset_transaction"]
      }]
    });
  });
});
