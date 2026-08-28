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
  it("derives public kernel catalogs from the kernel facades (1)", () => {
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

assert.equal(storageCatalog.kernel, PLATFORM_STORAGE_KERNEL);
    assert.equal(storageCatalog.kernel.contract, PLATFORM_STORAGE_KERNEL_CONTRACT);
    assert.equal(storageCatalog.id, PLATFORM_STORAGE_KERNEL_CATALOG_ID);
    assert.equal(storageCatalog.kind, "platform_storage_kernel_catalog");
    assert.equal(storageCatalog.version, PLATFORM_STORAGE_KERNEL_CATALOG_VERSION);
    assert.equal(storageCatalog.status, "ready");
    assert.equal(storageCatalog.catalogCount, 2);
    assert.equal(storageCatalog.partialCatalogCount, 0);
    assert.equal(storageCatalog.gapCount, 0);
    assert.deepEqual(storageCatalog.relationIntegrity, {
      status: "ready",
      relationRowCount: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length,
      relationIndexCount: Object.keys(PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex).length,
      relationIssueCount: 0,
      duplicateIdCount: 0,
      idMismatchCount: 0,
      missingIndexedIdCount: 0,
      orphanReferenceCount: 0
    });
    assert.deepEqual(storageCatalog.projectionIntegrity, {
      status: "ready",
      tableCount: PLATFORM_STORAGE_KERNEL_CONTRACT.owns.length,
      recordCount: 0,
      recordIndexCount: 0,
      issueCount: 0,
      missingTableIdCount: 0,
      mismatchedTableIdCount: 0,
      missingRecordIdCount: 0,
      missingMemberCount: 0,
      missingProviderCount: 0,
      missingPayloadCount: 0,
      invalidMemberCount: 0,
      invalidProviderCount: 0,
      invalidProviderMemberCount: 0,
      duplicateRecordIdCount: 0,
      issues: [],
      issueIndexCount: 0,
      issueIndex: {},
      tables: PLATFORM_STORAGE_KERNEL_CONTRACT.owns.map((primitive) => ({
        primitive,
        tableId: `${PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX}.${primitive}`,
        status: "ready",
        recordCount: 0,
        recordIndexCount: 0,
        recordIndex: {},
        issueCount: 0,
        missingTableIdCount: 0,
        mismatchedTableIdCount: 0,
        missingRecordIdCount: 0,
        missingMemberCount: 0,
        missingProviderCount: 0,
        missingPayloadCount: 0,
        invalidMemberCount: 0,
        invalidProviderCount: 0,
        invalidProviderMemberCount: 0,
        duplicateRecordIdCount: 0,
        duplicateRecordIds: [],
        issues: []
      }))
    });
    assert.deepEqual(storageCatalog.schemaDrift, {
      status: "ready",
      expectedSchemaCount: storageCatalog.database.schemaCount,
      actualSchemaCount: storageCatalog.database.schemaCount,
      issueCount: 0,
      missingSchemaCount: 0,
      unexpectedSchemaCount: 0,
      changedSchemaCount: 0,
      issues: []
    });
    assert.deepEqual(storageCatalog.schemaBaseline, {
      id: "platform_storage_kernel.database.schema_baseline",
      kind: "platform_storage_kernel_database_schema_baseline",
      databaseId: storageCatalog.database.id,
      databaseVersion: storageCatalog.database.version,
      schemaCount: storageCatalog.database.schemaCount,
      schemaIds: storageCatalog.database.schemaIds,
      schemaDigest: storageCatalog.database.schemaIds.map((schemaId) =>
        `${schemaId}:${storageCatalog.database.schemaCatalog[schemaId].schemaDigest}`
      ).join("|"),
      schemas: storageCatalog.database.schemaIds.map((schemaId) => ({
        schemaId,
        schemaDigest: storageCatalog.database.schemaCatalog[schemaId].schemaDigest
      }))
    });
    assert.equal(storageCatalog.systemTableCount, 6);
    assert.deepEqual(storageCatalog.systemTables, [{
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "provider_primitive_relations",
      primaryKey: "id",
      columnCount: 4,
      columns: [{
        id: "id",
        type: "string",
        required: true
      }, {
        id: "member",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_MEMBERS]
      }, {
        id: "provider",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.providers]
      }, {
        id: "primitive",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
      }],
      rowCount: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length,
      status: "ready"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "provider_primitive_relation_index",
      primaryKey: "relationId",
      columnCount: 4,
      columns: [{
        id: "relationId",
        type: "string",
        required: true
      }, {
        id: "member",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_MEMBERS]
      }, {
        id: "provider",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.providers]
      }, {
        id: "primitive",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
      }],
      rowCount: Object.keys(PLATFORM_STORAGE_KERNEL.providerPrimitiveRelationIndex).length,
      status: "ready"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "provider_primitive_relation_integrity",
      primaryKey: "issueId",
      columnCount: 5,
      columns: [{
        id: "issueId",
        type: "string",
        required: true
      }, {
        id: "issueType",
        type: "enum",
        required: true,
        allowedValues: [
          "duplicate_id",
          "id_mismatch",
          "missing_indexed_id",
          "orphan_reference"
        ]
      }, {
        id: "relationId",
        type: "string",
        required: false
      }, {
        id: "referenceType",
        type: "enum",
        required: false,
        allowedValues: ["member", "provider", "primitive"]
      }, {
        id: "reference",
        type: "string",
        required: false
      }],
      rowCount: 0,
      status: "ready"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "primitive_projection_integrity",
      primaryKey: "issueId",
      columnCount: 6,
      columns: [{
        id: "issueId",
        type: "string",
        required: true
      }, {
        id: "primitive",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
      }, {
        id: "tableId",
        type: "string",
        required: true
      }, {
        id: "actualTableId",
        type: "string",
        required: false
      }, {
        id: "recordId",
        type: "string",
        required: false
      }, {
        id: "issueType",
        type: "enum",
        required: true,
        allowedValues: [
          "missing_table_id",
          "mismatched_table_id",
          "missing_record_id",
          "missing_member",
          "missing_provider",
          "missing_payload",
          "invalid_member",
          "invalid_provider",
          "invalid_provider_member",
          "duplicate_record_id"
        ]
      }],
      rowCount: 0,
      status: "ready"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "primitive_projection_integrity_index",
      primaryKey: "issueId",
      columnCount: 6,
      columns: [{
        id: "issueId",
        type: "string",
        required: true
      }, {
        id: "primitive",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
      }, {
        id: "tableId",
        type: "string",
        required: true
      }, {
        id: "actualTableId",
        type: "string",
        required: false
      }, {
        id: "recordId",
        type: "string",
        required: false
      }, {
        id: "issueType",
        type: "enum",
        required: true,
        allowedValues: [
          "missing_table_id",
          "mismatched_table_id",
          "missing_record_id",
          "missing_member",
          "missing_provider",
          "missing_payload",
          "invalid_member",
          "invalid_provider",
          "invalid_provider_member",
          "duplicate_record_id"
        ]
      }],
      rowCount: 0,
      status: "ready"
    }, {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "primitive_projection_record_index",
      primaryKey: "recordId",
      columnCount: 5,
      columns: [{
        id: "recordId",
        type: "string",
        required: true
      }, {
        id: "primitive",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
      }, {
        id: "tableId",
        type: "string",
        required: true
      }, {
        id: "member",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_MEMBERS]
      }, {
        id: "provider",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.providers]
      }],
      rowCount: 0,
      status: "ready"
    }]);
    assert.equal(
      storageCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID]?.length,
      PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length
    );
    assert.deepEqual(
      storageCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID]?.[0],
      {
        tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
        relationId: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations[0].id,
        member: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations[0].member,
        provider: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations[0].provider,
        primitive: PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations[0].primitive
      }
    );
    assert.deepEqual(
      storageCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID],
      []
    );
    assert.deepEqual(
      storageCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID],
      []
    );
    assert.deepEqual(
      storageCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID],
      []
    );
    assert.deepEqual(
      storageCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID],
      []
    );
    assert.equal(storageCatalog.primitiveTableCount, PLATFORM_STORAGE_KERNEL_CONTRACT.owns.length);
    assert.deepEqual(storageCatalog.primitiveTables.map((table) => ({
      id: table.id,
      kind: table.kind,
      primitive: table.primitive,
      primaryKey: table.primaryKey,
      columnCount: table.columnCount,
      columns: table.columns.map((column) => [column.id, column.type, column.required, column.allowedValues]),
      materialization: table.materialization,
      memberCount: table.memberCount,
      members: table.members,
      providerCount: table.providerCount,
      providers: table.providers,
      missingProviders: table.missingProviders,
      providerMemberCount: table.providerMemberCount,
      providerMembers: table.providerMembers,
      status: table.status
    })), PLATFORM_STORAGE_KERNEL_CONTRACT.owns.map((primitive) => ({
      id: `${PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX}.${primitive}`,
      kind: "platform_storage_kernel_primitive_table",
      primitive,
      primaryKey: "recordId",
      columnCount: 4,
      columns: [
        ["recordId", "string", true, undefined],
        ["member", "enum", true, [...PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].members]],
        ["provider", "enum", true, [...PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].providers]],
        ["payload", "json", true, undefined]
      ],
      materialization: {
        mode: "read_model_projection",
        recordPath: primitive === "dataset_transaction"
          ? "transactions[]"
          : primitive === "row_event"
            ? "rowEvents[]"
            : primitive === "active_view"
              ? "activeView"
              : primitive === "schema_governance"
                ? "schemaGovernance"
                : primitive === "lineage_contract"
                  ? "lineage"
                  : primitive === "source_mirror"
                    ? "mirror.mirrors"
                    : primitive === "checkpoint"
                      ? "mirror.checkpoints"
                      : "mirror",
        memberRecordPaths: Object.fromEntries(
          PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].members.map((member) => [
            member,
            member === "dataset"
              ? primitive === "dataset_transaction"
                ? "transactions[]"
                : primitive === "row_event"
                  ? "rowEvents[]"
                  : primitive === "active_view"
                    ? "activeView"
                    : primitive === "schema_governance"
                      ? "schemaGovernance"
                      : "lineage"
              : primitive === "schema_governance"
                ? "schemaGovernance"
                : primitive === "source_mirror"
                  ? "mirrors"
                  : primitive === "checkpoint"
                    ? "checkpoints"
                    : "governanceSnapshot"
          ])
        )
      },
      memberCount: PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].memberCount,
      members: PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].members,
      providerCount: PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].providerCount,
      providers: PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].providers,
      missingProviders: [],
      providerMemberCount: PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].providerCount,
      providerMembers: Object.fromEntries(
        PLATFORM_STORAGE_KERNEL.primitiveIndex[primitive].providers.map((provider) => [
          provider,
          PLATFORM_STORAGE_KERNEL.providerIndex[provider].member
        ])
      ),
      status: "ready"
    })));
    const schemaGovernanceTable = storageCatalog.primitiveTables.find((table) =>
      table.primitive === "schema_governance"
    );
    assert.deepEqual(
      schemaGovernanceTable?.providers,
      PLATFORM_STORAGE_KERNEL.primitiveIndex.schema_governance.providers
    );
    assert.deepEqual(schemaGovernanceTable?.providerMembers, Object.fromEntries(
      PLATFORM_STORAGE_KERNEL.primitiveIndex.schema_governance.providers.map((provider) => [
        provider,
        PLATFORM_STORAGE_KERNEL.providerIndex[provider].member
      ])
    ));
    assert.equal(schemaGovernanceTable?.status, "ready");

  });
});
