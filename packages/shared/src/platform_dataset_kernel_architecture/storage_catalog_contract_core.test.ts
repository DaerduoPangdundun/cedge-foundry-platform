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
  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (1)", () => {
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

    assert.match(storageCatalogContract, /PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID/);
    assert.match(storageCatalogContract, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID/);
    assert.match(storageCatalogContract, /PlatformStorageKernelPrimitiveTable/);
    assert.match(storageCatalogContract, /PlatformStorageKernelCatalogCoverage/);
    assert.match(storageSystemTablesModel, /export type PlatformStorageKernelSystemTableId/);
    assert.match(storageSystemTablesModel, /export interface PlatformStorageKernelCatalogRelationIntegrity/);
    assert.match(storageSystemTablesModel, /export interface PlatformStorageKernelSystemTableColumn/);
    assert.match(storageSystemTablesModel, /export interface PlatformStorageKernelSystemTable/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID/);
    assert.match(storageSystemTables, /PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID/);
    assert.match(storageSystemTables, /function platformStorageKernelCatalogRelationIntegrity/);
    assert.match(storageSystemTables, /function platformStorageKernelSystemTables/);
    assert.match(storageSystemTables, /function platformStorageKernelRelationColumns/);
    assert.match(storageSystemTables, /function platformStorageKernelIntegrityIssueColumns/);
    assert.match(storageSystemTables, /function platformStorageKernelProjectionIssueColumns/);
    assert.match(storageSystemTables, /function platformStorageKernelProjectionRecordIndexColumns/);
    assert.match(storageDatabaseAssembly, /function platformStorageKernelDatabase/);
    assert.match(storagePrimitiveTables, /function platformStorageKernelPrimitiveTables/);
    assert.match(storagePrimitiveTables, /function platformStorageKernelPrimitiveProviderMembers/);
    assert.match(storagePrimitiveTables, /function platformStorageKernelPrimitiveTableColumns/);
    assert.match(storagePrimitiveTables, /function platformStorageKernelPrimitiveTableMaterialization/);
    assert.match(storageCatalog, /function platformStorageKernelPrimitiveProjectionAudit/);
    assert.match(storageCatalog, /platformStorageKernelPrimitiveProjectionAuditFromTables/);
    assert.match(storageProjection, /function platformStorageKernelPrimitiveProjectionAuditFromTables/);
    assert.match(storageProjection, /function platformStorageKernelPrimitiveProjectionRecord/);
    assert.match(storageProjection, /function platformStorageKernelPrimitiveProjectionTableAudit/);
    assert.match(storageProjection, /function platformStorageKernelPrimitiveProjectionRecordIndex/);
    assert.match(storageProjection, /function platformStorageKernelPrimitiveProjectionIssue/);
    assert.match(storageProjection, /function platformStorageKernelPrimitiveProjectionIssueIndex/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (2)", () => {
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

    assert.match(storageProjectionModel, /export interface PlatformStorageKernelPrimitiveProjectionRecord/);
    assert.match(storageProjectionModel, /export interface PlatformStorageKernelPrimitiveProjectionIssue/);
    assert.match(storageProjectionModel, /export interface PlatformStorageKernelPrimitiveProjectionTableAudit/);
    assert.match(storageProjectionModel, /export interface PlatformStorageKernelPrimitiveProjectionAudit/);
    assert.doesNotMatch(storageProjection, /from "\.\/platform_storage_kernel_projection_model\.js"/);
    assert.match(storageTransactionsModel, /export type PlatformStorageKernelTransactionId/);
    assert.match(storageTransactionsModel, /export interface PlatformStorageKernelTransactionRecord/);
    assert.match(storageTransactions, /function platformStorageKernelTransactionFromDatasetTransaction/);
    assert.match(storageTransactions, /function platformStorageKernelTransactionFromRowEvent/);
    assert.match(storageTransactions, /function platformStorageKernelTransactionFromRollbackManifest/);
    assert.match(storageTransactions, /function platformStorageKernelTransactionsFromDatasetKernelReadModel/);
    assert.match(storageTransactions, /function platformStorageKernelTransactionDigest/);
    assert.doesNotMatch(storageTransactions, /from "\.\/platform_storage_kernel_transactions_model\.js"/);
    assert.match(storageTransactionLedgerModel, /export interface PlatformStorageKernelTransactionLedgerEntry/);
    assert.match(storageTransactionLedgerModel, /export interface PlatformStorageKernelTransactionLedgerCheckpoint/);
    assert.match(storageTransactionLedger, /function platformStorageKernelTransactionLedgerEntryFromRecord/);
    assert.match(storageTransactionLedger, /function platformStorageKernelTransactionLedgerEntriesFromRecords/);
    assert.match(storageTransactionLedger, /function platformStorageKernelTransactionLedgerChainAuditFromEntries/);
    assert.match(storageTransactionLedger, /function platformStorageKernelTransactionLedgerCheckpointFromEntries/);
    assert.match(storageTransactionLedger, /function platformStorageKernelTransactionLedgerCheckpointReconciliationGateFromEntries/);
    assert.doesNotMatch(storageTransactionLedger, /from "\.\/platform_storage_kernel_transactions_model\.js"/);
    assert.match(storageTransactionViewModel, /export interface PlatformStorageKernelTransactionView/);
    assert.match(storageTransactionViewModel, /export type PlatformStorageKernelTransactionViewTarget/);
    assert.match(storageTransactionView, /function platformStorageKernelTransactionHeadViewFromEntries/);
    assert.match(storageTransactionView, /function platformStorageKernelTransactionViewFromEntries/);
    assert.match(storageTransactionView, /platformStorageKernelTransactionLedgerCheckpointFromEntries/);
    assert.doesNotMatch(storageTransactionView, /from "\.\/platform_storage_kernel_transaction_views_model\.js"/);
    assert.match(storageTransactionRollbackModel, /export interface PlatformStorageKernelTransactionRollbackManifest/);
    assert.match(storageTransactionRollbackModel, /export interface PlatformStorageKernelTransactionRollbackBlocker/);
    assert.match(storageTransactionRollback, /function platformStorageKernelTransactionRollbackManifestFromView/);
    assert.match(storageTransactionRollback, /PlatformStorageKernelTransactionView/);
    assert.doesNotMatch(storageTransactionRollback, /from "\.\/platform_storage_kernel_transaction_views_model\.js"/);
    assert.match(storageTransactionRefsModel, /export interface PlatformStorageKernelTransactionRefRecord/);
    assert.match(storageTransactionRefsModel, /export interface PlatformStorageKernelTransactionRefDriftAudit/);
    assert.match(storageTransactionRefsModel, /export interface PlatformStorageKernelTransactionRefUpdateManifest/);
    assert.match(storageTransactionRefsModel, /export interface PlatformStorageKernelTransactionRefUpdateLedgerEntry/);
    assert.match(storageTransactionRefsModel, /export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpoint/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (3)", () => {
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

    assert.match(storageTransactionRefsModel, /export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAudit/);
    assert.match(storageTransactionRefsModel, /export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGate/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefFromView/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefDriftAudit/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefUpdateManifest/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefUpdateLedgerEntryFromManifest/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefUpdateLedgerEntriesFromManifests/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefUpdateLedgerChainAuditFromEntries/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefUpdateLedgerCheckpointFromEntries/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAuditFromEntries/);
    assert.match(storageTransactionRefs, /function platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGateFromEntries/);
    assert.match(storageTransactionRefs, /PlatformStorageKernelTransactionView/);
    assert.doesNotMatch(storageTransactionRefs, /from "\.\/platform_storage_kernel_transaction_refs_model\.js"/);
    assert.match(storageActiveViewModel, /export interface PlatformStorageKernelActiveViewTrustGate/);
    assert.match(storageActiveViewModel, /export interface PlatformStorageKernelActiveViewTrustBlocker/);
    assert.match(storageActiveViewModel, /export interface PlatformStorageKernelActiveViewSnapshot/);
    assert.match(storageActiveViewModel, /export interface PlatformStorageKernelActiveViewSnapshotDriftAudit/);
    assert.match(storageActiveViewModel, /export interface PlatformStorageKernelActiveViewSnapshotReconciliationGate/);
    assert.match(storageActiveView, /function platformStorageKernelActiveViewTrustGate/);
    assert.match(storageActiveView, /function platformStorageKernelActiveViewSnapshotFromTrustGate/);
    assert.match(storageActiveView, /function platformStorageKernelActiveViewSnapshotDriftAudit/);
    assert.match(storageActiveView, /function platformStorageKernelActiveViewSnapshotReconciliationGate/);
    assert.match(storageActiveView, /PlatformStorageKernelTransactionLedgerCheckpointReconciliationGate/);
    assert.match(storageActiveView, /PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGate/);
    assert.doesNotMatch(storageActiveView, /from "\.\/platform_storage_kernel_proof_active_views_model\.js"/);
    assert.match(storageActiveViewLedgerModel, /export interface PlatformStorageKernelActiveViewSnapshotLedgerEntry/);
    assert.match(storageActiveViewLedgerModel, /export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpoint/);
    assert.match(storageActiveViewLedgerModel, /export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftAudit/);
    assert.match(storageActiveViewLedgerModel, /export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate/);
    assert.match(storageActiveViewLedger, /function platformStorageKernelActiveViewSnapshotLedgerEntryFromSnapshot/);
    assert.match(storageActiveViewLedger, /function platformStorageKernelActiveViewSnapshotLedgerEntriesFromSnapshots/);
    assert.match(storageActiveViewLedger, /function platformStorageKernelActiveViewSnapshotLedgerChainAuditFromEntries/);
    assert.match(storageActiveViewLedger, /function platformStorageKernelActiveViewSnapshotLedgerCheckpointFromEntries/);
    assert.match(storageActiveViewLedger, /function platformStorageKernelActiveViewSnapshotLedgerCheckpointDriftAuditFromEntries/);
    assert.match(storageActiveViewLedger, /function platformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGateFromEntries/);
    assert.doesNotMatch(storageActiveViewLedger, /from "\.\/platform_storage_kernel_proof_active_views_model\.js"/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (4)", () => {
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

    assert.match(storageActiveViewReadModel, /export interface PlatformStorageKernelActiveViewReadManifest/);
    assert.match(storageActiveViewReadModel, /export interface PlatformStorageKernelActiveViewReadBlocker/);
    assert.match(storageActiveViewReadModel, /export interface PlatformStorageKernelActiveViewReadReceipt/);
    assert.match(storageActiveViewRead, /function platformStorageKernelActiveViewReadManifest/);
    assert.match(storageActiveViewRead, /function platformStorageKernelActiveViewReadReceipt/);
    assert.match(storageActiveViewRead, /PlatformStorageKernelActiveViewSnapshotReconciliationGate/);
    assert.match(storageActiveViewRead, /PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate/);
    assert.match(storageActiveViewRead, /PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationGate/);
    assert.doesNotMatch(storageActiveViewRead, /from "\.\/platform_storage_kernel_proof_active_view_reads_model\.js"/);
    assert.match(storageActiveViewReadLedgerModel, /export interface PlatformStorageKernelActiveViewReadLedgerEntry/);
    assert.match(storageActiveViewReadLedgerModel, /export interface PlatformStorageKernelActiveViewReadLedgerCheckpoint/);
    assert.match(
      storageActiveViewReadLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadLedgerCheckpointDriftAudit/
    );
    assert.match(
      storageActiveViewReadLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationGate/
    );
    assert.match(storageActiveViewReadLedger, /function platformStorageKernelActiveViewReadLedgerEntryFromManifest/);
    assert.match(storageActiveViewReadLedger, /function platformStorageKernelActiveViewReadLedgerEntriesFromManifests/);
    assert.match(storageActiveViewReadLedger, /function platformStorageKernelActiveViewReadLedgerChainAuditFromEntries/);
    assert.match(storageActiveViewReadLedger, /function platformStorageKernelActiveViewReadLedgerCheckpointFromEntries/);
    assert.match(
      storageActiveViewReadLedger,
      /function platformStorageKernelActiveViewReadLedgerCheckpointDriftAuditFromEntries/
    );
    assert.match(
      storageActiveViewReadLedger,
      /function platformStorageKernelActiveViewReadLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(storageActiveViewReadLedger, /from "\.\/platform_storage_kernel_proof_active_view_reads_model\.js"/);
    assert.match(
      storageActiveViewReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint/
    );
    assert.match(
      storageActiveViewReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftAudit/
    );
    assert.match(
      storageActiveViewReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptLedgerEntryFromReceipt/
    );
    assert.match(
      storageActiveViewReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptLedgerEntriesFromReceipts/
    );
    assert.match(
      storageActiveViewReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptLedgerChainAuditFromEntries/
    );
    assert.match(
      storageActiveViewReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptLedgerCheckpointFromEntries/
    );
    assert.match(
      storageActiveViewReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftAuditFromEntries/
    );
    assert.match(
      storageActiveViewReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptLedger,
      /from "\.\/platform_storage_kernel_proof_read_receipts_model\.js"/
    );
    assert.match(storageActiveViewReadReceiptViewModel, /export interface PlatformStorageKernelActiveViewReadReceiptView/);
    assert.match(
      storageActiveViewReadReceiptViewModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptViewDriftAudit/
    );
    assert.match(
      storageActiveViewReadReceiptViewModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptViewReconciliationGate/
    );
    assert.match(storageActiveViewReadReceiptView, /function platformStorageKernelActiveViewReadReceiptHeadViewFromEntries/);
    assert.match(storageActiveViewReadReceiptView, /function platformStorageKernelActiveViewReadReceiptViewFromEntries/);
  });
});
