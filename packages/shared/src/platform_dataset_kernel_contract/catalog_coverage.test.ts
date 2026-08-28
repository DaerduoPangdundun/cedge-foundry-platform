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
describe("platform kernel catalog coverage", () => {
  it("derives shared kernel catalog capability summaries", () => {
    assert.deepEqual(platformKernelCatalogCapabilitySummaries({
      capabilities: ["active_view", "lineage_contract"],
      providersByCapability: {
        active_view: ["project_resource_files", "data_connection_mirror"],
        lineage_contract: ["project_resource_files"]
      }
    }), [{
      capability: "active_view",
      providers: ["project_resource_files", "data_connection_mirror"],
      providerCount: 2
    }, {
      capability: "lineage_contract",
      providers: ["project_resource_files"],
      providerCount: 1
    }]);
  });

  it("marks derived kernel catalogs partial when provider or primitive coverage drifts", () => {
    const partialDatasetKernel: PlatformDatasetKernel = {
      ...PLATFORM_DATASET_KERNEL,
      contract: {
        ...PLATFORM_DATASET_KERNEL.contract,
        owns: ["dataset_transaction", "schema_governance"],
        providers: ["project_resource_files", "data_connection_mirror"]
      },
      providerRegistry: {
        ...PLATFORM_DATASET_KERNEL.providerRegistry,
        adapters: PLATFORM_DATASET_KERNEL.providerRegistry.adapters.filter((adapter) =>
          adapter.provider === "data_connection_mirror" || adapter.provider === "global_search"
        )
      },
      capabilityIndex: {
        ...PLATFORM_DATASET_KERNEL.capabilityIndex,
        dataset_transaction: [],
        schema_governance: []
      }
    };

    assert.deepEqual(platformDatasetKernelCatalog(partialDatasetKernel).coverage, {
      status: "partial",
      missingProviders: ["project_resource_files"],
      extraProviders: ["global_search"],
      uncoveredContractPrimitives: ["dataset_transaction", "schema_governance"]
    });
  });

  it("declares a provider adapter registry for every mirror kernel provider", () => {
    assert.equal(PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY.kind, "platform_mirror_kernel_provider_registry");
    assert.equal(PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY.version, PLATFORM_MIRROR_KERNEL_CONTRACT.version);
    assert.deepEqual(platformMirrorKernelProviderRegistryCoverage(), {
      missingProviders: [],
      extraProviders: []
    });
    assert.deepEqual(
      PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY.adapters.map((adapter) => adapter.provider),
      PLATFORM_MIRROR_KERNEL_CONTRACT.providers
    );
    assert.deepEqual(platformMirrorKernelProviderCapabilities("data_connection_source_mirror"), [
      "source_mirror",
      "checkpoint",
      "schema_governance",
      "governance_snapshot"
    ]);
    assert.equal(
      platformMirrorKernelProviderAdapter("data_connection_source_mirror")?.module,
      "platform_mirror_kernel_data_connection"
    );
    assert.deepEqual(platformMirrorKernelProvidersForCapability("schema_governance"), [
      "data_connection_source_mirror"
    ]);
    assert.deepEqual(
      platformMirrorKernelProviderAdaptersForCapability("governance_snapshot").map((adapter) => adapter.module),
      ["platform_mirror_kernel_data_connection"]
    );
    assert.deepEqual(
      platformMirrorKernelCapabilityIndex(PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY.adapters),
      PLATFORM_MIRROR_KERNEL.capabilityIndex
    );
    assertCapabilityIndexMatchesAdapters(
      PLATFORM_MIRROR_KERNEL.capabilityIndex,
      PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY.adapters
    );
  });

  it("declares a provider adapter registry for every kernel provider", () => {
    assert.equal(PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY.kind, "platform_dataset_kernel_provider_registry");
    assert.equal(PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY.version, PLATFORM_DATASET_KERNEL_CONTRACT.version);
    assert.deepEqual(platformDatasetKernelProviderRegistryCoverage(), {
      missingProviders: [],
      extraProviders: []
    });
    assert.deepEqual(
      PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY.adapters.map((adapter) => adapter.provider),
      PLATFORM_DATASET_KERNEL_CONTRACT.providers
    );
    assert.deepEqual(platformDatasetKernelProviderCapabilities("data_connection_mirror"), [
      "row_event",
      "active_view",
      "schema_governance",
      "lineage_contract",
      "mirror_governance",
      "read_model"
    ]);
    assert.deepEqual(platformDatasetKernelProviderCapabilities("project_resource_files"), [
      "dataset_transaction",
      "active_view",
      "lineage_contract",
      "read_model"
    ]);
    assert.ok(platformDatasetKernelProviderCapabilities("object_index").includes("read_model"));
    assert.deepEqual(platformDatasetKernelProviderCapabilities("code_repository"), [
      "dataset_transaction",
      "row_event",
      "active_view",
      "schema_governance",
      "lineage_contract",
      "read_model"
    ]);
    assert.deepEqual(platformDatasetKernelProvidersForCapability("dataset_transaction"), [
      "project_resource_files",
      "data_connection_writeback",
      "object_index",
      "marketplace_installation",
      "action_write_proposal",
      "code_repository",
      "logic_run_history",
      "agent_run_history"
    ]);
    assert.deepEqual(platformDatasetKernelProvidersForCapability("row_event"), [
      "data_connection_mirror",
      "data_connection_writeback",
      "object_index",
      "marketplace_installation",
      "action_write_proposal",
      "code_repository",
      "logic_run_history",
      "agent_run_history"
    ]);
    assert.deepEqual(
      platformDatasetKernelProviderAdaptersForCapability("active_view").map((adapter) => adapter.provider),
      [
        "project_resource_files",
        "data_connection_mirror",
        "data_connection_writeback",
        "marketplace_installation",
        "action_write_proposal",
        "workflow_lineage",
        "code_repository",
        "logic_run_history",
        "agent_run_history"
      ]
    );
    assert.deepEqual(
      platformDatasetKernelCapabilityIndex(PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY.adapters),
      PLATFORM_DATASET_KERNEL.capabilityIndex
    );
    assert.equal(
      platformDatasetKernelProviderAdapter("workflow_lineage")?.module,
      "platform_dataset_kernel_workflow_lineage"
    );
    assert.equal(
      platformDatasetKernelProviderAdapter("agent_run_history")?.module,
      "platform_dataset_kernel_execution_history"
    );
    assertCapabilityIndexMatchesAdapters(
      PLATFORM_DATASET_KERNEL.capabilityIndex,
      PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY.adapters
    );
  });
});
