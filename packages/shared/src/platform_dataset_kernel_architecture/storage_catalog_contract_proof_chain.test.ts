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
  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (5)", () => {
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

    assert.match(storageActiveViewReadReceiptView, /function platformStorageKernelActiveViewReadReceiptViewDriftAudit/);
    assert.match(storageActiveViewReadReceiptView, /function platformStorageKernelActiveViewReadReceiptViewReconciliationGate/);
    assert.match(storageActiveViewReadReceiptView, /PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate/);
    assert.doesNotMatch(storageActiveViewReadReceiptView, /from "\.\/platform_storage_kernel_proof_read_receipts_model\.js"/);
    assert.match(storageActiveViewReadReceiptRefsModel, /export interface PlatformStorageKernelActiveViewReadReceiptRefRecord/);
    assert.match(storageActiveViewReadReceiptRefsModel, /export interface PlatformStorageKernelActiveViewReadReceiptRefDriftAudit/);
    assert.match(storageActiveViewReadReceiptRefsModel, /export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest/);
    assert.match(storageActiveViewReadReceiptRefs, /function platformStorageKernelActiveViewReadReceiptRefFromView/);
    assert.match(storageActiveViewReadReceiptRefs, /function platformStorageKernelActiveViewReadReceiptRefDriftAudit/);
    assert.match(storageActiveViewReadReceiptRefs, /function platformStorageKernelActiveViewReadReceiptRefUpdateManifest/);
    assert.match(storageActiveViewReadReceiptRefs, /PlatformStorageKernelActiveViewReadReceiptViewReconciliationGate/);
    assert.doesNotMatch(storageActiveViewReadReceiptRefs, /from "\.\/platform_storage_kernel_proof_receipt_refs_model\.js"/);
    assert.match(
      storageActiveViewReadReceiptRefUpdateLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefUpdateLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefUpdateLedger,
      /function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryFromManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefUpdateLedger,
      /function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefUpdateLedger,
      /from "\.\/platform_storage_kernel_proof_receipt_refs_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefTrustModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefTrustGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefTrust,
      /function platformStorageKernelActiveViewReadReceiptRefTrustGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefTrust,
      /PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefTrust,
      /from "\.\/platform_storage_kernel_proof_receipt_refs_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshotModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshot/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshotModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshot,
      /function platformStorageKernelActiveViewReadReceiptRefSnapshotFromTrustGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshot,
      /function platformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefSnapshot,
      /from "\.\/platform_storage_kernel_proof_receipt_ref_reads_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshotLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshotLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshotLedger,
      /function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryFromSnapshot/
    );
    assert.match(
      storageActiveViewReadReceiptRefSnapshotLedger,
      /function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefSnapshotLedger,
      /from "\.\/platform_storage_kernel_proof_receipt_ref_reads_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefRead,
      /function platformStorageKernelActiveViewReadReceiptRefReadManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefRead,
      /PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefRead,
      /from "\.\/platform_storage_kernel_proof_receipt_ref_snapshots\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry/
    );
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (6)", () => {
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

    assert.match(
      storageActiveViewReadReceiptRefReadLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadLedgerEntryFromManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadLedger,
      /from "\.\/platform_storage_kernel_proof_receipt_ref_reads_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceipt/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceipt,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceipt/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceipt,
      /PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceipt,
      /from "\.\/platform_storage_kernel_proof_receipt_ref_read_receipts_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryFromReceipt/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptLedger,
      /from "\.\/platform_storage_kernel_proof_receipt_ref_read_receipts_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptView,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptHeadViewFromEntries/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptView,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewFromEntries/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptView,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptView,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptView,
      /from "\.\/platform_storage_kernel_proof_views_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefsModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefsModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftAudit/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefsModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefFromView/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftAudit/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefs,
      /from "\.\/platform_storage_kernel_proof_views\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryFromManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger,
      /from "\.\/platform_storage_kernel_proof_views\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefTrustModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate/
    );
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (7)", () => {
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

    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefTrust,
      /from "\.\/platform_storage_kernel_proof_views_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotFromTrustGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
      /from "\.\/platform_storage_kernel_proof_view_reads_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpoint/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryFromSnapshot/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger,
      /from "\.\/platform_storage_kernel_proof_view_reads_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefRead,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefRead,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefRead,
      /from "\.\/platform_storage_kernel_proof_view_ref_snapshots\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpoint/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryFromManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger,
      /from "\.\/platform_storage_kernel_proof_view_reads_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
      /from "\.\/platform_storage_kernel_proof_receipts_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryFromReceipt/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger,
      /from "\.\/platform_storage_kernel_proof_receipts_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewFromEntries/
    );
  });
});
