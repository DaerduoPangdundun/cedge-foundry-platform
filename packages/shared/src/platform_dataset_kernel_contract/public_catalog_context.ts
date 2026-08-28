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
  platformStorageKernelDatabaseReadResult,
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

export function platformKernelPublicCatalogContext() {
  const storageCatalog = platformStorageKernelCatalog();
  const storageDatabaseTableInputs = [
    ...storageCatalog.systemTables,
    ...storageCatalog.primitiveTables
  ];
  const storageDatabaseConstraintExpectations = storageDatabaseTableInputs.flatMap((table) =>
    Object.values(storageKernelDatabaseConstraintIndex(table.id, table.primaryKey, table.columns))
  );
  const storageDatabaseIndexExpectations = storageDatabaseTableInputs.flatMap((table) =>
    Object.values(storageKernelDatabaseIndexCatalog(table.id, table.primaryKey, table.columns))
  );
  const storageDatabaseSchemaExpectations = storageDatabaseTableInputs.map((table) =>
    storageKernelDatabaseTableSchemaEntry(table.id, table.kind === "platform_storage_kernel_system_table" ? "system" : "primitive", table.primaryKey, table.columns, table.status)
  );
  const storageDatabaseReferencedByConstraintIndex = storageKernelDatabaseReferencedByConstraintIndex(
    storageDatabaseConstraintExpectations
  );
  const storageDatabaseRelationEdgeExpectations = storageKernelDatabaseRelationEdges(
    storageDatabaseConstraintExpectations
  );
  const storageDatabaseTableIds = [
    ...storageCatalog.systemTables.map((table) => table.id),
    ...storageCatalog.primitiveTables.map((table) => table.id)
  ];
  const storageDatabaseTableDependencyOrder = storageKernelDatabaseTableDependencyOrder(
    storageDatabaseTableIds,
    storageDatabaseRelationEdgeExpectations
  );
  const storageDatabaseTableDependencyCycleTableIds = storageKernelDatabaseTableDependencyCycleTableIds(
    storageDatabaseTableIds,
    storageDatabaseRelationEdgeExpectations
  );
  const storageDatabaseUpstreamTableDependencyIndex = storageKernelDatabaseTableDependencyLineageIndex(
    storageDatabaseTableIds,
    storageDatabaseRelationEdgeExpectations,
    "upstream"
  );
  const storageDatabaseDownstreamTableDependencyIndex = storageKernelDatabaseTableDependencyLineageIndex(
    storageDatabaseTableIds,
    storageDatabaseRelationEdgeExpectations,
    "downstream"
  );
  const storageDatabaseUpstreamDependencyDigest = storageKernelDatabaseTableDependencyIndexDigest(
    storageDatabaseUpstreamTableDependencyIndex
  );
  const storageDatabaseDownstreamDependencyDigest = storageKernelDatabaseTableDependencyIndexDigest(
    storageDatabaseDownstreamTableDependencyIndex
  );
  const storageDatabaseRelationGraphDigest = storageKernelDatabaseRelationGraphDigest({
    relationEdges: storageDatabaseRelationEdgeExpectations,
    tableDependencyOrder: storageDatabaseTableDependencyOrder,
    tableDependencyCycleTableIds: storageDatabaseTableDependencyCycleTableIds,
    upstreamDependencyDigest: storageDatabaseUpstreamDependencyDigest,
    downstreamDependencyDigest: storageDatabaseDownstreamDependencyDigest
  });
  const storageDatabaseOutgoingRelationEdgeIndex = storageKernelDatabaseRelationEdgeTableIndex(
    storageDatabaseRelationEdgeExpectations,
    "source"
  );
  const storageDatabaseIncomingRelationEdgeIndex = storageKernelDatabaseRelationEdgeTableIndex(
    storageDatabaseRelationEdgeExpectations,
    "target"
  );
  const storageDatabaseCatalog = platformStorageKernelCatalogReadModel();
  const staleRelationGraphBaseline = {
    ...storageCatalog.database.relationGraphBaseline,
    relationEdgeCount: storageCatalog.database.relationEdgeCount - 1,
    relationGraphDigest: "stale-relation-graph-digest"
  };
  const storageSchemaBaseline = platformStorageKernelDatabaseSchemaBaseline({
    catalog: storageDatabaseCatalog
  });
  const storageGovernanceBaseline = platformStorageKernelDatabaseGovernanceBaseline({
    catalog: storageDatabaseCatalog
  });
  const staleGovernanceBaseline = {
    ...storageGovernanceBaseline,
    governanceDigest: "stale-governance-digest",
    dependencyCycleCount: 1
  };
  const rootPromotionLedgerEntry = platformStorageKernelDatabaseGovernancePromotionLedgerEntry({
    catalog: storageDatabaseCatalog
  });
  const nextPromotionLedgerEntry = platformStorageKernelDatabaseGovernancePromotionLedgerEntry({
    catalog: storageDatabaseCatalog,
    sequence: 1,
    previousLedgerDigest: rootPromotionLedgerEntry.ledgerDigest
  });
  const promotionLedgerCheckpoint = platformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint({
    entries: [rootPromotionLedgerEntry, nextPromotionLedgerEntry]
  });
  const stalePromotionLedgerCheckpoint = {
    ...promotionLedgerCheckpoint,
    entryCount: 1,
    issueCount: 1,
    headChainDigest: "stale-head-chain-digest",
    checkpointDigest: "stale-checkpoint-digest"
  };
  const brokenPromotionLedgerEntry = {
    ...nextPromotionLedgerEntry,
    previousLedgerDigest: "wrong-previous-digest",
    chainDigest: "wrong-chain-digest"
  };
  const staleStorageSchemaBaseline = {
    ...storageSchemaBaseline,
    schemaCount: 2,
    schemaIds: [
      `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`,
      "platform_storage_kernel.missing_table.schema" as never
    ] as typeof storageSchemaBaseline.schemaIds,
    schemaDigest: "stale-storage-schema-baseline",
    schemas: [{
      schemaId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`,
      schemaDigest: "stale-provider-relations-schema"
    }, {
      schemaId: "platform_storage_kernel.missing_table.schema" as never,
      schemaDigest: "missing-table-schema"
    }] as typeof storageSchemaBaseline.schemas
  };
  const invalidRelationStorageCatalog = platformStorageKernelCatalog({
    kernel: {
      ...PLATFORM_STORAGE_KERNEL,
      providerPrimitiveRelationIntegrity: {
        status: "invalid",
        duplicateIds: ["dataset.project_resource_files.active_view"],
        idMismatches: [],
        missingIndexedIds: [],
        orphanMembers: [],
        orphanProviders: [],
        orphanPrimitives: []
      }
    }
  });
  const datasetCatalog = platformDatasetKernelCatalog();
  const mirrorCatalog = platformMirrorKernelCatalog();
  const storageCatalogReadModel = platformStorageKernelCatalogReadModel();
  const driftedStorageCatalog = platformStorageKernelCatalog({
    expectedDatabaseSchemas: [{
      schemaId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`,
      schemaDigest: "stale-provider-relations-schema"
    }, {
      schemaId: "platform_storage_kernel.missing_table.schema" as never,
      schemaDigest: "missing-table-schema"
    }]
  });
  const baselineDriftedStorageCatalog = platformStorageKernelCatalog({
    expectedDatabaseSchemaBaseline: staleStorageSchemaBaseline
  });
  const partialStorageCatalog = platformStorageKernelCatalog({
    dataset: {
      ...datasetCatalog,
      coverage: {
        ...datasetCatalog.coverage,
        status: "partial",
        missingProviders: ["project_resource_files"],
        uncoveredContractPrimitives: ["dataset_transaction"]
      }
    },
    mirror: mirrorCatalog
  });
  const storageProviderRelationReadResult = platformStorageKernelDatabaseReadResult({
    catalog: storageDatabaseCatalog,
    tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
    columnIds: ["id", "member", "provider", "primitive"]
  });
  const partialStorageProviderRelationReadResult = platformStorageKernelDatabaseReadResult({
    catalog: partialStorageCatalog,
    tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
    columnIds: ["id", "member", "provider", "primitive"]
  });

  return {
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
    partialStorageCatalog,
    storageProviderRelationReadResult,
    partialStorageProviderRelationReadResult
  };
}
