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
describe("platform kernel public catalog storage database derivation", () => {
  it("derives the StorageKernel database read model from the public catalog", () => {
    const {
      storageCatalog,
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
      storageProviderRelationReadResult,
      partialStorageProviderRelationReadResult
    } = platformKernelPublicCatalogContext();

    assert.deepEqual(storageCatalog.database, {
      id: "platform_storage_kernel.database",
      kind: "platform_storage_kernel_database",
      version: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
      status: "ready",
      tableCount: storageCatalog.systemTableCount + storageCatalog.primitiveTableCount,
      systemTableCount: storageCatalog.systemTableCount,
      primitiveTableCount: storageCatalog.primitiveTableCount,
      tableIds: storageDatabaseTableIds,
      systemTableIds: storageCatalog.systemTables.map((table) => table.id),
      primitiveTableIds: storageCatalog.primitiveTables.map((table) => table.id),
      constraintCount: storageDatabaseConstraintExpectations.length,
      constraintIds: [
        ...storageCatalog.systemTables.flatMap((table) =>
          storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns)
        ),
        ...storageCatalog.primitiveTables.flatMap((table) =>
          storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns)
        )
      ],
      constraintIntegrity: {
        status: "ready",
        constraintCount: storageDatabaseConstraintExpectations.length,
        issueCount: 0,
        missingTableCount: 0,
        missingColumnCount: 0,
        missingReferencedTableCount: 0,
        missingReferencedColumnCount: 0,
        issues: []
      },
      indexCount: storageDatabaseIndexExpectations.length,
      indexIds: [
        ...storageCatalog.systemTables.flatMap((table) =>
          storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns)
        ),
        ...storageCatalog.primitiveTables.flatMap((table) =>
          storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns)
        )
      ],
      relationEdgeCount: storageDatabaseRelationEdgeExpectations.length,
      relationEdgeIds: storageDatabaseRelationEdgeExpectations.map((edge) => edge.id),
      relationGraphBaseline: {
        id: "platform_storage_kernel.database.relation_graph_baseline",
        kind: "platform_storage_kernel_database_relation_graph_baseline",
        databaseId: "platform_storage_kernel.database",
        databaseVersion: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
        relationEdgeCount: storageDatabaseRelationEdgeExpectations.length,
        relationEdgeIds: storageDatabaseRelationEdgeExpectations.map((edge) => edge.id),
        tableDependencyOrder: storageDatabaseTableDependencyOrder,
        tableDependencyCycleTableIds: storageDatabaseTableDependencyCycleTableIds,
        upstreamDependencyDigest: storageDatabaseUpstreamDependencyDigest,
        downstreamDependencyDigest: storageDatabaseDownstreamDependencyDigest,
        relationGraphDigest: storageDatabaseRelationGraphDigest
      },
      tableDependencyOrder: storageDatabaseTableDependencyOrder,
      tableDependencyIndex: Object.fromEntries(storageDatabaseTableDependencyOrder.map((tableId, index) => [
        tableId,
        index
      ])),
      tableDependencyCycleCount: storageDatabaseTableDependencyCycleTableIds.length,
      tableDependencyCycleTableIds: storageDatabaseTableDependencyCycleTableIds,
      upstreamTableDependencyIndex: storageDatabaseUpstreamTableDependencyIndex,
      downstreamTableDependencyIndex: storageDatabaseDownstreamTableDependencyIndex,
      schemaCount: storageDatabaseSchemaExpectations.length,
      schemaIds: storageDatabaseSchemaExpectations.map((schema) => schema.id),
      tableIndex: Object.fromEntries([
        ...storageCatalog.systemTables.map((table) => [
          table.id,
          {
            id: table.id,
            kind: "platform_storage_kernel_database_table",
            tableKind: "system",
            source: table.source,
            primaryKey: table.primaryKey,
            columnCount: table.columnCount,
            columnIds: table.columns.map((column) => column.id),
            columnIndex: storageKernelDatabaseColumnIndex(table.id, table.columns),
            constraintCount: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns).length,
            constraintIds: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns),
            constraintIndex: storageKernelDatabaseConstraintIndex(table.id, table.primaryKey, table.columns),
            referencedByConstraintIds: storageDatabaseReferencedByConstraintIndex[table.id] ?? [],
            outgoingRelationEdgeIds: storageDatabaseOutgoingRelationEdgeIndex[table.id] ?? [],
            incomingRelationEdgeIds: storageDatabaseIncomingRelationEdgeIndex[table.id] ?? [],
            indexCount: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns).length,
            indexIds: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns),
            indexCatalog: storageKernelDatabaseIndexCatalog(table.id, table.primaryKey, table.columns),
            schemaId: `${table.id}.schema`,
            schemaDigest: storageKernelDatabaseTableSchemaEntry(table.id, "system", table.primaryKey, table.columns, table.status).schemaDigest,
            schema: storageKernelDatabaseTableSchemaEntry(table.id, "system", table.primaryKey, table.columns, table.status),
            rowCount: table.rowCount,
            status: table.status
          }
        ] as const),
        ...storageCatalog.primitiveTables.map((table) => [
          table.id,
          {
            id: table.id,
            kind: "platform_storage_kernel_database_table",
            tableKind: "primitive",
            primitive: table.primitive,
            primaryKey: table.primaryKey,
            columnCount: table.columnCount,
            columnIds: table.columns.map((column) => column.id),
            columnIndex: storageKernelDatabaseColumnIndex(table.id, table.columns),
            constraintCount: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns).length,
            constraintIds: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns),
            constraintIndex: storageKernelDatabaseConstraintIndex(table.id, table.primaryKey, table.columns),
            referencedByConstraintIds: storageDatabaseReferencedByConstraintIndex[table.id] ?? [],
            outgoingRelationEdgeIds: storageDatabaseOutgoingRelationEdgeIndex[table.id] ?? [],
            incomingRelationEdgeIds: storageDatabaseIncomingRelationEdgeIndex[table.id] ?? [],
            indexCount: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns).length,
            indexIds: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns),
            indexCatalog: storageKernelDatabaseIndexCatalog(table.id, table.primaryKey, table.columns),
            schemaId: `${table.id}.schema`,
            schemaDigest: storageKernelDatabaseTableSchemaEntry(table.id, "primitive", table.primaryKey, table.columns, table.status).schemaDigest,
            schema: storageKernelDatabaseTableSchemaEntry(table.id, "primitive", table.primaryKey, table.columns, table.status),
            rowCount: 0,
            status: table.status
          }
        ] as const)
      ]),
      primaryKeyIndex: Object.fromEntries([
        ...storageCatalog.systemTables.map((table) => [table.id, table.primaryKey] as const),
        ...storageCatalog.primitiveTables.map((table) => [table.id, table.primaryKey] as const)
      ]),
      constraintIndex: Object.fromEntries([
        ...storageCatalog.systemTables.flatMap((table) =>
          Object.entries(storageKernelDatabaseConstraintIndex(table.id, table.primaryKey, table.columns))
        ),
        ...storageCatalog.primitiveTables.flatMap((table) =>
          Object.entries(storageKernelDatabaseConstraintIndex(table.id, table.primaryKey, table.columns))
        )
      ]),
      indexCatalog: Object.fromEntries([
        ...storageCatalog.systemTables.flatMap((table) =>
          Object.entries(storageKernelDatabaseIndexCatalog(table.id, table.primaryKey, table.columns))
        ),
        ...storageCatalog.primitiveTables.flatMap((table) =>
          Object.entries(storageKernelDatabaseIndexCatalog(table.id, table.primaryKey, table.columns))
        )
      ]),
      relationEdgeIndex: Object.fromEntries(storageDatabaseRelationEdgeExpectations.map((edge) => [edge.id, edge])),
      outgoingRelationEdgeIndex: storageDatabaseOutgoingRelationEdgeIndex,
      incomingRelationEdgeIndex: storageDatabaseIncomingRelationEdgeIndex,
      schemaCatalog: Object.fromEntries(storageDatabaseSchemaExpectations.map((schema) => [schema.id, schema])),
      referencedByConstraintIndex: storageDatabaseReferencedByConstraintIndex,
      tables: [
        ...storageCatalog.systemTables.map((table) => ({
          id: table.id,
          kind: "platform_storage_kernel_database_table",
          tableKind: "system",
          source: table.source,
          primaryKey: table.primaryKey,
          columnCount: table.columnCount,
          columnIds: table.columns.map((column) => column.id),
          columnIndex: storageKernelDatabaseColumnIndex(table.id, table.columns),
          constraintCount: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns).length,
          constraintIds: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns),
          constraintIndex: storageKernelDatabaseConstraintIndex(table.id, table.primaryKey, table.columns),
          referencedByConstraintIds: storageDatabaseReferencedByConstraintIndex[table.id] ?? [],
          outgoingRelationEdgeIds: storageDatabaseOutgoingRelationEdgeIndex[table.id] ?? [],
          incomingRelationEdgeIds: storageDatabaseIncomingRelationEdgeIndex[table.id] ?? [],
          indexCount: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns).length,
          indexIds: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns),
          indexCatalog: storageKernelDatabaseIndexCatalog(table.id, table.primaryKey, table.columns),
          schemaId: `${table.id}.schema`,
          schemaDigest: storageKernelDatabaseTableSchemaEntry(table.id, "system", table.primaryKey, table.columns, table.status).schemaDigest,
          schema: storageKernelDatabaseTableSchemaEntry(table.id, "system", table.primaryKey, table.columns, table.status),
          rowCount: table.rowCount,
          status: table.status
        })),
        ...storageCatalog.primitiveTables.map((table) => ({
          id: table.id,
          kind: "platform_storage_kernel_database_table",
          tableKind: "primitive",
          primitive: table.primitive,
          primaryKey: table.primaryKey,
          columnCount: table.columnCount,
          columnIds: table.columns.map((column) => column.id),
          columnIndex: storageKernelDatabaseColumnIndex(table.id, table.columns),
          constraintCount: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns).length,
          constraintIds: storageKernelDatabaseConstraintIds(table.id, table.primaryKey, table.columns),
          constraintIndex: storageKernelDatabaseConstraintIndex(table.id, table.primaryKey, table.columns),
          referencedByConstraintIds: storageDatabaseReferencedByConstraintIndex[table.id] ?? [],
          outgoingRelationEdgeIds: storageDatabaseOutgoingRelationEdgeIndex[table.id] ?? [],
          incomingRelationEdgeIds: storageDatabaseIncomingRelationEdgeIndex[table.id] ?? [],
          indexCount: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns).length,
          indexIds: storageKernelDatabaseIndexIds(table.id, table.primaryKey, table.columns),
          indexCatalog: storageKernelDatabaseIndexCatalog(table.id, table.primaryKey, table.columns),
          schemaId: `${table.id}.schema`,
          schemaDigest: storageKernelDatabaseTableSchemaEntry(table.id, "primitive", table.primaryKey, table.columns, table.status).schemaDigest,
          schema: storageKernelDatabaseTableSchemaEntry(table.id, "primitive", table.primaryKey, table.columns, table.status),
          rowCount: 0,
          status: table.status
        }))
      ]
    });
    const firstProviderRelation = [...PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations]
      .sort((left, right) => left.id.localeCompare(right.id))[0];

    assert.equal(storageProviderRelationReadResult.kind, "platform_storage_kernel_database_read_result");
    assert.equal(storageProviderRelationReadResult.decision, "allow");
    assert.equal(storageProviderRelationReadResult.plan.decision, "allow");
    assert.equal(storageProviderRelationReadResult.readContract.status, "serve_current_view");
    assert.deepEqual(storageProviderRelationReadResult.readContract.issueTypes, []);
    assertPublicStorageReadContractDigestClosure(storageProviderRelationReadResult);
    assert.ok(storageProviderRelationReadResult.resultDigest.includes(storageProviderRelationReadResult.plan.contract.digest));
    assert.equal(storageProviderRelationReadResult.tableId, PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID);
    assert.deepEqual(storageProviderRelationReadResult.readableColumnIds, ["id", "member", "provider", "primitive"]);
    assert.equal(storageProviderRelationReadResult.recordCount, PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length);
    assert.equal(storageProviderRelationReadResult.rowCount, PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length);
    assert.deepEqual(storageProviderRelationReadResult.rows[0], {
      recordId: firstProviderRelation.id,
      values: {
        id: firstProviderRelation.id,
        member: firstProviderRelation.member,
        provider: firstProviderRelation.provider,
        primitive: firstProviderRelation.primitive
      }
    });
    assert.equal(partialStorageProviderRelationReadResult.decision, "block");
    assert.equal(partialStorageProviderRelationReadResult.readContract.status, "blocked_plan");
    assert.deepEqual(partialStorageProviderRelationReadResult.readContract.issueTypes, ["database_not_ready"]);
    assertPublicStorageReadContractDigestClosure(partialStorageProviderRelationReadResult);
    assert.deepEqual(partialStorageProviderRelationReadResult.plan.issues, [{
      issueType: "database_not_ready",
      issueCount: 1,
      status: "partial"
    }]);
    assert.deepEqual(storageCatalog.database.tables.find((table) =>
      table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    ), {
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      kind: "platform_storage_kernel_database_table",
      tableKind: "system",
      source: "provider_primitive_relations",
      primaryKey: "id",
      columnCount: 4,
      columnIds: storageCatalog.systemTables.find((table) =>
        table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
      )?.columns.map((column) => column.id) ?? [],
      columnIndex: storageKernelDatabaseColumnIndex(
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        storageCatalog.systemTables.find((table) =>
          table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
        )?.columns ?? []
      ),
      constraintCount: 1,
      constraintIds: [`${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.primary_key`],
      constraintIndex: storageKernelDatabaseConstraintIndex(
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        "id",
        storageCatalog.systemTables.find((table) =>
          table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
        )?.columns ?? []
      ),
      referencedByConstraintIds: [
        `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`
      ],
      outgoingRelationEdgeIds: [],
      incomingRelationEdgeIds: [
        `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId.edge`
      ],
      indexCount: 1,
      indexIds: [`${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.index.primary_key`],
      indexCatalog: storageKernelDatabaseIndexCatalog(
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        "id",
        storageCatalog.systemTables.find((table) =>
          table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
        )?.columns ?? []
      ),
      schemaId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.schema`,
      schemaDigest: storageKernelDatabaseTableSchemaEntry(
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        "system",
        "id",
        storageCatalog.systemTables.find((table) =>
          table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
        )?.columns ?? [],
        "ready"
      ).schemaDigest,
      schema: storageKernelDatabaseTableSchemaEntry(
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        "system",
        "id",
        storageCatalog.systemTables.find((table) =>
          table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
        )?.columns ?? [],
        "ready"
      ),
      rowCount: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length,
      status: "ready"
    });
    assert.deepEqual(storageCatalog.database.tables.find((table) =>
      table.id === "platform_storage_kernel.primitive.schema_governance"
    ), {
      id: "platform_storage_kernel.primitive.schema_governance",
      kind: "platform_storage_kernel_database_table",
      tableKind: "primitive",
      primitive: "schema_governance",
      primaryKey: "recordId",
      columnCount: 4,
      columnIds: storageCatalog.primitiveTables.find((table) =>
        table.id === "platform_storage_kernel.primitive.schema_governance"
      )?.columns.map((column) => column.id) ?? [],
      columnIndex: storageKernelDatabaseColumnIndex(
        "platform_storage_kernel.primitive.schema_governance",
        storageCatalog.primitiveTables.find((table) =>
          table.id === "platform_storage_kernel.primitive.schema_governance"
        )?.columns ?? []
      ),
      constraintCount: 1,
      constraintIds: ["platform_storage_kernel.primitive.schema_governance.primary_key"],
      constraintIndex: storageKernelDatabaseConstraintIndex(
        "platform_storage_kernel.primitive.schema_governance",
        "recordId",
        storageCatalog.primitiveTables.find((table) =>
          table.id === "platform_storage_kernel.primitive.schema_governance"
        )?.columns ?? []
      ),
      referencedByConstraintIds: [],
      outgoingRelationEdgeIds: [],
      incomingRelationEdgeIds: [],
      indexCount: 1,
      indexIds: ["platform_storage_kernel.primitive.schema_governance.index.primary_key"],
      indexCatalog: storageKernelDatabaseIndexCatalog(
        "platform_storage_kernel.primitive.schema_governance",
        "recordId",
        storageCatalog.primitiveTables.find((table) =>
          table.id === "platform_storage_kernel.primitive.schema_governance"
        )?.columns ?? []
      ),
      schemaId: "platform_storage_kernel.primitive.schema_governance.schema",
      schemaDigest: storageKernelDatabaseTableSchemaEntry(
        "platform_storage_kernel.primitive.schema_governance",
        "primitive",
        "recordId",
        storageCatalog.primitiveTables.find((table) =>
          table.id === "platform_storage_kernel.primitive.schema_governance"
        )?.columns ?? [],
        "ready"
      ).schemaDigest,
      schema: storageKernelDatabaseTableSchemaEntry(
        "platform_storage_kernel.primitive.schema_governance",
        "primitive",
        "recordId",
        storageCatalog.primitiveTables.find((table) =>
          table.id === "platform_storage_kernel.primitive.schema_governance"
        )?.columns ?? [],
        "ready"
      ),
      rowCount: 0,
      status: "ready"
    });
    assert.deepEqual(
      storageCatalog.database.tableIndex[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID],
      storageCatalog.database.tables.find((table) =>
        table.id === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
      )
    );
    assert.deepEqual(
      storageCatalog.database.tableIndex["platform_storage_kernel.primitive.schema_governance"],
      storageCatalog.database.tables.find((table) =>
        table.id === "platform_storage_kernel.primitive.schema_governance"
      )
    );
    assert.deepEqual(platformStorageKernelDatabaseReadModel({ catalog: storageDatabaseCatalog }), storageCatalog.database);
    assert.deepEqual(platformStorageKernelDatabaseTables({ catalog: storageDatabaseCatalog }), storageCatalog.database.tables);
    assert.deepEqual(platformStorageKernelDatabaseTable({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    }), storageCatalog.database.tableIndex[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID]);
    assert.equal(platformStorageKernelDatabasePrimaryKey({
      catalog: storageDatabaseCatalog,
      tableId: "platform_storage_kernel.primitive.schema_governance"
    }), "recordId");
    assert.deepEqual(platformStorageKernelDatabaseTableConstraints({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
    }).map((constraint) => [constraint.id, constraint.kind, constraint.columnIds]), [
      [
        `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.primary_key`,
        "primary_key",
        ["relationId"]
      ],
      [
        `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`,
        "foreign_key",
        ["relationId"]
      ]
    ]);
    assert.deepEqual(platformStorageKernelDatabaseReferencedByConstraints({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    }).map((constraint) => [constraint.id, constraint.tableId, constraint.columnIds]), [
      [
        `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`,
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
        ["relationId"]
      ]
    ]);
    assert.deepEqual(platformStorageKernelDatabaseReferencedByConstraints({
      catalog: storageDatabaseCatalog,
      tableId: "platform_storage_kernel.primitive.schema_governance"
    }), []);
    assert.deepEqual(platformStorageKernelDatabaseTableIndexes({
      catalog: storageDatabaseCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
    }).map((index) => [index.id, index.kind, index.columnIds, index.unique]), [
      [
        `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.index.primary_key`,
        "primary_key",
        ["relationId"],
        true
      ],
      [
        `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.index.foreign_key.relationId`,
        "foreign_key",
        ["relationId"],
        false
      ]
    ]);
    assert.deepEqual(platformStorageKernelDatabaseIndexes({
      catalog: storageDatabaseCatalog
    }).map((index) => index.id), storageCatalog.database.indexIds);
    assert.deepEqual(platformStorageKernelDatabaseIndex({
      catalog: storageDatabaseCatalog,
      indexId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.index.foreign_key.relationId`
    }), {
      id: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.index.foreign_key.relationId`,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      kind: "foreign_key",
      columnIds: ["relationId"],
      unique: false,
      constraintId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`,
      referencedTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      status: "ready"
    });
    assert.deepEqual(platformStorageKernelDatabaseRelationEdges({
      catalog: storageDatabaseCatalog
    }).map((edge) => edge.id), storageCatalog.database.relationEdgeIds);
    assert.deepEqual(platformStorageKernelDatabaseRelationEdge({
      catalog: storageDatabaseCatalog,
      relationEdgeId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId.edge`
    }), {
      id: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId.edge`,
      constraintId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`,
      sourceTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      sourceColumnIds: ["relationId"],
      targetTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      targetColumnIds: ["id"],
      status: "ready"
    });
    assert.deepEqual(platformStorageKernelDatabaseRelationGraphBaseline({
      catalog: storageDatabaseCatalog
    }), storageCatalog.database.relationGraphBaseline);
  });
});

function assertPublicStorageReadContractDigestClosure(result: {
  resultDigest: string;
  plan: {
    contract: { digest: string };
  };
  readContract: {
    resultDigest: string;
    digest: string;
    planning: { digest: string };
    scope: { digest: string };
    integrity: { digest: string };
  };
}) {
  assert.equal(result.readContract.resultDigest, result.resultDigest);
  assert.ok(result.readContract.digest.includes(result.plan.contract.digest));
  assert.ok(result.readContract.digest.includes(result.resultDigest));
  assert.ok(result.readContract.digest.includes(result.readContract.planning.digest));
  assert.ok(result.readContract.digest.includes(result.readContract.scope.digest));
  assert.ok(result.readContract.digest.includes(result.readContract.integrity.digest));
}
