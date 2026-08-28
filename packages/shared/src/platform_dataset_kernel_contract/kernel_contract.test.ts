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
describe("platform dataset kernel contract primitives", () => {
  it("uses fixed-length lineage identities while retaining complete evidence in the payload", () => {
    const evidence = Array.from({ length: 100 }, (_, index) => `row-event:${index}:${"x".repeat(80)}`);
    const first = platformDatasetKernelPrimitiveRecordId("lineage_contract", { evidence });
    const repeat = platformDatasetKernelPrimitiveRecordId("lineage_contract", { evidence });
    const changed = platformDatasetKernelPrimitiveRecordId("lineage_contract", { evidence: [...evidence, "changed"] });

    assert.match(first, /^platform_storage_kernel\.primitive\.lineage_contract:lineage:fnv1a128:[0-9a-f]{32}$/);
    assert.equal(first, repeat);
    assert.notEqual(first, changed);
    assert.ok(first.length < 128);
  });

  it("declares the shared storage semantics that product surfaces must converge on", () => {
    assert.deepEqual(PLATFORM_DATASET_KERNEL_CONTRACT.owns, [
      "dataset_transaction",
      "row_event",
      "active_view",
      "schema_governance",
      "lineage_contract"
    ]);
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("project_resource_files"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("data_connection_mirror"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("object_index"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("global_search"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("ontology_projection"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("asset_graph"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("workflow_lineage"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("logic_run_history"));
    assert.ok(PLATFORM_DATASET_KERNEL_CONTRACT.providers.includes("agent_run_history"));
  });

  it("declares the mirror kernel contract as a separate storage-plane kernel", () => {
    assert.equal(PLATFORM_MIRROR_KERNEL_CONTRACT.kind, "platform_mirror_kernel_contract");
    assert.equal(PLATFORM_MIRROR_KERNEL_CONTRACT.version, PLATFORM_MIRROR_KERNEL_VERSION);
    assert.deepEqual(PLATFORM_MIRROR_KERNEL_CONTRACT.owns, [
      "source_mirror",
      "checkpoint",
      "schema_governance",
      "governance_snapshot"
    ]);
    assert.deepEqual(PLATFORM_MIRROR_KERNEL_CONTRACT.providers, ["data_connection_source_mirror"]);
  });

  it("declares unified kernel facades without moving provider logic into core", () => {
    assert.equal(PLATFORM_DATASET_KERNEL.kind, "platform_dataset_kernel");
    assert.equal(PLATFORM_DATASET_KERNEL.version, PLATFORM_DATASET_KERNEL_CONTRACT.version);
    assert.equal(PLATFORM_DATASET_KERNEL.contract, PLATFORM_DATASET_KERNEL_CONTRACT);
    assert.equal(PLATFORM_DATASET_KERNEL.providerRegistry, PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY);
    assert.deepEqual(PLATFORM_DATASET_KERNEL.capabilityIndex.dataset_transaction, [
      "project_resource_files",
      "data_connection_writeback",
      "object_index",
      "marketplace_installation",
      "action_write_proposal",
      "code_repository",
      "logic_run_history",
      "agent_run_history"
    ]);
    assert.deepEqual(PLATFORM_DATASET_KERNEL.capabilityIndex.row_event, [
      "data_connection_mirror",
      "data_connection_writeback",
      "object_index",
      "marketplace_installation",
      "action_write_proposal",
      "code_repository",
      "logic_run_history",
      "agent_run_history"
    ]);

    assert.equal(PLATFORM_MIRROR_KERNEL.kind, "platform_mirror_kernel");
    assert.equal(PLATFORM_MIRROR_KERNEL.version, PLATFORM_MIRROR_KERNEL_CONTRACT.version);
    assert.equal(PLATFORM_MIRROR_KERNEL.contract, PLATFORM_MIRROR_KERNEL_CONTRACT);
    assert.equal(PLATFORM_MIRROR_KERNEL.providerRegistry, PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY);
    assert.deepEqual(PLATFORM_MIRROR_KERNEL.capabilityIndex.governance_snapshot, [
      "data_connection_source_mirror"
    ]);

    assert.equal(PLATFORM_STORAGE_KERNEL.kind, "platform_storage_kernel");
    assert.equal(PLATFORM_STORAGE_KERNEL.version, PLATFORM_STORAGE_KERNEL_VERSION);
    assert.equal(PLATFORM_STORAGE_KERNEL.contract, PLATFORM_STORAGE_KERNEL_CONTRACT);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.members, PLATFORM_STORAGE_KERNEL_MEMBERS);
    assert.equal(PLATFORM_STORAGE_KERNEL.dataset, PLATFORM_DATASET_KERNEL);
    assert.equal(PLATFORM_STORAGE_KERNEL.mirror, PLATFORM_MIRROR_KERNEL);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL_CONTRACT.owns, [
      "dataset_transaction",
      "row_event",
      "active_view",
      "schema_governance",
      "lineage_contract",
      "source_mirror",
      "checkpoint",
      "governance_snapshot"
    ]);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL_CONTRACT.providers, [
      ...PLATFORM_DATASET_KERNEL_CONTRACT.providers,
      ...PLATFORM_MIRROR_KERNEL_CONTRACT.providers
    ]);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL_CONTRACT.members.map((member) => member.member), ["dataset", "mirror"]);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL_CONTRACT.members[0]?.owns, PLATFORM_DATASET_KERNEL_CONTRACT.owns);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL_CONTRACT.members[1]?.owns, PLATFORM_MIRROR_KERNEL_CONTRACT.owns);
    assert.equal(
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS
    );
    assert.deepEqual(
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.filter((relation) =>
        relation.provider === "project_resource_files"
      ),
      [{
        id: "dataset.project_resource_files.dataset_transaction",
        member: "dataset",
        provider: "project_resource_files",
        primitive: "dataset_transaction"
      }, {
        id: "dataset.project_resource_files.active_view",
        member: "dataset",
        provider: "project_resource_files",
        primitive: "active_view"
      }, {
        id: "dataset.project_resource_files.lineage_contract",
        member: "dataset",
        provider: "project_resource_files",
        primitive: "lineage_contract"
      }]
    );
    assert.equal(
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.some((relation) =>
        relation.provider === "project_resource_files" && relation.primitive === "row_event"
      ),
      false
    );
    assert.deepEqual(
      platformStorageKernelProviderPrimitiveRelations(),
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations
    );
    assert.equal(
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX
    );
    assert.deepEqual(
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex["dataset.project_resource_files.active_view"],
      {
        id: "dataset.project_resource_files.active_view",
        member: "dataset",
        provider: "project_resource_files",
        primitive: "active_view"
      }
    );
    assert.deepEqual(
      platformStorageKernelProviderPrimitiveRelationIndex(),
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex
    );
    assert.equal(
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIntegrity,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY
    );
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIntegrity, {
      status: "ready",
      duplicateIds: [],
      idMismatches: [],
      missingIndexedIds: [],
      orphanMembers: [],
      orphanProviders: [],
      orphanPrimitives: []
    });
    assert.deepEqual(platformStorageKernelProviderPrimitiveRelationIntegrity([
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex["dataset.project_resource_files.active_view"],
      {
        id: "dataset.project_resource_files.active_view",
        member: "dataset",
        provider: "project_resource_files",
        primitive: "row_event"
      }
    ], PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex), {
      status: "invalid",
      duplicateIds: ["dataset.project_resource_files.active_view"],
      idMismatches: ["dataset.project_resource_files.active_view"],
      missingIndexedIds: ["dataset.project_resource_files.active_view"],
      orphanMembers: [],
      orphanProviders: [],
      orphanPrimitives: []
    });
    assert.equal(
      platformStorageKernelProviderPrimitiveRelationId({
        member: "dataset",
        provider: "project_resource_files",
        primitive: "active_view"
      }),
      "dataset.project_resource_files.active_view"
    );
    assert.equal(PLATFORM_STORAGE_KERNEL.capabilityIndex, PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.capabilityIndex.dataset_transaction, [
      "project_resource_files",
      "data_connection_writeback",
      "object_index",
      "marketplace_installation",
      "action_write_proposal",
      "code_repository",
      "logic_run_history",
      "agent_run_history"
    ]);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.capabilityIndex.row_event, [
      "data_connection_mirror",
      "data_connection_writeback",
      "object_index",
      "marketplace_installation",
      "action_write_proposal",
      "code_repository",
      "logic_run_history",
      "agent_run_history"
    ]);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.capabilityIndex.schema_governance, [
      "data_connection_mirror",
      "data_connection_writeback",
      "marketplace_installation",
      "action_write_proposal",
      "code_repository",
      "data_connection_source_mirror"
    ]);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.capabilityIndex.source_mirror, ["data_connection_source_mirror"]);
    assert.equal(PLATFORM_STORAGE_KERNEL.primitiveIndex, PLATFORM_STORAGE_KERNEL_PRIMITIVE_INDEX);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.primitiveIndex.schema_governance, {
      capability: "schema_governance",
      memberCount: 2,
      members: ["dataset", "mirror"],
      providerCount: 6,
      providers: [
        "data_connection_mirror",
        "data_connection_writeback",
        "marketplace_installation",
        "action_write_proposal",
        "code_repository",
        "data_connection_source_mirror"
      ]
    });
    assert.deepEqual(platformStorageKernelMembersForCapability("schema_governance"), ["dataset", "mirror"]);
    assert.deepEqual(
      platformStorageKernelPrimitiveOwnership("schema_governance"),
      PLATFORM_STORAGE_KERNEL.primitiveIndex.schema_governance
    );
    assert.equal(PLATFORM_STORAGE_KERNEL.memberIndex, PLATFORM_STORAGE_KERNEL_MEMBER_INDEX);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.memberIndex.dataset, {
      member: "dataset",
      kind: PLATFORM_DATASET_KERNEL_CONTRACT.kind,
      version: PLATFORM_DATASET_KERNEL_CONTRACT.version,
      primitiveCount: PLATFORM_DATASET_KERNEL_CONTRACT.owns.length,
      providerCount: PLATFORM_DATASET_KERNEL_CONTRACT.providers.length,
      primitives: PLATFORM_DATASET_KERNEL_CONTRACT.owns,
      providers: PLATFORM_DATASET_KERNEL_CONTRACT.providers
    });
    assert.deepEqual(
      platformStorageKernelMemberOwnership("mirror"),
      PLATFORM_STORAGE_KERNEL.memberIndex.mirror
    );
    assert.deepEqual(platformStorageKernelMemberIndex(), PLATFORM_STORAGE_KERNEL.memberIndex);
    assert.equal(PLATFORM_STORAGE_KERNEL.providerIndex, PLATFORM_STORAGE_KERNEL_PROVIDER_INDEX);
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.providerIndex.data_connection_source_mirror, {
      provider: "data_connection_source_mirror",
      member: "mirror",
      primitiveCount: PLATFORM_MIRROR_KERNEL_CONTRACT.owns.length,
      primitives: PLATFORM_MIRROR_KERNEL_CONTRACT.owns
    });
    assert.deepEqual(PLATFORM_STORAGE_KERNEL.providerIndex.project_resource_files, {
      provider: "project_resource_files",
      member: "dataset",
      primitiveCount: 3,
      primitives: ["dataset_transaction", "active_view", "lineage_contract"]
    });
    assert.equal(platformStorageKernelMemberForProvider("data_connection_source_mirror"), "mirror");
    assert.deepEqual(
      platformStorageKernelProviderOwnership("project_resource_files"),
      PLATFORM_STORAGE_KERNEL.providerIndex.project_resource_files
    );
    assert.deepEqual(platformStorageKernelProviderIndex(), PLATFORM_STORAGE_KERNEL.providerIndex);
    assert.deepEqual(
      platformStorageKernelProvidersForCapability("schema_governance"),
      PLATFORM_STORAGE_KERNEL.capabilityIndex.schema_governance
    );
    assert.deepEqual(platformStorageKernelCapabilityIndex(), PLATFORM_STORAGE_KERNEL.capabilityIndex);
    assert.deepEqual(platformStorageKernelPrimitiveIndex(), PLATFORM_STORAGE_KERNEL.primitiveIndex);
  });
});
