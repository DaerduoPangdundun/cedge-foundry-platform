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
  it("derives public kernel catalogs from the kernel facades (2)", () => {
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

    assert.deepEqual(platformStorageKernelDatabaseRelationGraphDriftAudit({
      catalog: storageDatabaseCatalog
    }), {
      status: "ready",
      expectedRelationEdgeCount: storageCatalog.database.relationEdgeCount,
      actualRelationEdgeCount: storageCatalog.database.relationEdgeCount,
      expectedCycleCount: 0,
      actualCycleCount: 0,
      issueCount: 0,
      changedRelationGraphCount: 0,
      issues: []
    });
    assert.deepEqual(platformStorageKernelDatabaseRelationGraphDriftAudit({
      catalog: storageDatabaseCatalog,
      expectedRelationGraphBaseline: staleRelationGraphBaseline
    }), {
      status: "partial",
      baselineId: staleRelationGraphBaseline.id,
      baselineDigest: "stale-relation-graph-digest",
      expectedRelationEdgeCount: storageCatalog.database.relationEdgeCount - 1,
      actualRelationEdgeCount: storageCatalog.database.relationEdgeCount,
      expectedCycleCount: 0,
      actualCycleCount: 0,
      issueCount: 1,
      changedRelationGraphCount: 1,
      issues: [{
        issueType: "changed_relation_graph",
        expectedDigest: "stale-relation-graph-digest",
        actualDigest: storageCatalog.database.relationGraphBaseline.relationGraphDigest,
        expectedRelationEdgeCount: storageCatalog.database.relationEdgeCount - 1,
        actualRelationEdgeCount: storageCatalog.database.relationEdgeCount,
        expectedCycleCount: 0,
        actualCycleCount: 0
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseOutgoingRelationEdges({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
    }).map((edge) => edge.id), [
      `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId.edge`
    ]);
    assert.deepEqual(platformStorageKernelDatabaseIncomingRelationEdges({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    }).map((edge) => edge.id), [
      `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId.edge`
    ]);
    assert.deepEqual(platformStorageKernelDatabaseTableDependencyOrder({
      catalog: storageDatabaseCatalog
    }), storageCatalog.database.tableDependencyOrder);
    assert.deepEqual(platformStorageKernelDatabaseTableDependencyCycleTableIds({
      catalog: storageDatabaseCatalog
    }), []);
    assert.deepEqual(platformStorageKernelDatabaseUpstreamDependencyTableIds({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
    }), [
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    ]);
    assert.deepEqual(platformStorageKernelDatabaseDownstreamDependencyTableIds({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    }), [
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
    ]);
    assert.equal(
      storageCatalog.database.tableDependencyIndex[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID] <
        storageCatalog.database.tableDependencyIndex[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID],
      true
    );
    assert.deepEqual(platformStorageKernelDatabaseOutgoingRelationEdges({
      catalog: storageDatabaseCatalog,
      tableId: "platform_storage_kernel.primitive.schema_governance"
    }), []);
    assert.deepEqual(platformStorageKernelDatabaseSchemas({
      catalog: storageDatabaseCatalog
    }).map((schema) => schema.id), storageCatalog.database.schemaIds);
    assert.deepEqual(platformStorageKernelDatabaseTableSchemaEntry({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    }), storageCatalog.database.tableIndex[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID]?.schema);
    assert.deepEqual(platformStorageKernelDatabaseSchema({
      catalog: storageDatabaseCatalog,
      schemaId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`
    }), storageCatalog.database.schemaCatalog[`${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`]);
    assert.deepEqual(storageSchemaBaseline, storageCatalog.schemaBaseline);
    assert.deepEqual(storageGovernanceBaseline, {
      id: "platform_storage_kernel.database.governance_baseline",
      kind: "platform_storage_kernel_database_governance_baseline",
      databaseId: "platform_storage_kernel.database",
      databaseVersion: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
      schemaBaselineId: "platform_storage_kernel.database.schema_baseline",
      schemaDigest: storageSchemaBaseline.schemaDigest,
      relationGraphBaselineId: "platform_storage_kernel.database.relation_graph_baseline",
      relationGraphDigest: storageCatalog.database.relationGraphBaseline.relationGraphDigest,
      constraintIntegrityStatus: "ready",
      constraintIntegrityIssueCount: 0,
      dependencyCycleCount: 0,
      governanceDigest: [
        storageSchemaBaseline.schemaDigest,
        storageCatalog.database.relationGraphBaseline.relationGraphDigest,
        "ready",
        0,
        0
      ].join("||")
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernanceBaselineDriftAudit({
      catalog: storageDatabaseCatalog
    }), {
      status: "ready",
      expectedGovernanceDigest: storageGovernanceBaseline.governanceDigest,
      actualGovernanceDigest: storageGovernanceBaseline.governanceDigest,
      issueCount: 0,
      changedGovernanceCount: 0,
      issues: []
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionGate({
      catalog: storageDatabaseCatalog
    }), {
      status: "ready",
      decision: "promote",
      governanceStatus: "ready",
      governanceIssueCount: 0,
      baselineDriftStatus: "ready",
      baselineDriftIssueCount: 0,
      blockerCount: 0,
      blockers: []
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionManifest({
      catalog: storageDatabaseCatalog
    }), {
      id: "platform_storage_kernel.database.governance_promotion_manifest",
      kind: "platform_storage_kernel_database_governance_promotion_manifest",
      databaseId: "platform_storage_kernel.database",
      databaseVersion: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
      governanceBaselineId: "platform_storage_kernel.database.governance_baseline",
      governanceDigest: storageGovernanceBaseline.governanceDigest,
      status: "ready",
      decision: "promote",
      blockerCount: 0,
      blockers: [],
      promotionDigest: [
        storageGovernanceBaseline.governanceDigest,
        "promote",
        0,
        0,
        0
      ].join("||")
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerEntry({
      catalog: storageDatabaseCatalog,
      sequence: 7
    }), {
      id: "platform_storage_kernel.database.governance_promotion_manifest.ledger.7",
      kind: "platform_storage_kernel_database_governance_promotion_ledger_entry",
      sequence: 7,
      manifestId: "platform_storage_kernel.database.governance_promotion_manifest",
      databaseId: "platform_storage_kernel.database",
      databaseVersion: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
      governanceBaselineId: "platform_storage_kernel.database.governance_baseline",
      governanceDigest: storageGovernanceBaseline.governanceDigest,
      promotionDigest: [
        storageGovernanceBaseline.governanceDigest,
        "promote",
        0,
        0,
        0
      ].join("||"),
      status: "ready",
      decision: "promote",
      blockerCount: 0,
      blockers: [],
      ledgerDigest: [
        7,
        [
          storageGovernanceBaseline.governanceDigest,
          "promote",
          0,
          0,
          0
        ].join("||"),
        "promote",
        0
      ].join("||"),
      chainDigest: [
        "root",
        [
          7,
          [
            storageGovernanceBaseline.governanceDigest,
            "promote",
            0,
            0,
            0
          ].join("||"),
          "promote",
          0
        ].join("||")
      ].join("||")
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernanceBaselineDriftAudit({
      catalog: storageDatabaseCatalog,
      expectedGovernanceBaseline: staleGovernanceBaseline
    }), {
      status: "partial",
      baselineId: "platform_storage_kernel.database.governance_baseline",
      baselineDigest: "stale-governance-digest",
      expectedGovernanceDigest: "stale-governance-digest",
      actualGovernanceDigest: storageGovernanceBaseline.governanceDigest,
      issueCount: 1,
      changedGovernanceCount: 1,
      issues: [{
        issueType: "changed_governance",
        expectedDigest: "stale-governance-digest",
        actualDigest: storageGovernanceBaseline.governanceDigest,
        expectedSchemaDigest: storageGovernanceBaseline.schemaDigest,
        actualSchemaDigest: storageGovernanceBaseline.schemaDigest,
        expectedRelationGraphDigest: storageGovernanceBaseline.relationGraphDigest,
        actualRelationGraphDigest: storageGovernanceBaseline.relationGraphDigest,
        expectedConstraintIntegrityIssueCount: 0,
        actualConstraintIntegrityIssueCount: 0,
        expectedDependencyCycleCount: 1,
        actualDependencyCycleCount: 0
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionGate({
      catalog: storageDatabaseCatalog,
      expectedGovernanceBaseline: staleGovernanceBaseline
    }), {
      status: "partial",
      decision: "block",
      governanceStatus: "ready",
      governanceIssueCount: 0,
      baselineDriftStatus: "partial",
      baselineDriftIssueCount: 1,
      blockerCount: 1,
      blockers: [{
        blockerType: "governance_baseline_drift",
        issueCount: 1
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionManifest({
      catalog: storageDatabaseCatalog,
      expectedGovernanceBaseline: staleGovernanceBaseline
    }), {
      id: "platform_storage_kernel.database.governance_promotion_manifest",
      kind: "platform_storage_kernel_database_governance_promotion_manifest",
      databaseId: "platform_storage_kernel.database",
      databaseVersion: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
      governanceBaselineId: "platform_storage_kernel.database.governance_baseline",
      governanceDigest: storageGovernanceBaseline.governanceDigest,
      status: "partial",
      decision: "block",
      blockerCount: 1,
      blockers: [{
        blockerType: "governance_baseline_drift",
        issueCount: 1
      }],
      promotionDigest: [
        storageGovernanceBaseline.governanceDigest,
        "block",
        0,
        1,
        1,
        "governance_baseline_drift:1"
      ].join("||")
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerEntry({
      catalog: storageDatabaseCatalog,
      expectedGovernanceBaseline: staleGovernanceBaseline,
      previousLedgerDigest: "previous-ledger-digest"
    }), {
      id: "platform_storage_kernel.database.governance_promotion_manifest.ledger.0",
      kind: "platform_storage_kernel_database_governance_promotion_ledger_entry",
      sequence: 0,
      manifestId: "platform_storage_kernel.database.governance_promotion_manifest",
      databaseId: "platform_storage_kernel.database",
      databaseVersion: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
      governanceBaselineId: "platform_storage_kernel.database.governance_baseline",
      governanceDigest: storageGovernanceBaseline.governanceDigest,
      promotionDigest: [
        storageGovernanceBaseline.governanceDigest,
        "block",
        0,
        1,
        1,
        "governance_baseline_drift:1"
      ].join("||"),
      previousLedgerDigest: "previous-ledger-digest",
      status: "partial",
      decision: "block",
      blockerCount: 1,
      blockers: [{
        blockerType: "governance_baseline_drift",
        issueCount: 1
      }],
      ledgerDigest: [
        0,
        [
          storageGovernanceBaseline.governanceDigest,
          "block",
          0,
          1,
          1,
          "governance_baseline_drift:1"
        ].join("||"),
        "block",
        1,
        "governance_baseline_drift:1"
      ].join("||"),
      chainDigest: [
        "previous-ledger-digest",
        [
          0,
          [
            storageGovernanceBaseline.governanceDigest,
            "block",
            0,
            1,
            1,
            "governance_baseline_drift:1"
          ].join("||"),
          "block",
          1,
          "governance_baseline_drift:1"
        ].join("||")
      ].join("||")
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerChainAudit({
      entries: [rootPromotionLedgerEntry, nextPromotionLedgerEntry]
    }), {
      status: "ready",
      entryCount: 2,
      issueCount: 0,
      nonContiguousSequenceCount: 0,
      brokenPreviousDigestCount: 0,
      brokenChainDigestCount: 0,
      issues: []
    });
    assert.deepEqual(promotionLedgerCheckpoint, {
      id: "platform_storage_kernel.database.governance_promotion_ledger_checkpoint",
      kind: "platform_storage_kernel_database_governance_promotion_ledger_checkpoint",
      status: "ready",
      entryCount: 2,
      issueCount: 0,
      headEntryId: "platform_storage_kernel.database.governance_promotion_manifest.ledger.1",
      headSequence: 1,
      headLedgerDigest: nextPromotionLedgerEntry.ledgerDigest,
      headChainDigest: nextPromotionLedgerEntry.chainDigest,
      checkpointDigest: [
        2,
        "ready",
        0,
        "platform_storage_kernel.database.governance_promotion_manifest.ledger.1",
        nextPromotionLedgerEntry.chainDigest
      ].join("||")
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit({
      entries: [rootPromotionLedgerEntry, nextPromotionLedgerEntry]
    }), {
      status: "ready",
      expectedCheckpointDigest: promotionLedgerCheckpoint.checkpointDigest,
      actualCheckpointDigest: promotionLedgerCheckpoint.checkpointDigest,
      issueCount: 0,
      changedCheckpointCount: 0,
      issues: []
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate({
      entries: [rootPromotionLedgerEntry, nextPromotionLedgerEntry]
    }), {
      status: "ready",
      decision: "accept",
      chainAuditStatus: "ready",
      chainAuditIssueCount: 0,
      checkpointDriftStatus: "ready",
      checkpointDriftIssueCount: 0,
      blockerCount: 0,
      blockers: []
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit({
      entries: [rootPromotionLedgerEntry, nextPromotionLedgerEntry],
      expectedCheckpoint: stalePromotionLedgerCheckpoint
    }), {
      status: "partial",
      checkpointId: "platform_storage_kernel.database.governance_promotion_ledger_checkpoint",
      checkpointDigest: "stale-checkpoint-digest",
      expectedCheckpointDigest: "stale-checkpoint-digest",
      actualCheckpointDigest: promotionLedgerCheckpoint.checkpointDigest,
      issueCount: 1,
      changedCheckpointCount: 1,
      issues: [{
        issueType: "changed_checkpoint",
        expectedDigest: "stale-checkpoint-digest",
        actualDigest: promotionLedgerCheckpoint.checkpointDigest,
        expectedEntryCount: 1,
        actualEntryCount: 2,
        expectedIssueCount: 1,
        actualIssueCount: 0,
        expectedHeadChainDigest: "stale-head-chain-digest",
        actualHeadChainDigest: nextPromotionLedgerEntry.chainDigest
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate({
      entries: [rootPromotionLedgerEntry, nextPromotionLedgerEntry],
      expectedCheckpoint: stalePromotionLedgerCheckpoint
    }), {
      status: "partial",
      decision: "block",
      chainAuditStatus: "ready",
      chainAuditIssueCount: 0,
      checkpointDriftStatus: "partial",
      checkpointDriftIssueCount: 1,
      blockerCount: 1,
      blockers: [{
        blockerType: "checkpoint_drift",
        issueCount: 1
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerChainAudit({
      entries: [rootPromotionLedgerEntry, brokenPromotionLedgerEntry]
    }), {
      status: "partial",
      entryCount: 2,
      issueCount: 2,
      nonContiguousSequenceCount: 0,
      brokenPreviousDigestCount: 1,
      brokenChainDigestCount: 1,
      issues: [{
        issueType: "broken_previous_digest",
        entryId: "platform_storage_kernel.database.governance_promotion_manifest.ledger.1",
        expectedPreviousLedgerDigest: rootPromotionLedgerEntry.ledgerDigest,
        actualPreviousLedgerDigest: "wrong-previous-digest"
      }, {
        issueType: "broken_chain_digest",
        entryId: "platform_storage_kernel.database.governance_promotion_manifest.ledger.1",
        expectedChainDigest: [
          rootPromotionLedgerEntry.ledgerDigest,
          nextPromotionLedgerEntry.ledgerDigest
        ].join("||"),
        actualChainDigest: "wrong-chain-digest"
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint({
      entries: [rootPromotionLedgerEntry, brokenPromotionLedgerEntry]
    }), {
      id: "platform_storage_kernel.database.governance_promotion_ledger_checkpoint",
      kind: "platform_storage_kernel_database_governance_promotion_ledger_checkpoint",
      status: "partial",
      entryCount: 2,
      issueCount: 2,
      headEntryId: "platform_storage_kernel.database.governance_promotion_manifest.ledger.1",
      headSequence: 1,
      headLedgerDigest: nextPromotionLedgerEntry.ledgerDigest,
      headChainDigest: "wrong-chain-digest",
      checkpointDigest: [
        2,
        "partial",
        2,
        "platform_storage_kernel.database.governance_promotion_manifest.ledger.1",
        "wrong-chain-digest"
      ].join("||")
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate({
      entries: [rootPromotionLedgerEntry, brokenPromotionLedgerEntry]
    }), {
      status: "partial",
      decision: "block",
      chainAuditStatus: "partial",
      chainAuditIssueCount: 2,
      checkpointDriftStatus: "ready",
      checkpointDriftIssueCount: 0,
      blockerCount: 1,
      blockers: [{
        blockerType: "ledger_chain_issue",
        issueCount: 2
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseSchemaDriftAudit({
      catalog: storageDatabaseCatalog
    }), {
      status: "ready",
      expectedSchemaCount: storageCatalog.database.schemaCount,
      actualSchemaCount: storageCatalog.database.schemaCount,
      issueCount: 0,
      missingSchemaCount: 0,
      unexpectedSchemaCount: 0,
      changedSchemaCount: 0,
      issues: []
    });
    assert.deepEqual(platformStorageKernelDatabaseGovernanceAudit({
      catalog: storageDatabaseCatalog
    }), {
      status: "ready",
      constraintIntegrityStatus: "ready",
      schemaDriftStatus: "ready",
      relationGraphDriftStatus: "ready",
      dependencyCycleCount: 0,
      issueCount: 0,
      constraintIntegrityIssueCount: 0,
      schemaDriftIssueCount: 0,
      relationGraphDriftIssueCount: 0,
      dependencyCycleIssueCount: 0,
      issues: []
    });
    assert.deepEqual(platformStorageKernelDatabaseSchemaDriftAudit({
      catalog: storageDatabaseCatalog,
      expectedSchemaBaseline: staleStorageSchemaBaseline
    }), {
      status: "partial",
      baselineId: "platform_storage_kernel.database.schema_baseline",
      baselineDigest: "stale-storage-schema-baseline",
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
    assert.deepEqual(platformStorageKernelDatabaseGovernanceAudit({
      catalog: storageDatabaseCatalog,
      expectedSchemaBaseline: staleStorageSchemaBaseline,
      expectedRelationGraphBaseline: staleRelationGraphBaseline
    }), {
      status: "partial",
      constraintIntegrityStatus: "ready",
      schemaDriftStatus: "partial",
      relationGraphDriftStatus: "partial",
      dependencyCycleCount: 0,
      issueCount: storageCatalog.database.schemaCount + 2,
      constraintIntegrityIssueCount: 0,
      schemaDriftIssueCount: storageCatalog.database.schemaCount + 1,
      relationGraphDriftIssueCount: 1,
      dependencyCycleIssueCount: 0,
      issues: [{
        issueType: "schema_drift",
        issueCount: storageCatalog.database.schemaCount + 1
      }, {
        issueType: "relation_graph_drift",
        issueCount: 1
      }]
    });
  });
});
