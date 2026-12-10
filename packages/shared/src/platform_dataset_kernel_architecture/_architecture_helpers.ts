import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export { existsSync, join, readFileSync, readdirSync, relative, statSync };
export { PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS } from "../platform_dataset_kernel_registry.js";

export const PRODUCT_KERNEL_PRIMITIVES = [
  "platformDatasetKernelMetadata",
  "platformDatasetKernelReadModel",
  "platformDatasetKernelProviderAdapterManifests",
  "platformDatasetKernelGovernedDatasetView",
  "platformDatasetKernelLineageFromMetadata",
  "platformDatasetKernelLineageFromDataConnectionRows",
  "platformDatasetKernelLineageFromObjectProvider",
  "platformDatasetKernelLineageFromOntologyProjection",
  "platformDatasetKernelLineageFromProjectResourceFiles",
  "platformDatasetKernelActiveView",
  "platformDatasetKernelLineageFromRowEvents",
  "platformDatasetKernelSchemaGovernance",
  "platformDatasetKernelActiveViewFromDataConnectionRows",
  "platformDatasetKernelActiveViewFromProjectResourceFiles",
  "platformDatasetKernelSchemaGovernanceFromDataConnectionMirror",
  "platformDatasetKernelGovernedDatasetViewFromDataConnection",
  "platformMirrorKernelGovernanceFromDataConnection",
  "platformDatasetKernelRowEventFromDataConnectionMirror"
];

export const PRODUCT_KERNEL_INTERNAL_REFERENCES = [
  "PLATFORM_DATASET_KERNEL_CONTRACT",
  "PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS",
  "PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY",
  "PLATFORM_DATASET_KERNEL_VERSION",
  "PLATFORM_MIRROR_KERNEL_CONTRACT",
  "PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS",
  "PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY",
  "PLATFORM_MIRROR_KERNEL_VERSION"
];

export const PRODUCT_KERNEL_CATALOG_PRIMITIVES = [
  "platformDatasetKernelCatalog",
  "platformMirrorKernelCatalog",
  "platformStorageKernelCatalog"
];

export const PRODUCT_KERNEL_CATALOG_MEMBER_ACCESS_PATTERN = /kernelCatalog\??\.(dataset|mirror)\b/;
export const PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_SYMBOL_PATTERN =
  /\b(?:platformStorageKernelActiveView|PlatformStorageKernelActiveView)\w*/;
export const PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_IMPORT_PATTERN =
  /from\s+["'][^"']*platform_storage_kernel_active_view[^"']*["']/;
export const PRODUCT_STORAGE_KERNEL_SUBMODULE_IMPORT_PATTERN =
  /from\s+["'][^"']*platform_storage_kernel_[^"']*["']/;

export const PRODUCT_KERNEL_INTERNAL_IMPORT_PATTERN =
  /from\s+["'][^"']*(platform_kernel_catalog|platform_storage_kernel_(core|registry|catalog_contract|catalog_projection|contract_summary|projection|primitive_tables|system_tables|system_tables_model|transactions|transaction_ledger|transaction_ledger_model|transaction_view|transaction_view_model|transaction_rollback|transaction_rollback_model|transaction_refs|catalog|database|database_access|database_model|database_schema|database_governance|database_governance_access|database_governance_model|database_governance_promotion|database_governance_ledger|database_relation_graph|database_read_plan|database_read_result)|platform_(dataset|mirror)_kernel_(core|code|data_connection|execution_history|governed_actions|metadata|project_resources|registry|runtime|transaction_plan|transaction_relations|transaction_domains|transaction_values|transaction_proofs|transaction_lineage|transaction_lineage_refs|transaction_schema_governance|transaction_identity|transaction_source|transaction_active_view|transaction_row_events|transaction_metrics|transaction_temporal|utils|workflow_lineage))["']/;

export const SHARED_KERNEL_INTERNAL_IMPORT_PATTERN =
  /from\s+["']\.\/(platform_kernel_catalog|platform_storage_kernel_(core|registry|catalog_contract|catalog_projection|contract_summary|projection|primitive_tables|system_tables|system_tables_model|transactions|transaction_ledger|transaction_ledger_model|transaction_view|transaction_view_model|transaction_rollback|transaction_rollback_model|transaction_refs|catalog|database|database_access|database_assembly|database_model|database_schema|database_governance|database_governance_access|database_governance_model|database_governance_promotion|database_governance_ledger|database_relation_graph|database_read_plan|database_read_result)|platform_(dataset|mirror)_kernel_(core|code|data_connection|execution_history|governed_actions|metadata|project_resources|registry|runtime|transaction_plan|transaction_relations|transaction_domains|transaction_values|transaction_proofs|transaction_lineage|transaction_lineage_refs|transaction_schema_governance|transaction_identity|transaction_source|transaction_active_view|transaction_row_events|transaction_metrics|transaction_temporal|utils|workflow_lineage))\.js["']/;
export const SHARED_STORAGE_KERNEL_SUBMODULE_IMPORT_PATTERN =
  /from\s+["'](?:\.{1,2}\/)+platform_storage_kernel_[^"']*\.js["']/;

export const PROVIDER_RUNTIME_PRIMITIVES = [
  "platformDatasetKernelMetadata",
  "platformDatasetKernelReadModel",
  "platformDatasetKernelProviderAdapterManifests",
  "platformDatasetKernelMetadataFromProvider",
  "platformDatasetKernelReadModelFromProvider"
];

export const PROVIDER_INTERNAL_UTILS = [
  "platform_dataset_kernel_utils",
  "uniqueDatasetRefs",
  "uniqueSourceRefs",
  "uniqueStrings"
];

export const DATASET_KERNEL_PROVIDER_MODULES = [
  "platform_dataset_kernel_asset_graph.ts",
  "platform_dataset_kernel_code.ts",
  "platform_dataset_kernel_data_connection.ts",
  "platform_dataset_kernel_execution_history.ts",
  "platform_dataset_kernel_governed_actions.ts",
  "platform_dataset_kernel_marketplace.ts",
  "platform_dataset_kernel_metadata.ts",
  "platform_dataset_kernel_ontology_projection.ts",
  "platform_dataset_kernel_project_resources.ts",
  "platform_dataset_kernel_workflow_lineage.ts"
];

export const DATASET_KERNEL_MODULE_LINE_BUDGETS: Record<string, number> = {
  "platform_dataset_kernel.ts": 1000,
  "platform_dataset_kernel_asset_graph.ts": 1000,
  "platform_dataset_kernel_code.ts": 1000,
  "platform_dataset_kernel_core.ts": 1000,
  "platform_dataset_kernel_data_connection.ts": 1000,
  "platform_dataset_kernel_execution_history.ts": 1000,
  "platform_dataset_kernel_fixed_digest.ts": 1000,
  "platform_dataset_kernel_governed_actions.ts": 1000,
  "platform_dataset_kernel_marketplace.ts": 1000,
  "platform_dataset_kernel_metadata.ts": 1000,
  "platform_dataset_kernel_ontology_projection.ts": 1000,
  "platform_dataset_kernel_project_resources.ts": 1000,
  "platform_dataset_kernel_registry.ts": 1000,
  "platform_dataset_kernel_runtime.ts": 1000,
  "platform_dataset_kernel_transaction_active_view.ts": 1000,
  "platform_dataset_kernel_transaction_domains.ts": 1000,
  "platform_dataset_kernel_transaction_identity.ts": 1000,
  "platform_dataset_kernel_transaction_lineage.ts": 1000,
  "platform_dataset_kernel_transaction_lineage_refs.ts": 1000,
  "platform_dataset_kernel_transaction_metrics.ts": 1000,
  "platform_dataset_kernel_transaction_plan.ts": 1000,
  "platform_dataset_kernel_transaction_proofs.ts": 1000,
  "platform_dataset_kernel_transaction_relations.ts": 1000,
  "platform_dataset_kernel_transaction_row_events.ts": 1000,
  "platform_dataset_kernel_transaction_schema_governance.ts": 1000,
  "platform_dataset_kernel_transaction_source.ts": 1000,
  "platform_dataset_kernel_transaction_temporal.ts": 1000,
  "platform_dataset_kernel_transaction_values.ts": 1000,
  "platform_dataset_kernel_utils.ts": 1000,
  "platform_dataset_kernel_workflow_lineage.ts": 1000,
  "platform_kernel_catalog.ts": 1000,
  "platform_mirror_kernel.ts": 1000,
  "platform_mirror_kernel_core.ts": 1000,
  "platform_mirror_kernel_data_connection.ts": 1000,
  "platform_mirror_kernel_dataset_transactions.ts": 1000,
  "platform_mirror_kernel_registry.ts": 1000,
  "platform_mirror_kernel_runtime.ts": 1000,
  "platform_storage_kernel.ts": 1000,
  "platform_storage_kernel_core.ts": 1000,
  "platform_storage_kernel_registry.ts": 1000,
  "platform_storage_kernel_catalog_contract.ts": 1000,
  "platform_storage_kernel_catalog_projection.ts": 1000,
  "platform_storage_kernel_contract_summary.ts": 1000,
  "platform_storage_kernel_projection.ts": 1000,
  "platform_storage_kernel_transactions.ts": 1000,
  "platform_storage_kernel_transaction_views.ts": 1000,
  "platform_storage_kernel_transaction_refs.ts": 1000,
  "platform_storage_kernel_proof_active_views.ts": 1000,
  "platform_storage_kernel_proof_active_view_reads.ts": 1000,
  "platform_storage_kernel_primitive_tables.ts": 1000,
  "platform_storage_kernel_system_tables.ts": 1000,
  "platform_storage_kernel_catalog.ts": 1000,
  "platform_storage_kernel_database.ts": 1000,
  "platform_storage_kernel_database_access.ts": 1000,
  "platform_storage_kernel_database_assembly.ts": 1000,
  "platform_storage_kernel_database_read_plan.ts": 1000,
  "platform_storage_kernel_database_read_result.ts": 1000,
  "platform_storage_kernel_proof_receipt_ref_read_receipts.ts": 1000,
  "platform_storage_kernel_proof_read_receipts.ts": 1000,
  "platform_storage_kernel_proof_receipt_ref_snapshots.ts": 1000,
  "platform_storage_kernel_proof_receipt_ref_reads.ts": 1000,
  "platform_storage_kernel_proof_receipt_refs.ts": 1000,
  "platform_storage_kernel_proof_view_ref_snapshots.ts": 1000,
  "platform_storage_kernel_proof_view_reads.ts": 1000,
  "platform_storage_kernel_proof_view_refs.ts": 1000,
  "platform_storage_kernel_proof_views.ts": 1000,
  "platform_storage_kernel_proof_receipts.ts": 1000,
  "platform_storage_kernel_proof_surface_refs.ts": 1000,
  "platform_storage_kernel_read_surface.ts": 1000,
  "platform_storage_kernel_database_governance.ts": 1000,
  "platform_storage_kernel_database_governance_access.ts": 1000,
  "platform_storage_kernel_database_relation_graph.ts": 1000,
  "platform_storage_kernel_database_schema.ts": 1000
};

export const PLATFORM_KERNEL_TEST_LINE_BUDGETS: Record<string, number> = {
  "platform_dataset_kernel.test.ts": 1000,
  "platform_dataset_kernel_architecture.test.ts": 1000,
  "platform_dataset_kernel_architecture/_architecture_helpers.ts": 1000,
  "platform_dataset_kernel_architecture/budgets.test.ts": 1000,
  "platform_dataset_kernel_architecture/product_boundaries.test.ts": 1000,
  "platform_dataset_kernel_architecture/provider_runtime.test.ts": 1000,
  "platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts": 1000,
  "platform_dataset_kernel_architecture/public_surfaces.test.ts": 1000,
  "platform_dataset_kernel_architecture/storage_public_surface_expectations.ts": 1000,
  "platform_dataset_kernel_architecture/storage_catalog_contract_core.test.ts": 1000,
  "platform_dataset_kernel_architecture/storage_catalog_contract_database.test.ts": 1000,
  "platform_dataset_kernel_architecture/storage_catalog_contract_governance.test.ts": 1000,
  "platform_dataset_kernel_architecture/storage_catalog_contract_proof_chain.test.ts": 1000,
  "platform_dataset_kernel_architecture/storage_facade.test.ts": 1000,
  "platform_dataset_kernel_contract/_contract_helpers.ts": 1000,
  "platform_dataset_kernel_contract/catalog_coverage.test.ts": 1000,
  "platform_dataset_kernel_contract/data_connection.test.ts": 1000,
  "platform_dataset_kernel_contract/kernel_contract.test.ts": 1000,
  "platform_dataset_kernel_contract/project_resources.test.ts": 1000,
  "platform_dataset_kernel_contract/provider_lineage.test.ts": 1000,
  "platform_dataset_kernel_contract/public_catalog_context.ts": 1000,
  "platform_dataset_kernel_contract/public_catalogs_01.test.ts": 1000,
  "platform_dataset_kernel_contract/public_catalogs_02.test.ts": 1000,
  "platform_dataset_kernel_contract/public_catalogs_03.test.ts": 1000,
  "platform_dataset_kernel_contract/public_catalogs_04.test.ts": 1000,
  "platform_dataset_kernel_contract/public_catalogs_storage_database.test.ts": 1000,
  "platform_dataset_kernel_contract/runtime_read_models.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_active_view.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_audit.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_foreign_keys.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_identity.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_lineage.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_metrics.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_operations.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_payload.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_providers.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_row_events.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_schema_governance.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_source.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_status.test.ts": 1000,
  "platform_dataset_kernel_contract/transaction_projection_temporal.test.ts": 1000,
  "platform_storage_kernel/database_graph.test.ts": 1000,
  "platform_storage_kernel/database_expectations.ts": 1000,
  "platform_storage_kernel/database_integrity.test.ts": 1000,
  "platform_storage_kernel/database_read_plans.test.ts": 1000,
  "platform_storage_kernel/database_read_results.test.ts": 1000,
  "platform_storage_kernel/fixtures.ts": 1000,
  "platform_storage_kernel/projection_catalog.test.ts": 1000,
  "platform_storage_kernel/read_surface_fixtures.ts": 1000,
  "platform_storage_kernel/read_surface_refs.test.ts": 1000,
  "platform_storage_kernel/read_surfaces.test.ts": 1000,
  "platform_storage_kernel/ref_update_ledgers.test.ts": 1000,
  "platform_storage_kernel/rollback_manifests.test.ts": 1000,
  "platform_storage_kernel/transaction_ledgers.test.ts": 1000,
  "platform_storage_kernel/transaction_records.test.ts": 1000,
  "platform_storage_kernel/transaction_refs.test.ts": 1000,
  "platform_storage_kernel/transaction_views.test.ts": 1000,
  "platform_storage_kernel/trust_gates.test.ts": 1000,
};

export const PLATFORM_CORE_RUNTIME_SYSTEM_TEST_LINE_BUDGETS: Record<string, number> = {
  "global_search.test.ts": 1000,
  "runtime_summary.test.ts": 1000,
  "test_support.ts": 1000
};

export const PLATFORM_DATASET_KERNEL_PERSISTENCE_TEST_LINE_BUDGETS: Record<string, number> = {
  "platform_dataset_kernel_commit_gateway.test.ts": 1000,
  "platform_dataset_kernel_publish_inventory_projection.test.ts": 1000,
  "platform_dataset_kernel_read_planner.test.ts": 1000,
  "platform_dataset_kernel_repair_docket.test.ts": 1000,
  "platform_dataset_kernel_repair_dispatcher.test.ts": 1000,
  "platform_dataset_kernel_repair_dispatcher_ledger.test.ts": 1000,
  "platform_dataset_kernel_repair_dispatcher_projection.test.ts": 1000,
  "platform_dataset_kernel_repair_review_external_reference.test.ts": 1000,
  "platform_dataset_kernel_repair_review_lifecycle.test.ts": 1000,
  "platform_dataset_kernel_projection_reader.test.ts": 1000,
  "platform_dataset_kernel_projection_reader_temporal.test.ts": 1000,
  "platform_dataset_kernel_projection_reader_current_view.test.ts": 1000,
  "platform_dataset_kernel_projection_reader_identity_transaction.test.ts": 1000,
  "platform_dataset_kernel_projection_reader_ledger_consistency.test.ts": 1000,
  "platform_dataset_kernel_projection_reader_schema.test.ts": 1000
};

export const PLATFORM_DATASET_KERNEL_ROUTE_TEST_LINE_BUDGETS: Record<string, number> = {
  "persistence/persistence_dataset_kernel_repair_review.test.ts": 1000,
  "persistence/persistence_dataset_kernel_repair_review_transitions.test.ts": 1000
};

export const DATASET_KERNEL_MIRROR_OWNERSHIP_PRIMITIVES = [
  "PLATFORM_MIRROR_KERNEL_VERSION",
  "PLATFORM_MIRROR_KERNEL_CONTRACT",
  "data_connection_source_mirror"
];

export const PRODUCT_SURFACE_ROOTS = [
  join("apps", "api", "src"),
  join("apps", "foundry-web", "src"),
  join("packages", "agent", "src")
];

export const KERNEL_INTERNAL_MODULE_PREFIXES = [
  "platform_dataset_kernel",
  "platform_mirror_kernel",
  "platform_kernel_catalog",
  "platform_storage_kernel",
  "platform_storage_kernel_catalog"
];

export const READ_MODEL_EXPORTS_BY_PROVIDER: Record<string, string[]> = {
  project_resource_files: [
    "platformDatasetKernelReadModelFromProjectResourceFiles",
    "platformDatasetKernelReadModelFromProjectResourceFileBranches",
    "platformDatasetKernelReadModelFromProjectResourceFileTransactions"
  ],
  data_connection_mirror: [
    "platformDatasetKernelReadModelFromDataConnectionRows",
    "platformDatasetKernelReadModelFromDataConnectionGovernedDataset",
    "platformDatasetKernelReadModelFromDataConnectionRowEvents",
    "platformDatasetKernelReadModelFromDataConnectionMirrorGovernance"
  ],
  data_connection_writeback: ["platformDatasetKernelReadModelFromDataConnectionWriteBackProposals"],
  object_index: [
    "platformDatasetKernelReadModelFromObjectIndexRecords",
    "platformDatasetKernelReadModelFromObjectProviders"
  ],
  global_search: ["platformDatasetKernelReadModelFromGlobalSearchResults"],
  ontology_projection: ["platformDatasetKernelReadModelFromOntologyProjectionResources"],
  marketplace_installation: ["platformDatasetKernelReadModelFromMarketplaceInstallations"],
  action_write_proposal: [
    "platformDatasetKernelReadModelFromActionWriteProposals",
    "platformDatasetKernelReadModelFromActionWriteExecutionOutbox"
  ],
  asset_graph: ["platformDatasetKernelReadModelFromAssetGraphNodes"],
  workflow_lineage: [
    "platformDatasetKernelReadModelFromWorkflowLineageGraph",
    "platformDatasetKernelReadModelFromWorkflowLineageRelationships"
  ],
  code_repository: ["platformDatasetKernelReadModelFromCodeRepositories"],
  logic_run_history: [
    "platformDatasetKernelReadModelFromLogicRuns",
    "platformDatasetKernelReadModelFromLogicEvalRuns",
    "platformDatasetKernelReadModelFromLogicRunAndEvalHistory"
  ],
  agent_run_history: ["platformDatasetKernelReadModelFromAgentRuns"]
};

export const WRITE_PROJECTION_SCHEMA_GOVERNANCE_BY_PROVIDER_MODULE: Record<string, string[]> = {
  "platform_dataset_kernel_asset_graph.ts": ["platformDatasetKernelWriteProjectionFromAssetGraphSnapshot"],
  "platform_dataset_kernel_data_connection.ts": [
    "platformDatasetKernelWriteProjectionFromDataConnectionMirror"
  ],
  "platform_dataset_kernel_execution_history.ts": [
    "platformDatasetKernelWriteProjectionFromLogicRun",
    "platformDatasetKernelWriteProjectionFromLogicEvalRun",
    "platformDatasetKernelWriteProjectionFromAgentRun"
  ],
  "platform_dataset_kernel_governed_actions.ts": [
    "platformDatasetKernelWriteProjectionFromActionWriteProposal",
    "platformDatasetKernelWriteProjectionFromActionWriteExecutionOutbox"
  ],
  "platform_dataset_kernel_code.ts": ["platformDatasetKernelWriteProjectionFromCodeRepositories"],
  "platform_dataset_kernel_marketplace.ts": [
    "platformDatasetKernelWriteProjectionFromMarketplaceInstallations"
  ],
  "platform_dataset_kernel_metadata.ts": [
    "platformDatasetKernelWriteProjectionFromObjectIndexRebuild",
    "platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot"
  ],
  "platform_dataset_kernel_ontology_projection.ts": [
    "platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild"
  ],
  "platform_dataset_kernel_workflow_lineage.ts": [
    "platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild",
    "platformDatasetKernelWriteProjectionFromWorkflowLineageMutation"
  ]
};

export function sourceFiles(root: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(root)) {
    const path = join(root, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      files.push(...sourceFiles(path));
      continue;
    }
    if ((entry.endsWith(".ts") || entry.endsWith(".tsx")) && !entry.endsWith(".test.ts") && !entry.endsWith(".test.tsx")) {
      files.push(path);
    }
  }
  return files;
}

export function sourceLineCount(source: string): number {
  const trimmed = source.trimEnd();
  return trimmed ? trimmed.split(/\r?\n/).length : 0;
}

const STORAGE_KERNEL_ARCHITECTURE_SOURCE_PATHS = {
  storageCatalog: ["packages", "shared", "src", "platform_storage_kernel_catalog.ts"],
  storageCatalogContract: ["packages", "shared", "src", "platform_storage_kernel_catalog_contract.ts"],
  storageCatalogProjection: ["packages", "shared", "src", "platform_storage_kernel_catalog_projection.ts"],
  storageProjection: ["packages", "shared", "src", "platform_storage_kernel_projection.ts"],
  storageProjectionModel: ["packages", "shared", "src", "platform_storage_kernel_projection.ts"],
  storageTransactions: ["packages", "shared", "src", "platform_storage_kernel_transactions.ts"],
  storageTransactionsModel: ["packages", "shared", "src", "platform_storage_kernel_transactions.ts"],
  storageTransactionLedger: ["packages", "shared", "src", "platform_storage_kernel_transactions.ts"],
  storageTransactionLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_transactions.ts"],
  storageTransactionView: ["packages", "shared", "src", "platform_storage_kernel_transaction_views.ts"],
  storageTransactionViewModel: ["packages", "shared", "src", "platform_storage_kernel_transaction_views.ts"],
  storageTransactionRollback: ["packages", "shared", "src", "platform_storage_kernel_transaction_views.ts"],
  storageTransactionRollbackModel: ["packages", "shared", "src", "platform_storage_kernel_transaction_views.ts"],
  storageTransactionRefs: ["packages", "shared", "src", "platform_storage_kernel_transaction_refs.ts"],
  storageTransactionRefsModel: ["packages", "shared", "src", "platform_storage_kernel_transaction_refs.ts"],
  storageActiveView: ["packages", "shared", "src", "platform_storage_kernel_proof_active_views.ts"],
  storageActiveViewModel: ["packages", "shared", "src", "platform_storage_kernel_proof_active_views.ts"],
  storageActiveViewLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_active_views.ts"],
  storageActiveViewLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_active_views.ts"],
  storageActiveViewRead: ["packages", "shared", "src", "platform_storage_kernel_proof_active_view_reads.ts"],
  storageActiveViewReadModel: ["packages", "shared", "src", "platform_storage_kernel_proof_active_view_reads.ts"],
  storageActiveViewReadLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_active_view_reads.ts"],
  storageActiveViewReadLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_active_view_reads.ts"],
  storageActiveViewReadReceiptLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_read_receipts.ts"],
  storageActiveViewReadReceiptLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_read_receipts.ts"],
  storageActiveViewReadReceiptView: ["packages", "shared", "src", "platform_storage_kernel_proof_read_receipts.ts"],
  storageActiveViewReadReceiptViewModel: ["packages", "shared", "src", "platform_storage_kernel_proof_read_receipts.ts"],
  storageActiveViewReadReceiptRefs: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_refs.ts"],
  storageActiveViewReadReceiptRefsModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_refs.ts"],
  storageActiveViewReadReceiptRefUpdateLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_refs.ts"],
  storageActiveViewReadReceiptRefUpdateLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_refs.ts"],
  storageActiveViewReadReceiptRefTrust: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_refs.ts"],
  storageActiveViewReadReceiptRefTrustModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_refs.ts"],
  storageActiveViewReadReceiptRefSnapshot: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefSnapshotModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefSnapshotLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefSnapshotLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefRead: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_reads.ts"],
  storageActiveViewReadReceiptRefReadModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_reads.ts"],
  storageActiveViewReadReceiptRefReadLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_reads.ts"],
  storageActiveViewReadReceiptRefReadLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_reads.ts"],
  storageActiveViewReadReceiptRefReadReceipt: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_read_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_read_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_read_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipt_ref_read_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptView: ["packages", "shared", "src", "platform_storage_kernel_proof_views.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewModel: ["packages", "shared", "src", "platform_storage_kernel_proof_views.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefs: ["packages", "shared", "src", "platform_storage_kernel_proof_view_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefsModel: ["packages", "shared", "src", "platform_storage_kernel_proof_view_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_view_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_view_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefTrust: ["packages", "shared", "src", "platform_storage_kernel_proof_view_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefTrustModel: ["packages", "shared", "src", "platform_storage_kernel_proof_view_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefSnapshot: ["packages", "shared", "src", "platform_storage_kernel_proof_view_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotModel: ["packages", "shared", "src", "platform_storage_kernel_proof_view_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_view_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_view_ref_snapshots.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefRead: ["packages", "shared", "src", "platform_storage_kernel_proof_view_reads.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadModel: ["packages", "shared", "src", "platform_storage_kernel_proof_view_reads.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_view_reads.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_view_reads.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceipt: ["packages", "shared", "src", "platform_storage_kernel_proof_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView: ["packages", "shared", "src", "platform_storage_kernel_proof_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewModel: ["packages", "shared", "src", "platform_storage_kernel_proof_receipts.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefs: ["packages", "shared", "src", "platform_storage_kernel_proof_surface_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefsModel: ["packages", "shared", "src", "platform_storage_kernel_proof_surface_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedger: ["packages", "shared", "src", "platform_storage_kernel_proof_surface_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerModel: ["packages", "shared", "src", "platform_storage_kernel_proof_surface_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrust: ["packages", "shared", "src", "platform_storage_kernel_proof_surface_refs.ts"],
  storageActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustModel: ["packages", "shared", "src", "platform_storage_kernel_proof_surface_refs.ts"],
  storageReadSurface: ["packages", "shared", "src", "platform_storage_kernel_read_surface.ts"],
  storageReadSurfaceModel: ["packages", "shared", "src", "platform_storage_kernel_read_surface.ts"],
  storageReadSurfaceRefs: ["packages", "shared", "src", "platform_storage_kernel_read_surface.ts"],
  storageReadSurfaceRefsModel: ["packages", "shared", "src", "platform_storage_kernel_read_surface.ts"],
  storagePrimitiveTables: ["packages", "shared", "src", "platform_storage_kernel_primitive_tables.ts"],
  storageSystemTables: ["packages", "shared", "src", "platform_storage_kernel_system_tables.ts"],
  storageSystemTablesModel: ["packages", "shared", "src", "platform_storage_kernel_system_tables.ts"],
  storageDatabaseModel: ["packages", "shared", "src", "platform_storage_kernel_database_assembly.ts"],
  storageDatabaseAssembly: ["packages", "shared", "src", "platform_storage_kernel_database_assembly.ts"],
  storageDatabaseAccess: ["packages", "shared", "src", "platform_storage_kernel_database_access.ts"],
  storageDatabaseReadPlan: ["packages", "shared", "src", "platform_storage_kernel_database_read_plan.ts"],
  storageDatabaseReadResult: ["packages", "shared", "src", "platform_storage_kernel_database_read_result.ts"],
  storageDatabaseSchema: ["packages", "shared", "src", "platform_storage_kernel_database_schema.ts"],
  storageDatabaseSchemaModel: ["packages", "shared", "src", "platform_storage_kernel_database_schema.ts"],
  storageDatabaseConstraintIntegrity: ["packages", "shared", "src", "platform_storage_kernel_database_assembly.ts"],
  storageDatabaseConstraintIntegrityModel: ["packages", "shared", "src", "platform_storage_kernel_database_assembly.ts"],
  storageDatabaseGovernance: ["packages", "shared", "src", "platform_storage_kernel_database_governance.ts"],
  storageDatabaseGovernanceModel: ["packages", "shared", "src", "platform_storage_kernel_database_governance.ts"],
  storageDatabaseGovernancePromotion: ["packages", "shared", "src", "platform_storage_kernel_database_governance.ts"],
  storageDatabaseGovernanceLedger: ["packages", "shared", "src", "platform_storage_kernel_database_governance.ts"],
  storageDatabaseRelationGraph: ["packages", "shared", "src", "platform_storage_kernel_database_relation_graph.ts"],
  storageDatabaseRelationGraphModel: ["packages", "shared", "src", "platform_storage_kernel_database_relation_graph.ts"],
  storageDatabaseRelationGraphDrift: ["packages", "shared", "src", "platform_storage_kernel_database_relation_graph.ts"],
  storageDatabaseSchemaDrift: ["packages", "shared", "src", "platform_storage_kernel_database_schema.ts"],
  coreRuntimeSystem: ["apps", "api", "src", "presets", "core", "platform_core_runtime_system.ts"]
} as const;

type StorageKernelArchitectureSourceKey = keyof typeof STORAGE_KERNEL_ARCHITECTURE_SOURCE_PATHS;

export function storageKernelCatalogArchitectureSources(): Record<StorageKernelArchitectureSourceKey, string> {
  const sources = {} as Record<StorageKernelArchitectureSourceKey, string>;
  for (const key of Object.keys(STORAGE_KERNEL_ARCHITECTURE_SOURCE_PATHS) as StorageKernelArchitectureSourceKey[]) {
    sources[key] = readFileSync(join(process.cwd(), ...STORAGE_KERNEL_ARCHITECTURE_SOURCE_PATHS[key]), "utf8");
  }
  return sources;
}
