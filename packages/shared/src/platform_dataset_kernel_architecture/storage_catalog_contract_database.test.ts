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
  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (8)", () => {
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
      storageReadSurfaceRefs,
      storageReadSurfaceRefsModel,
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
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
      /from "\.\/platform_storage_kernel_proof_receipts_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefsModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs,
      /from "\.\/platform_storage_kernel_proof_surface_refs_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryFromManifest/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger,
      /from "\.\/platform_storage_kernel_proof_surface_refs_model\.js"/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustModel,
      /export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate/
    );
    assert.match(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrust,
      /function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate/
    );
    assert.doesNotMatch(
      storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrust,
      /from "\.\/platform_storage_kernel_proof_surface_refs_model\.js"/
    );
    assert.match(storageReadSurfaceModel, /export interface PlatformStorageKernelReadSurface/);
    assert.match(storageReadSurfaceModel, /PlatformStorageKernelReadSurfaceContractVersion/);
    assert.match(storageReadSurfaceModel, /PlatformStorageKernelReadSurfaceInputField/);
    assert.match(storageReadSurfaceModel, /PlatformStorageKernelReadSurfaceOutputField/);
    assert.match(storageReadSurfaceModel, /PlatformStorageKernelReadSurfaceRefOutputField/);
    assert.match(storageReadSurfaceModel, /export interface PlatformStorageKernelReadSurfaceRuntimeSummary/);
    assert.match(storageReadSurface, /PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION/);
    assert.match(storageReadSurface, /function platformStorageKernelReadSurface/);
    assert.match(storageReadSurface, /function platformStorageKernelReadSurfaceRuntimeSummary/);
    assert.match(storageReadSurface, /summaryDigest:\s*platformStorageKernelReadSurfaceRuntimeSummaryDigest\(summary\)/);
    assert.match(storageReadSurface, /requiredInputFields:\s*\["proofGate", "proofView", "surfaceId", "readerId", "generatedAt"\]/);
    assert.match(storageReadSurface, /refOutputFields:\s*\["readSurfaceRefId", "readSurfaceRefDigest"\]/);
    assert.match(storageReadSurface, /blockerTypes:\s*\["proof_gate_blocked", "proof_view_not_ready", "proof_gate_view_mismatch"\]/);
    assert.doesNotMatch(storageReadSurface, /from "\.\/platform_storage_kernel_read_surface_model\.js"/);
    assert.match(storageReadSurface, /proofGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate/);
    assert.match(storageReadSurfaceRefsModel, /export interface PlatformStorageKernelReadSurfaceRefRecord/);
    assert.match(storageReadSurfaceRefsModel, /export interface PlatformStorageKernelReadSurfaceRefDriftAudit/);
    assert.match(storageReadSurfaceRefsModel, /export interface PlatformStorageKernelReadSurfaceRefUpdateBlocker/);
    assert.match(storageReadSurfaceRefsModel, /export interface PlatformStorageKernelReadSurfaceRefUpdateManifest/);
    assert.match(storageReadSurfaceRefs, /function platformStorageKernelReadSurfaceRefFromSurface/);
    assert.match(storageReadSurfaceRefs, /function platformStorageKernelReadSurfaceRefDriftAudit/);
    assert.match(storageReadSurfaceRefs, /function platformStorageKernelReadSurfaceRefUpdateManifest/);
    assert.doesNotMatch(storageReadSurfaceRefs, /from "\.\/platform_storage_kernel_read_surface_model\.js"/);
    assert.match(storagePrimitiveTables, /mode:\s*"read_model_projection"/);
    assert.match(storageProjection, /record\.tableId !== table\.id/);
    assert.match(storageProjection, /duplicateRecordIds/);
    assert.match(storageProjection, /recordIndexCount/);
    assert.match(storageProjection, /actualTableId/);
    assert.match(storageProjection, /missingMemberCount/);
    assert.match(storageProjection, /missingProviderCount/);
    assert.match(storageProjection, /missingPayloadCount/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (9)", () => {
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

    assert.match(storageProjection, /invalidMemberCount/);
    assert.match(storageProjection, /invalidProviderCount/);
    assert.match(storageProjection, /invalidProviderMemberCount/);
    assert.match(storagePrimitiveTables, /providerMembers/);
    assert.match(storageProjection, /issueIndexCount:\s*totals\.issues\.length/);
    assert.doesNotMatch(storageProjection, /from "\.\/platform_storage_kernel_projection_model\.js"/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelTransactionRecord/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelTransactionLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelTransactionView/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelTransactionRollbackManifest/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelTransactionRefRecord/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelTransactionRefUpdateLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewTrustGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewSnapshot/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewSnapshotReconciliationGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewSnapshotLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadManifest/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceipt/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptView/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptViewReconciliationGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefRecord/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefTrustGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefSnapshot/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadManifest/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceipt/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (10)", () => {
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

    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelReadSurface/);
    assert.doesNotMatch(storageDatabaseModel, /PlatformStorageKernelReadSurfaceRef/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelTransactionFromDatasetTransaction/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelTransactionFromRollbackManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelTransactionLedgerEntryFromRecord/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelTransactionViewFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelTransactionRollbackManifestFromView/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelTransactionRefFromView/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelTransactionRefUpdateLedgerEntryFromManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewTrustGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewSnapshotFromTrustGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewSnapshotReconciliationGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewSnapshotLedgerEntryFromSnapshot/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGateFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceipt/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadLedgerEntryFromManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadLedgerCheckpointReconciliationGateFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptLedgerEntryFromReceipt/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGateFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptViewFromEntries/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (11)", () => {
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

    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptViewReconciliationGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefFromView/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefUpdateManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryFromManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefTrustGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefSnapshotFromTrustGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryFromSnapshot/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadLedgerEntryFromManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceipt/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryFromReceipt/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefFromView/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryFromManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotFromTrustGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryFromSnapshot/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryFromManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryFromReceipt/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewFromEntries/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryFromManifest/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate/);
    assert.doesNotMatch(storageCatalog, /platformStorageKernelReadSurface/);
    assert.match(storageCatalogProjection, /projectionIntegrity\.status === "ready"/);
    assert.match(storageSystemTables, /columnCount:\s*relationColumns\.length/);
    assert.match(storageCatalog, /systemTableCount:\s*systemTables\.length/);
    assert.match(storageCatalog, /primitiveTableCount:\s*primitiveTables\.length/);
    assert.match(storageCatalog, /platformStorageKernelPrimitiveTables\(\{/);
    assert.match(storageCatalog, /platformStorageKernelCatalogCapabilities\(\{/);
    assert.match(storageCatalogProjection, /function platformStorageKernelCatalogCoverage/);
    assert.match(storageCatalogProjection, /function platformStorageKernelCatalogStatus/);
    assert.match(storageCatalogProjection, /function platformStorageKernelCatalogCapabilities/);
  });

  it("keeps StorageKernel system-table cataloging on the shared catalog primitive (12)", () => {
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

    assert.match(storageCatalog, /database,/);
    assert.match(storageCatalog, /schemaBaseline,/);
    assert.match(storageCatalog, /schemaDrift,/);
    assert.match(storageCatalog, /expectedDatabaseSchemaBaseline/);
    assert.match(storageCatalog, /expectedDatabaseSchemas/);
    assert.match(storageCatalog, /platformStorageKernelDatabaseSchemaBaselineFromDatabase/);
    assert.match(storageCatalog, /platformStorageKernelDatabaseSchemaDriftAuditFromDatabase/);
    assert.match(storageDatabaseAssembly, /tableIds:\s*tables\.map/);
    assert.match(storageDatabaseAssembly, /systemTableIds:\s*input\.systemTables\.map/);
    assert.match(storageDatabaseAssembly, /primitiveTableIds:\s*input\.primitiveTables\.map/);
    assert.match(storageDatabaseAssembly, /tableIndex,/);
    assert.match(storageDatabaseSchema, /function platformStorageKernelDatabaseTableSchema/);
    assert.match(storageDatabaseSchema, /function platformStorageKernelDatabaseColumnIndex/);
    assert.match(storageDatabaseSchema, /function platformStorageKernelDatabaseConstraintIndex/);
    assert.match(storageDatabaseSchema, /function platformStorageKernelDatabaseIndexCatalog/);
    assert.match(storageDatabaseSchema, /function platformStorageKernelDatabaseIndexId/);
    assert.match(storageDatabaseSchema, /function platformStorageKernelDatabaseTableSchemaEntry/);
    assert.match(storageDatabaseSchema, /function platformStorageKernelDatabaseTableSchemaDigest/);
    assert.match(storageDatabaseSchemaModel, /export type PlatformStorageKernelDatabaseSchemaId/);
    assert.match(storageDatabaseSchemaModel, /export interface PlatformStorageKernelDatabaseTableSchemaEntry/);
    assert.match(storageDatabaseSchemaModel, /export interface PlatformStorageKernelDatabaseSchemaBaseline/);
    assert.match(storageDatabaseSchemaModel, /export interface PlatformStorageKernelDatabaseSchemaDriftAudit/);
    assert.match(storageDatabaseSchemaModel, /export interface PlatformStorageKernelDatabaseSchemaDriftIssue/);
    assert.doesNotMatch(storageDatabaseSchema, /from "\.\/platform_storage_kernel_database_schema_model\.js"/);
    assert.match(storageDatabaseSchema, /kind:\s*"foreign_key"/);
    assert.match(storageDatabaseSchema, /referencedTableId/);
    assert.match(storageDatabaseSchema, /columnIndex,/);
    assert.match(storageDatabaseSchema, /columnIds,/);
    assert.match(storageDatabaseSchema, /constraintIndex,/);
    assert.match(storageDatabaseSchema, /constraintIds:/);
    assert.match(storageDatabaseSchema, /indexCatalog,/);
    assert.match(storageDatabaseSchema, /indexIds:/);
    assert.match(storageDatabaseSchema, /schemaDigest/);
    assert.match(storageDatabaseAssembly, /primaryKeyIndex:\s*Object\.fromEntries/);
    assert.match(storageDatabaseAssembly, /constraintIntegrity/);
    assert.match(storageDatabaseAssembly, /platformStorageKernelDatabaseConstraintIntegrityAuditFromTables/);
    assert.match(storageDatabaseAssembly, /indexCatalog:\s*Object\.fromEntries/);
  });
});
