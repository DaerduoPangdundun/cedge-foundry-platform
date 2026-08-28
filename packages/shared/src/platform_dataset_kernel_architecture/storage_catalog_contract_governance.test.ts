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

describe("platform storage kernel catalog architecture contracts", () => {
  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (13)", () => {
    const {
      storageCatalog,
      storageCatalogContract,
      storageCatalogProjection,
      storageProjection,
      storageProjectionModel,
      storageTransactions,
      storageTransactionsModel,
      storageTransactionLedger,
      storageTransactionLedgerModel,
      storageTransactionView,
      storageTransactionViewModel,
      storageTransactionRollback,
      storageTransactionRollbackModel,
      storageTransactionRefs,
      storageTransactionRefsModel,
      storageActiveView,
      storageActiveViewModel,
      storageActiveViewLedger,
      storageActiveViewLedgerModel,
      storageActiveViewRead,
      storageActiveViewReadModel,
      storageActiveViewReadLedger,
      storageActiveViewReadLedgerModel,
      storageActiveViewReadReceiptLedger,
      storageActiveViewReadReceiptLedgerModel,
      storageActiveViewReadReceiptView,
      storageActiveViewReadReceiptViewModel,
      storageActiveViewReadReceiptRefs,
      storageActiveViewReadReceiptRefsModel,
      storageActiveViewReadReceiptRefUpdateLedger,
      storageActiveViewReadReceiptRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefTrust,
      storageActiveViewReadReceiptRefTrustModel,
      storageActiveViewReadReceiptRefSnapshot,
      storageActiveViewReadReceiptRefSnapshotModel,
      storageActiveViewReadReceiptRefSnapshotLedger,
      storageActiveViewReadReceiptRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefRead,
      storageActiveViewReadReceiptRefReadModel,
      storageActiveViewReadReceiptRefReadLedger,
      storageActiveViewReadReceiptRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrustModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefRead,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustModel,
      storageReadSurface,
      storageReadSurfaceModel,
      storagePrimitiveTables,
      storageSystemTables,
      storageSystemTablesModel,
      storageDatabaseModel,
      storageDatabaseAssembly,
      storageDatabaseSchema,
      storageDatabaseSchemaModel,
      storageDatabaseConstraintIntegrity,
      storageDatabaseConstraintIntegrityModel,
      storageDatabaseGovernance,
      storageDatabaseGovernanceModel,
      storageDatabaseGovernancePromotion,
      storageDatabaseGovernanceLedger,
      storageDatabaseRelationGraph,
      storageDatabaseRelationGraphModel,
      storageDatabaseRelationGraphDrift,
      storageDatabaseSchemaDrift,
      coreRuntimeSystem
    } = storageKernelCatalogArchitectureSources();

    assert.match(storageDatabaseAssembly, /schemaCatalog:\s*Object\.fromEntries/);
    assert.match(storageDatabaseAssembly, /relationEdgeCount:\s*relationEdges\.length/);
    assert.match(storageDatabaseAssembly, /relationGraphBaseline/);
    assert.match(storageDatabaseAssembly, /relationEdgeIndex:\s*Object\.fromEntries/);
    assert.match(storageDatabaseAssembly, /tableDependencyOrder/);
    assert.match(storageDatabaseAssembly, /tableDependencyIndex/);
    assert.match(storageDatabaseAssembly, /tableDependencyCycleCount/);
    assert.match(storageDatabaseAssembly, /tableDependencyCycleTableIds/);
    assert.match(storageDatabaseAssembly, /upstreamTableDependencyIndex/);
    assert.match(storageDatabaseAssembly, /downstreamTableDependencyIndex/);
    assert.match(storageDatabaseAssembly, /outgoingRelationEdgeIndex/);
    assert.match(storageDatabaseAssembly, /incomingRelationEdgeIndex/);
    assert.match(storageDatabaseAssembly, /platformStorageKernelDatabaseRelationEdgesFromConstraints/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseRelationEdgesFromConstraints/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseRelationEdgeTableIndex/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseRelationGraphBaselineFromEdges/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseRelationGraphDigest/);
    assert.match(storageDatabaseRelationGraphModel, /export interface PlatformStorageKernelDatabaseRelationEdge/);
    assert.match(storageDatabaseRelationGraphModel, /export interface PlatformStorageKernelDatabaseRelationGraphBaseline/);
    assert.match(storageDatabaseRelationGraphModel, /export interface PlatformStorageKernelDatabaseRelationGraphDriftAudit/);
    assert.match(storageDatabaseRelationGraphModel, /export interface PlatformStorageKernelDatabaseRelationGraphDriftIssue/);
    assert.doesNotMatch(storageDatabaseRelationGraph, /from "\.\/platform_storage_kernel_database_relation_graph_model\.js"/);
    assert.match(storageDatabaseRelationGraphDrift, /function platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase/);
    assert.match(storageDatabaseRelationGraphDrift, /changed_relation_graph/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseTableDependencyOrder/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseTableDependencyLineageIndex/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseTableDependencyCycleTableIds/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseTableDependencyTraversal/);
    assert.match(storageDatabaseRelationGraph, /function platformStorageKernelDatabaseReachableTableIds/);
    assert.match(storageDatabaseConstraintIntegrity, /function platformStorageKernelDatabaseConstraintIntegrityAuditFromTables/);
    assert.match(storageDatabaseConstraintIntegrityModel, /export type PlatformStorageKernelDatabaseConstraintIntegrityIssueType/);
    assert.match(storageDatabaseConstraintIntegrityModel, /export interface PlatformStorageKernelDatabaseConstraintIntegrityIssue/);
    assert.match(storageDatabaseConstraintIntegrityModel, /export interface PlatformStorageKernelDatabaseConstraintIntegrityAudit/);
    assert.match(storageDatabaseConstraintIntegrity, /missing_referenced_column/);
    assert.match(storageDatabaseGovernance, /function platformStorageKernelDatabaseGovernanceAuditFromDatabase/);
    assert.match(storageDatabaseGovernance, /function platformStorageKernelDatabaseGovernanceBaselineFromDatabase/);
    assert.match(storageDatabaseGovernance, /function platformStorageKernelDatabaseGovernanceDigest/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (14)", () => {
    const {
      storageCatalog,
      storageCatalogContract,
      storageCatalogProjection,
      storageProjection,
      storageProjectionModel,
      storageTransactions,
      storageTransactionsModel,
      storageTransactionLedger,
      storageTransactionLedgerModel,
      storageTransactionView,
      storageTransactionViewModel,
      storageTransactionRollback,
      storageTransactionRollbackModel,
      storageTransactionRefs,
      storageTransactionRefsModel,
      storageActiveView,
      storageActiveViewModel,
      storageActiveViewLedger,
      storageActiveViewLedgerModel,
      storageActiveViewRead,
      storageActiveViewReadModel,
      storageActiveViewReadLedger,
      storageActiveViewReadLedgerModel,
      storageActiveViewReadReceiptLedger,
      storageActiveViewReadReceiptLedgerModel,
      storageActiveViewReadReceiptView,
      storageActiveViewReadReceiptViewModel,
      storageActiveViewReadReceiptRefs,
      storageActiveViewReadReceiptRefsModel,
      storageActiveViewReadReceiptRefUpdateLedger,
      storageActiveViewReadReceiptRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefTrust,
      storageActiveViewReadReceiptRefTrustModel,
      storageActiveViewReadReceiptRefSnapshot,
      storageActiveViewReadReceiptRefSnapshotModel,
      storageActiveViewReadReceiptRefSnapshotLedger,
      storageActiveViewReadReceiptRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefRead,
      storageActiveViewReadReceiptRefReadModel,
      storageActiveViewReadReceiptRefReadLedger,
      storageActiveViewReadReceiptRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrustModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefRead,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustModel,
      storageReadSurface,
      storageReadSurfaceModel,
      storagePrimitiveTables,
      storageSystemTables,
      storageSystemTablesModel,
      storageDatabaseModel,
      storageDatabaseAssembly,
      storageDatabaseSchema,
      storageDatabaseSchemaModel,
      storageDatabaseConstraintIntegrity,
      storageDatabaseConstraintIntegrityModel,
      storageDatabaseGovernance,
      storageDatabaseGovernanceModel,
      storageDatabaseGovernancePromotion,
      storageDatabaseGovernanceLedger,
      storageDatabaseRelationGraph,
      storageDatabaseRelationGraphModel,
      storageDatabaseRelationGraphDrift,
      storageDatabaseSchemaDrift,
      coreRuntimeSystem
    } = storageKernelCatalogArchitectureSources();

    assert.match(storageDatabaseGovernance, /platformStorageKernelDatabaseSchemaDriftAuditFromDatabase/);
    assert.match(storageDatabaseGovernance, /platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase/);
    assert.doesNotMatch(storageDatabaseGovernance, /from "\.\/platform_storage_kernel_database_governance_model\.js"/);
    assert.match(storageDatabaseGovernanceModel, /export interface PlatformStorageKernelDatabaseGovernanceAudit/);
    assert.match(storageDatabaseGovernanceModel, /export interface PlatformStorageKernelDatabaseGovernanceBaseline/);
    assert.match(storageDatabaseGovernanceModel, /export interface PlatformStorageKernelDatabaseGovernancePromotionGate/);
    assert.match(storageDatabaseGovernanceModel, /export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry/);
    assert.match(storageDatabaseGovernanceModel, /export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate/);
    assert.match(storageDatabaseGovernancePromotion, /function platformStorageKernelDatabaseGovernanceBaselineDriftAuditFromDatabase/);
    assert.match(storageDatabaseGovernancePromotion, /function platformStorageKernelDatabaseGovernancePromotionGateFromDatabase/);
    assert.match(storageDatabaseGovernancePromotion, /function platformStorageKernelDatabaseGovernancePromotionManifestFromDatabase/);
    assert.match(storageDatabaseGovernancePromotion, /function platformStorageKernelDatabaseGovernancePromotionBlockers/);
    assert.match(storageDatabaseGovernancePromotion, /function platformStorageKernelDatabaseGovernancePromotionManifestDigest/);
    assert.match(storageDatabaseGovernancePromotion, /changed_governance/);
    assert.match(storageDatabaseGovernancePromotion, /governance_baseline_drift/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerChainAuditFromEntries/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointFromEntries/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditFromEntries/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateFromEntries/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerEntryFromDatabase/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerChainDigest/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDigest/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssues/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlockers/);
    assert.match(storageDatabaseGovernanceLedger, /function platformStorageKernelDatabaseGovernancePromotionLedgerDigest/);
    assert.match(storageDatabaseGovernanceLedger, /previousLedgerDigest/);
    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseGovernanceAudit/);
    assert.doesNotMatch(storageDatabaseModel, /type PlatformStorageKernelDatabaseGovernancePromotionDecision/);
    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseSchemaBaseline/);
    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseSchemaDriftAudit/);
    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseTableSchemaEntry/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (15)", () => {
    const {
      storageCatalog,
      storageCatalogContract,
      storageCatalogProjection,
      storageProjection,
      storageProjectionModel,
      storageTransactions,
      storageTransactionsModel,
      storageTransactionLedger,
      storageTransactionLedgerModel,
      storageTransactionView,
      storageTransactionViewModel,
      storageTransactionRollback,
      storageTransactionRollbackModel,
      storageTransactionRefs,
      storageTransactionRefsModel,
      storageActiveView,
      storageActiveViewModel,
      storageActiveViewLedger,
      storageActiveViewLedgerModel,
      storageActiveViewRead,
      storageActiveViewReadModel,
      storageActiveViewReadLedger,
      storageActiveViewReadLedgerModel,
      storageActiveViewReadReceiptLedger,
      storageActiveViewReadReceiptLedgerModel,
      storageActiveViewReadReceiptView,
      storageActiveViewReadReceiptViewModel,
      storageActiveViewReadReceiptRefs,
      storageActiveViewReadReceiptRefsModel,
      storageActiveViewReadReceiptRefUpdateLedger,
      storageActiveViewReadReceiptRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefTrust,
      storageActiveViewReadReceiptRefTrustModel,
      storageActiveViewReadReceiptRefSnapshot,
      storageActiveViewReadReceiptRefSnapshotModel,
      storageActiveViewReadReceiptRefSnapshotLedger,
      storageActiveViewReadReceiptRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefRead,
      storageActiveViewReadReceiptRefReadModel,
      storageActiveViewReadReceiptRefReadLedger,
      storageActiveViewReadReceiptRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrustModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefRead,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustModel,
      storageReadSurface,
      storageReadSurfaceModel,
      storagePrimitiveTables,
      storageSystemTables,
      storageSystemTablesModel,
      storageDatabaseModel,
      storageDatabaseAssembly,
      storageDatabaseSchema,
      storageDatabaseSchemaModel,
      storageDatabaseConstraintIntegrity,
      storageDatabaseConstraintIntegrityModel,
      storageDatabaseGovernance,
      storageDatabaseGovernanceModel,
      storageDatabaseGovernancePromotion,
      storageDatabaseGovernanceLedger,
      storageDatabaseRelationGraph,
      storageDatabaseRelationGraphModel,
      storageDatabaseRelationGraphDrift,
      storageDatabaseSchemaDrift,
      coreRuntimeSystem
    } = storageKernelCatalogArchitectureSources();

    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseRelationGraphBaseline/);
    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseRelationGraphDriftAudit/);
    assert.doesNotMatch(storageDatabaseModel, /interface PlatformStorageKernelDatabaseRelationEdge/);
    assert.match(storageDatabaseModel, /interface PlatformStorageKernelDatabaseConstraintIntegrityAudit/);
    assert.match(storageDatabaseModel, /interface PlatformStorageKernelDatabaseConstraintIntegrityIssue/);
    assert.match(storageDatabaseModel, /type PlatformStorageKernelDatabaseConstraintIntegrityIssueType/);
    assert.doesNotMatch(storageDatabaseModel, /function platformStorageKernelDatabaseRelationEdgesFromConstraints/);
    assert.doesNotMatch(storageDatabaseModel, /function platformStorageKernelDatabaseRelationEdgeTableIndex/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseConstraintIntegrityAuditFromTables/);
    assert.match(storageDatabaseSchemaDrift, /function platformStorageKernelDatabaseSchemaBaselineFromDatabase/);
    assert.match(storageDatabaseSchemaDrift, /function platformStorageKernelDatabaseSchemaBaselineDigest/);
    assert.match(storageDatabaseSchemaDrift, /function platformStorageKernelDatabaseSchemaDriftAuditFromDatabase/);
    assert.match(storageDatabaseSchemaDrift, /expectedSchemaBaseline/);
    assert.match(storageDatabaseSchemaDrift, /missing_schema/);
    assert.match(storageDatabaseSchemaDrift, /unexpected_schema/);
    assert.match(storageDatabaseSchemaDrift, /changed_schema/);
    assert.doesNotMatch(storageDatabaseModel, /function platformStorageKernelDatabaseSchemaDriftAuditFromDatabase/);
    assert.match(storageDatabaseAssembly, /referencedByConstraintIndex/);
    assert.match(storageDatabaseAssembly, /function platformStorageKernelDatabaseReferencedByConstraintIndex/);
    assert.doesNotMatch(storageDatabaseModel, /platform_storage_kernel_catalog\.js/);
    assert.match(storageDatabaseModel, /function platformStorageKernelDatabase/);
    assert.match(storageDatabaseModel, /platformStorageKernelDatabaseConstraintIntegrityAuditFromTables/);
    assert.match(storageDatabaseModel, /platformStorageKernelDatabaseRelationEdgesFromConstraints/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernanceBaselineDriftAuditFromDatabase/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernancePromotionGateFromDatabase/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernancePromotionLedgerChainAuditFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernancePromotionLedgerEntryFromDatabase/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseGovernancePromotionManifestFromDatabase/);
    assert.doesNotMatch(storageCatalog, /previousLedgerDigest/);
    assert.doesNotMatch(storageCatalog, /governance_baseline_drift/);
    assert.doesNotMatch(storageCatalog, /changed_governance/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (16)", () => {
    const {
      storageCatalog,
      storageCatalogContract,
      storageCatalogProjection,
      storageProjection,
      storageProjectionModel,
      storageTransactions,
      storageTransactionsModel,
      storageTransactionLedger,
      storageTransactionLedgerModel,
      storageTransactionView,
      storageTransactionViewModel,
      storageTransactionRollback,
      storageTransactionRollbackModel,
      storageTransactionRefs,
      storageTransactionRefsModel,
      storageActiveView,
      storageActiveViewModel,
      storageActiveViewLedger,
      storageActiveViewLedgerModel,
      storageActiveViewRead,
      storageActiveViewReadModel,
      storageActiveViewReadLedger,
      storageActiveViewReadLedgerModel,
      storageActiveViewReadReceiptLedger,
      storageActiveViewReadReceiptLedgerModel,
      storageActiveViewReadReceiptView,
      storageActiveViewReadReceiptViewModel,
      storageActiveViewReadReceiptRefs,
      storageActiveViewReadReceiptRefsModel,
      storageActiveViewReadReceiptRefUpdateLedger,
      storageActiveViewReadReceiptRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefTrust,
      storageActiveViewReadReceiptRefTrustModel,
      storageActiveViewReadReceiptRefSnapshot,
      storageActiveViewReadReceiptRefSnapshotModel,
      storageActiveViewReadReceiptRefSnapshotLedger,
      storageActiveViewReadReceiptRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefRead,
      storageActiveViewReadReceiptRefReadModel,
      storageActiveViewReadReceiptRefReadLedger,
      storageActiveViewReadReceiptRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefTrustModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefRead,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefsModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerModel,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrust,
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustModel,
      storageReadSurface,
      storageReadSurfaceModel,
      storagePrimitiveTables,
      storageSystemTables,
      storageSystemTablesModel,
      storageDatabaseModel,
      storageDatabaseAssembly,
      storageDatabaseAccess,
      storageDatabaseReadPlan,
      storageDatabaseReadResult,
      storageDatabaseSchema,
      storageDatabaseSchemaModel,
      storageDatabaseConstraintIntegrity,
      storageDatabaseConstraintIntegrityModel,
      storageDatabaseGovernance,
      storageDatabaseGovernanceModel,
      storageDatabaseGovernancePromotion,
      storageDatabaseGovernanceLedger,
      storageDatabaseRelationGraph,
      storageDatabaseRelationGraphModel,
      storageDatabaseRelationGraphDrift,
      storageDatabaseSchemaDrift,
      coreRuntimeSystem
    } = storageKernelCatalogArchitectureSources();

    assert.match(storageCatalog, /systemTables,/);
    assert.match(storageCatalog, /primitiveTables,/);
    assert.match(storageDatabaseAccess, /function platformStorageKernelDatabaseReadPlan/);
    assert.match(storageDatabaseReadPlan, /PlatformStorageKernelDatabaseReadPlanIssueType/);
    assert.match(storageDatabaseReadPlan, /database_not_ready[\s\S]*missing_table[\s\S]*missing_column/);
    assert.match(storageDatabaseReadResult, /function platformStorageKernelDatabaseReadResult/);
    assert.match(storageDatabaseReadResult, /PlatformStorageKernelDatabaseReadResult/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseReadPlan/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelDatabaseReadResult/);
    assert.doesNotMatch(coreRuntimeSystem, /provider_primitive_relations/);
    assert.doesNotMatch(coreRuntimeSystem, /provider_primitive_relation_index/);
    assert.doesNotMatch(coreRuntimeSystem, /provider_primitive_relation_integrity/);
    assert.doesNotMatch(coreRuntimeSystem, /platform_storage_kernel\.primitive/);
    assert.doesNotMatch(coreRuntimeSystem, /read_model_projection/);
  });
});
