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
  it("derives public kernel catalogs from the kernel facades (3)", () => {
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

    assert.deepEqual(platformStorageKernelDatabaseGovernancePromotionGate({
      catalog: storageDatabaseCatalog,
      expectedSchemaBaseline: staleStorageSchemaBaseline,
      expectedRelationGraphBaseline: staleRelationGraphBaseline
    }), {
      status: "partial",
      decision: "block",
      governanceStatus: "partial",
      governanceIssueCount: storageCatalog.database.schemaCount + 2,
      baselineDriftStatus: "ready",
      baselineDriftIssueCount: 0,
      blockerCount: 1,
      blockers: [{
        blockerType: "governance_audit_issue",
        issueCount: storageCatalog.database.schemaCount + 2
      }]
    });
    assert.deepEqual(platformStorageKernelDatabaseSchemaDriftAudit({
      catalog: storageDatabaseCatalog,
      expectedSchemas: [{
        schemaId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`,
        schemaDigest: "stale-provider-relations-schema"
      }, {
        schemaId: "platform_storage_kernel.missing_table.schema" as never,
        schemaDigest: "missing-table-schema"
      }]
    }), {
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
    assert.deepEqual(platformStorageKernelDatabaseConstraints({
      catalog: storageDatabaseCatalog
    }).map((constraint) => [constraint.id, constraint.kind, constraint.columnIds]), storageCatalog.database.constraintIds.map((constraintId) => {
      const constraint = storageCatalog.database.constraintIndex[constraintId];
      return [constraint.id, constraint.kind, constraint.columnIds];
    }));
    assert.deepEqual(platformStorageKernelDatabaseConstraintIntegrityAudit({
      catalog: storageDatabaseCatalog
    }), storageCatalog.database.constraintIntegrity);
    assert.deepEqual(platformStorageKernelDatabaseConstraint({
      catalog: storageDatabaseCatalog,
      constraintId: "platform_storage_kernel.primitive.schema_governance.primary_key"
    }), {
      id: "platform_storage_kernel.primitive.schema_governance.primary_key",
      tableId: "platform_storage_kernel.primitive.schema_governance",
      kind: "primary_key",
      columnIds: ["recordId"],
      status: "ready"
    });
    assert.deepEqual(platformStorageKernelDatabaseConstraint({
      catalog: storageDatabaseCatalog,
      constraintId: "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId"
    }), {
      id: "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId",
      tableId: "platform_storage_kernel.provider_primitive_relation_index",
      kind: "foreign_key",
      columnIds: ["relationId"],
      referencedTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      referencedColumnIds: ["id"],
      status: "ready"
    });
    assert.deepEqual(platformStorageKernelDatabaseTableColumns({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    }).map((column) => [column.id, column.type, column.required, column.ordinal]), [
      ["id", "string", true, 0],
      ["member", "enum", true, 1],
      ["provider", "enum", true, 2],
      ["primitive", "enum", true, 3]
    ]);
    assert.deepEqual(platformStorageKernelDatabaseTableColumn({
      catalog: storageDatabaseCatalog,
      tableId: "platform_storage_kernel.primitive.schema_governance",
      columnId: "payload"
    }), {
      tableId: "platform_storage_kernel.primitive.schema_governance",
      id: "payload",
      type: "json",
      required: true,
      ordinal: 3
    });
    assert.equal(platformStorageKernelDatabaseTable({
      catalog: storageDatabaseCatalog,
      tableId: "platform_storage_kernel.primitive.schema_governance"
    })?.tableKind, "primitive");
    assert.equal(invalidRelationStorageCatalog.status, "partial");
    assert.deepEqual(invalidRelationStorageCatalog.relationIntegrity, {
      status: "invalid",
      relationRowCount: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length,
      relationIndexCount: Object.keys(PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex).length,
      relationIssueCount: 1,
      duplicateIdCount: 1,
      idMismatchCount: 0,
      missingIndexedIdCount: 0,
      orphanReferenceCount: 0
    });
    assert.deepEqual(invalidRelationStorageCatalog.systemTables.map((table) => ({
      id: table.id,
      rowCount: table.rowCount,
      status: table.status
    })), [{
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      rowCount: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length,
      status: "partial"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      rowCount: Object.keys(PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex).length,
      status: "partial"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
      rowCount: 1,
      status: "partial"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      rowCount: 0,
      status: "ready"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
      rowCount: 0,
      status: "ready"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
      rowCount: 0,
      status: "ready"
    }]);
    assert.equal(storageCatalog.readyCapabilityCount, 11);
    assert.equal(storageCatalog.partialCapabilityCount, 0);
    assert.deepEqual(storageCatalog.contract, {
      kind: "platform_storage_kernel_contract",
      version: PLATFORM_STORAGE_KERNEL_VERSION,
      primitiveCount: PLATFORM_STORAGE_KERNEL_CONTRACT.owns.length,
      providerCount: PLATFORM_STORAGE_KERNEL_CONTRACT.providers.length,
      memberCount: 2,
      primitives: PLATFORM_STORAGE_KERNEL_CONTRACT.owns,
      providers: PLATFORM_STORAGE_KERNEL_CONTRACT.providers,
      primitiveOwnership: PLATFORM_STORAGE_KERNEL_CONTRACT.owns.map((primitive) => ({
        primitive,
        memberCount: PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].memberCount,
        members: PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].members
      })),
      providerOwnership: [
        ...PLATFORM_DATASET_KERNEL_CONTRACT.providers.map((provider) => ({
          ...PLATFORM_STORAGE_KERNEL.providerIndex[provider]
        })),
        ...PLATFORM_MIRROR_KERNEL_CONTRACT.providers.map((provider) => ({
          ...PLATFORM_STORAGE_KERNEL.providerIndex[provider]
        }))
      ],
      members: [{
        ...PLATFORM_STORAGE_KERNEL.memberIndex.dataset
      }, {
        ...PLATFORM_STORAGE_KERNEL.memberIndex.mirror
      }]
    });
    assert.deepEqual(storageCatalog.coverage, {
      status: "ready",
      partialCatalogs: [],
      gaps: []
    });

    assert.deepEqual(storageCatalog.dataset, datasetCatalog);
    assert.equal(storageCatalog.version, datasetCatalog.version);
    assert.equal(datasetCatalog.kind, "platform_dataset_kernel_catalog");
    assert.equal(datasetCatalog.kernel, PLATFORM_DATASET_KERNEL);
    assert.equal(datasetCatalog.providerCount, PLATFORM_DATASET_KERNEL.providerRegistry.adapters.length);
    assert.equal(datasetCatalog.capabilityCount, Object.keys(PLATFORM_DATASET_KERNEL.capabilityIndex).length);
    assert.deepEqual(datasetCatalog.coverage, {
      status: "ready",
      missingProviders: [],
      extraProviders: [],
      uncoveredContractPrimitives: []
    });
    assert.deepEqual(
      datasetCatalog.capabilities.find((item) => item.capability === "active_view")?.providers,
      PLATFORM_DATASET_KERNEL.capabilityIndex.active_view
    );

    assert.deepEqual(storageCatalog.mirror, mirrorCatalog);
    assert.equal(storageCatalog.version, mirrorCatalog.version);
    assert.equal(mirrorCatalog.kind, "platform_mirror_kernel_catalog");
    assert.equal(mirrorCatalog.kernel, PLATFORM_MIRROR_KERNEL);
    assert.equal(mirrorCatalog.providerCount, PLATFORM_MIRROR_KERNEL.providerRegistry.adapters.length);
    assert.equal(mirrorCatalog.capabilityCount, Object.keys(PLATFORM_MIRROR_KERNEL.capabilityIndex).length);
    assert.deepEqual(mirrorCatalog.coverage, {
      status: "ready",
      missingProviders: [],
      extraProviders: [],
      uncoveredContractPrimitives: []
    });
    assert.deepEqual(
      mirrorCatalog.capabilities.find((item) => item.capability === "governance_snapshot")?.providers,
      PLATFORM_MIRROR_KERNEL.capabilityIndex.governance_snapshot
    );
    assert.equal(storageCatalog.providerCount, datasetCatalog.providerCount + mirrorCatalog.providerCount);
    assert.equal(storageCatalog.capabilityCount, datasetCatalog.capabilityCount + mirrorCatalog.capabilityCount);
    assert.deepEqual(storageCatalog.catalogs, [{
      id: "platform_storage_kernel_catalog.dataset",
      catalog: "dataset",
      kind: datasetCatalog.kind,
      version: datasetCatalog.version,
      status: "ready",
      providerCount: datasetCatalog.providerCount,
      capabilityCount: datasetCatalog.capabilityCount
    }, {
      id: "platform_storage_kernel_catalog.mirror",
      catalog: "mirror",
      kind: mirrorCatalog.kind,
      version: mirrorCatalog.version,
      status: "ready",
      providerCount: mirrorCatalog.providerCount,
      capabilityCount: mirrorCatalog.capabilityCount
    }]);
    assert.deepEqual(storageCatalog.capabilities, [{
      id: "platform_storage_kernel_catalog",
      scope: "platform",
      status: "ready",
      providerCount: storageCatalog.providerCount,
      capabilityCount: storageCatalog.capabilityCount
    }, {
      id: "platform_storage_kernel_catalog.dataset",
      scope: "catalog",
      catalog: "dataset",
      status: "ready",
      providerCount: datasetCatalog.providerCount,
      capabilityCount: datasetCatalog.capabilityCount
    }, {
      id: "platform_storage_kernel_catalog.mirror",
      scope: "catalog",
      catalog: "mirror",
      status: "ready",
      providerCount: mirrorCatalog.providerCount,
      capabilityCount: mirrorCatalog.capabilityCount
    }, ...PLATFORM_STORAGE_KERNEL_CONTRACT.owns.map((capability) => ({
      id: `platform_storage_kernel_catalog.primitive.${capability}` as const,
      scope: "primitive" as const,
      capability: PLATFORM_STORAGE_KERNEL.primitiveIndex[capability].capability,
      memberCount: PLATFORM_STORAGE_KERNEL.primitiveIndex[capability].memberCount,
      members: PLATFORM_STORAGE_KERNEL.primitiveIndex[capability].members,
      status: "ready" as const,
      providerCount: PLATFORM_STORAGE_KERNEL.primitiveIndex[capability].providerCount,
      capabilityCount: 1,
      providers: PLATFORM_STORAGE_KERNEL.primitiveIndex[capability].providers,
      missingProviders: []
    }))]);

    assert.equal(Object.hasOwn(storageCatalogReadModel, "kernel"), false);
    assert.equal(storageCatalogReadModel.id, storageCatalog.id);
    assert.equal(storageCatalogReadModel.kind, storageCatalog.kind);
  });
});
