import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DATASET_KERNEL_MIRROR_OWNERSHIP_PRIMITIVES,
  DATASET_KERNEL_MODULE_LINE_BUDGETS,
  DATASET_KERNEL_PROVIDER_MODULES,
  KERNEL_INTERNAL_MODULE_PREFIXES,
  PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS,
  PLATFORM_KERNEL_TEST_LINE_BUDGETS,
  PRODUCT_KERNEL_CATALOG_MEMBER_ACCESS_PATTERN,
  PRODUCT_KERNEL_CATALOG_PRIMITIVES,
  PRODUCT_KERNEL_INTERNAL_IMPORT_PATTERN,
  PRODUCT_KERNEL_INTERNAL_REFERENCES,
  PRODUCT_KERNEL_PRIMITIVES,
  PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_IMPORT_PATTERN,
  PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_SYMBOL_PATTERN,
  PRODUCT_SURFACE_ROOTS,
  PROVIDER_INTERNAL_UTILS,
  PROVIDER_RUNTIME_PRIMITIVES,
  READ_MODEL_EXPORTS_BY_PROVIDER,
  SHARED_KERNEL_INTERNAL_IMPORT_PATTERN,
  existsSync,
  join,
  readFileSync,
  readdirSync,
  relative,
  sourceFiles,
  sourceLineCount,
  storageKernelCatalogArchitectureSources
} from "./_architecture_helpers.js";

describe("platform storage kernel facade architecture", () => {
  it("keeps PlatformStorageKernel core free of member registry imports", () => {
    const coreSource = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_core.ts"), "utf8");

    assert.doesNotMatch(coreSource, /platform_(dataset|mirror)_kernel_registry/);
    assert.doesNotMatch(coreSource, /\bPLATFORM_(DATASET|MIRROR)_KERNEL\b/);
  });

  it("keeps StorageKernel provider ownership on actual provider primitive coverage", () => {
    const storageRegistry = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_registry.ts"),
      "utf8"
    );

    assert.match(storageRegistry, /PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS/);
    assert.match(storageRegistry, /PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY/);
    assert.match(storageRegistry, /PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX/);
    assert.match(storageRegistry, /platformStorageKernelProviderPrimitiveRelations/);
    assert.match(storageRegistry, /platformStorageKernelProviderPrimitiveRelationIntegrity/);
    assert.match(storageRegistry, /platformStorageKernelProviderPrimitiveRelationIndex/);
    assert.match(storageRegistry, /platformStorageKernelProviderPrimitiveRelationId/);
    assert.match(storageRegistry, /id:\s*platformStorageKernelProviderPrimitiveRelationId/);
    assert.match(storageRegistry, /providerPrimitiveRelations:\s*PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS/);
    assert.match(storageRegistry, /providerPrimitiveRelationIntegrity:\s*PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY/);
    assert.match(storageRegistry, /providerPrimitiveRelationIndex:\s*PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX/);
    assert.match(storageRegistry, /platformStorageKernelCapabilityIndex\(PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS\)/);
    assert.match(storageRegistry, /platformStorageKernelProviderIndex\(\s*PLATFORM_STORAGE_KERNEL_MEMBER_INDEX,\s*PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS\s*\)/);
    assert.match(storageRegistry, /function platformStorageKernelProviderPrimitives/);
    assert.match(storageRegistry, /relations\.some\(\(relation\)/);
    assert.doesNotMatch(storageRegistry, /primitiveCount:\s*member\.primitives\.length/);
    assert.doesNotMatch(storageRegistry, /primitives:\s*\[\.\.\.member\.primitives\]/);
  });

  it("keeps StorageKernel record lookup on the database access module", () => {
    const storageDatabase = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_database.ts"),
      "utf8"
    );
    const storageDatabaseAccess = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_database_access.ts"),
      "utf8"
    );
    const storageDatabaseReadPlan = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_database_read_plan.ts"),
      "utf8"
    );
    const storageDatabaseReadResult = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_database_read_result.ts"),
      "utf8"
    );
    const storageDatabaseGovernanceAccess = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_database_governance_access.ts"),
      "utf8"
    );
    const storageSystemTables = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_system_tables.ts"),
      "utf8"
    );
    const publicCatalogContext = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_contract", "public_catalog_context.ts"),
      "utf8"
    );
    const contractHelpers = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_contract", "_contract_helpers.ts"),
      "utf8"
    );

    assert.doesNotMatch(storageDatabase, /platformStorageKernelDatabaseTableRecordIndex/);
    assert.doesNotMatch(storageDatabase, /platformStorageKernelDatabaseTableRecords/);
    assert.doesNotMatch(storageDatabase, /platformStorageKernelDatabaseRecord,/);
    assert.match(storageDatabase, /from "\.\/platform_storage_kernel_database_access\.js"/);
    assert.match(storageDatabase, /from "\.\/platform_storage_kernel_database_governance_access\.js"/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseTableColumns/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseTableColumn/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseTableConstraints/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseReferencedByConstraints/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseTableIndexes/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseIndexes/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseIndex/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseRelationEdges/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseRelationEdge/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseRelationGraphBaseline/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseRelationGraphDriftAudit/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseOutgoingRelationEdges/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseIncomingRelationEdges/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseReadPlan/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseReadResult/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseTableDependencyOrder/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseTableDependencyCycleTableIds/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseUpstreamDependencyTableIds/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseDownstreamDependencyTableIds/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseConstraintIntegrityAudit/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernanceAudit/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernanceBaseline/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernanceBaselineDriftAudit/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionGate/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionLedgerChainAudit/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionLedgerEntry/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionManifest/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseTableSchemaEntry/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseSchemas/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseSchema/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseSchemaBaseline/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseSchemaDriftAudit/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseConstraints/);
    assert.match(storageDatabase, /platformStorageKernelDatabaseConstraint/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseReadModel/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableColumns/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableColumn/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableConstraints/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseReferencedByConstraints/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableIndexes/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseIndexes/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseIndex/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseRelationEdges/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseRelationEdge/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseRelationGraphBaseline/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseOutgoingRelationEdges/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseIncomingRelationEdges/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseReadPlan/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableDependencyOrder/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableDependencyCycleTableIds/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseUpstreamDependencyTableIds/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseDownstreamDependencyTableIds/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseConstraintIntegrityAudit/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableSchemaEntry/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseSchemas/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseSchema/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseConstraints/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseConstraint/);
    assert.match(storageDatabaseAccess, /platformStorageKernelCatalogReadModel/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableRecordIndex/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseTableRecords/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseRecord/);
    assert.match(storageDatabaseAccess, /projectionIntegrity/);
    assert.match(storageDatabaseAccess, /recordIndex/);
    assert.match(storageDatabaseAccess, /table\.tableId === input\.tableId/);
    assert.match(storageDatabaseAccess, /platformStorageKernelDatabaseReadPlanFromDatabase/);
    assert.doesNotMatch(storageDatabaseAccess, /platformStorageKernelDatabaseReadPlanIssues/);
    assert.doesNotMatch(storageDatabaseAccess, /platformStorageKernelDatabaseSchemaDriftAuditFromDatabase/);
    assert.doesNotMatch(storageDatabaseAccess, /platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase/);
    assert.match(storageDatabaseReadPlan, /function platformStorageKernelDatabaseReadPlanFromDatabase/);
    assert.match(storageDatabaseReadPlan, /platformStorageKernelDatabaseReadPlanIssues/);
    assert.match(storageDatabaseReadPlan, /platformStorageKernelDatabaseSchemaDriftAuditFromDatabase/);
    assert.match(storageDatabaseReadPlan, /platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase/);
    assert.match(storageDatabaseReadResult, /function platformStorageKernelDatabaseReadResult/);
    assert.match(storageDatabaseReadResult, /platformStorageKernelDatabaseReadPlan/);
    assert.match(storageDatabaseReadResult, /platformStorageKernelDatabaseTableRecords/);
    assert.match(storageSystemTables, /function platformStorageKernelPrimitiveProjectionRecordIndexRows/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID/);
    assert.doesNotMatch(storageDatabaseAccess, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID/);
    assert.doesNotMatch(storageDatabaseAccess, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID/);
    assert.doesNotMatch(storageDatabaseAccess, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID/);
    assert.doesNotMatch(storageDatabaseAccess, /function platformStorageKernelDatabaseRecordIndexFromIssues/);
    assert.doesNotMatch(storageDatabaseAccess, /function platformStorageKernelDatabaseProjectionRecordIndexRows/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseSchemaBaseline/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseSchemaDriftAudit/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseRelationGraphDriftAudit/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseGovernanceAudit/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseGovernanceBaseline/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseGovernancePromotionGate/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseGovernancePromotionManifest/);
    assert.match(storageDatabaseGovernanceAccess, /function platformStorageKernelDatabaseGovernancePromotionLedgerEntry/);
    assert.match(storageDatabaseGovernanceAccess, /platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateFromEntries/);
    assert.match(storageDatabaseGovernanceAccess, /platformStorageKernelDatabaseFromInput/);
    assert.match(publicCatalogContext, /platformStorageKernelDatabaseReadResult/);
    assert.doesNotMatch(publicCatalogContext, /platformStorageKernelDatabaseTableRecordIndex/);
    assert.doesNotMatch(publicCatalogContext, /platformStorageKernelDatabaseTableRecords/);
    assert.doesNotMatch(publicCatalogContext, /platformStorageKernelDatabaseRecord,/);
    assert.match(contractHelpers, /platformStorageKernelDatabaseReadResult/);
    assert.doesNotMatch(contractHelpers, /platformStorageKernelDatabaseTableRecordIndex/);
    assert.doesNotMatch(contractHelpers, /platformStorageKernelDatabaseTableRecords/);
    assert.doesNotMatch(contractHelpers, /platformStorageKernelDatabaseRecord,/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseTableRecordIndex/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseTableRecords/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseRecord/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseReadModel/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseReadPlan/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseReadResult/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseTableColumns/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseRelationEdges/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseConstraintIntegrityAudit/);
    assert.doesNotMatch(storageDatabase, /platformStorageKernelDatabaseProjectionRecordIndexRows/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseSchemaBaseline/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseSchemaDriftAudit/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseGovernanceAudit/);
    assert.doesNotMatch(storageDatabase, /function platformStorageKernelDatabaseGovernancePromotionGate/);
    assert.doesNotMatch(storageDatabase, /platformStorageKernelDatabaseGovernancePromotionLedgerEntryFromDatabase/);
    assert.doesNotMatch(storageDatabase, /platform_storage_kernel_core/);
    assert.doesNotMatch(storageDatabase, /platform_storage_kernel_registry/);
  });
});
