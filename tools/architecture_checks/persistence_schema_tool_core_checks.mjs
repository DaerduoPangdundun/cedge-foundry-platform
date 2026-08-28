import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sourceWithoutComments } from './persistence_checks_shared.mjs';

export const storageStatusDiagnosticFiles = [
  "tools/database/check_foundry_platform_db_storage.mjs",
  "tools/database/check_foundry_platform_db_storage_cli.mjs",
  "tools/database/check_foundry_platform_db_storage_data_connection.mjs",
  "tools/database/check_foundry_platform_db_storage_docker.mjs",
  "tools/database/check_foundry_platform_db_storage_footprint.mjs",
  "tools/database/check_foundry_platform_db_storage_host.mjs",
  "tools/database/check_foundry_platform_db_storage_object_index.mjs",
  "tools/database/check_foundry_platform_db_storage_project_files.mjs",
  "tools/database/check_foundry_platform_db_storage_summary.mjs",
  "tools/database/check_foundry_platform_db_storage_temp_io.mjs",
  "tools/database/check_foundry_platform_db_storage_wal.mjs"
];

export async function readStorageStatusDiagnosticSource(root) {
  const sources = await Promise.all(storageStatusDiagnosticFiles.map(async (file) =>
    sourceWithoutComments(await readFile(join(root, file), "utf8"))
  ));
  return sources.join("\n");
}

export async function checkPostgresSchemaToolCore(root, errors) {
  const tempIoFile = "tools/database/check_foundry_platform_db_storage_temp_io.mjs";
  const tempIoSource = sourceWithoutComments(await readFile(join(root, tempIoFile), "utf8"));
  for (const token of [
    "total_stats_started_at",
    "statementAttributionAvailable",
    "statementAttributionWindowSkewMs",
    "temp_io_attribution_windows_misaligned",
    "normalizedStatements.reduce",
    "shared_preload_libraries",
    "transactionSavepoint",
    "rollback to savepoint",
    "release savepoint"
  ]) {
    if (!tempIoSource.includes(token)) {
      errors.push(`${tempIoFile}: temporary I/O attribution must compare aligned statistics epochs and sum per-query normalized rates (${token})`);
    }
  }
  const tempIoTestFile = "tools/database/check_foundry_platform_db_storage_temp_io.test.mjs";
  const tempIoTestSource = sourceWithoutComments(await readFile(join(root, tempIoTestFile), "utf8"));
  for (const token of [
    "temp I/O attribution rejects totals from mismatched statistics epochs",
    "temp_io_attribution_windows_misaligned",
    "statementAttributedRatio, null",
    "does not query an installed extension that was not preloaded",
    "rolls back an optional statement failure to its savepoint"
  ]) {
    if (!tempIoTestSource.includes(token)) {
      errors.push(`${tempIoTestFile}: temporary I/O tests must reject attribution across mismatched statistics epochs (${token})`);
    }
  }
  const file = "tools/database/apply_foundry_platform_db_schema.mjs";
  const source = sourceWithoutComments(await readFile(join(root, file), "utf8"));
  for (const token of [
    "SCHEMA_FILE_PATTERN",
    "SCHEMA_MANIFEST_FILENAME",
    "loadSchemaBaselineModuleFilenames",
    "retiredModules",
    "never executes retired module SQL",
    "Invalid retired PostgreSQL schema baseline module",
    "PostgreSQL schema baseline module mismatch",
    "SCHEMA_LOCK_KEY",
    "pg_advisory_lock",
    "schemaChecksum",
    "checksum",
    "--rebuild",
    "--acknowledge-data-reset",
    "--rebuild-protection-evidence",
    "--migration-protection-evidence",
    "--acknowledge-maintenance-window",
    "verifySchemaRebuildProtection",
    "lockAndVerifyCurrentRebuildState",
    "transactionManaged",
    "protectedTransactionOpen",
    "pendingSchemaCount",
    "every baseline module is executed",
    "status = 'applied'",
    "status = 'failed'",
    "platform_schema_baseline"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: database schema apply CLI must match runtime schema safety semantics (${token})`);
    }
  }
  const rebuildProtectionFile = "tools/database/foundry_platform_db_schema_rebuild_protection.mjs";
  const rebuildProtectionSource = sourceWithoutComments(await readFile(join(root, rebuildProtectionFile), "utf8"));
  for (const token of [
    "all-base-tables",
    "sourceDatabaseSystemIdentifier",
    "lockAndVerifyCurrentRebuildState",
    "in access exclusive mode",
    "table inventory changed after backup verification",
    "row-jsonb-md5-sum-xor-v1",
    "table content changed after backup verification"
  ]) {
    if (!rebuildProtectionSource.includes(token)) {
      errors.push(`${rebuildProtectionFile}: destructive schema rebuilds must be evidence-bound, write-fenced, and atomically rechecked (${token})`);
    }
  }
  const statusFile = "tools/database/check_foundry_platform_db_schema.mjs";
  const statusSource = sourceWithoutComments(await readFile(join(root, statusFile), "utf8"));
  for (const token of [
    "platform_schema_baseline",
    "SCHEMA_FILE_PATTERN",
    "SCHEMA_MANIFEST_FILENAME",
    "loadSchemaBaselineModuleFilenames",
    "loadSchemaBaselineManifest",
    "retiredModules",
    "retiredInDatabase",
    "retiredMismatched",
    "review_retired_schema_baseline_drift",
    "PostgreSQL schema baseline module mismatch",
    "schemaChecksum",
    "printHelp",
    "--help",
    "--repair-plan",
    "buildSchemaBaselineRepairPlan",
    "db:schema:status:test",
    "db:schema:repair-plan",
    "without connecting to PostgreSQL",
    "db:persistence:check",
    "Exit codes:",
    "resolveRepoRoot",
    "apps\", \"api\", \"schema\", \"baseline",
    "Unable to resolve repository root",
    "begin transaction read only",
    "rollback",
    "missing_table",
    "summary",
    "matched.length",
    "mismatched",
    "missingInDatabase",
    "extraInDatabase",
    "review_schema_baseline_drift",
    "statusCorrectionSql",
    "review artifact only",
    "Does not modify schema",
    "process.exitCode = 1"
  ]) {
    if (!statusSource.includes(token)) {
      errors.push(`${statusFile}: database schema status CLI must remain read-only and report schema drift (${token})`);
    }
  }
  const statusTestFile = "tools/database/check_foundry_platform_db_schema.test.mjs";
  const statusTestSource = sourceWithoutComments(await readFile(join(root, statusTestFile), "utf8"));
  for (const token of [
    "resolveRepoRoot",
    "apps\", \"api\"",
    "compareSchemaBaseline",
    "buildSchemaBaselineRepairPlan",
    "missing_table",
    "checksum and status drift",
    "missing and extra baseline rows",
    "checksum-pinned retired database rows",
    "unsafe retirement metadata",
    "review-only checksum repair options",
    "summary"
  ]) {
    if (!statusTestSource.includes(token)) {
      errors.push(`${statusTestFile}: schema status comparison tests must cover summary and drift categories (${token})`);
    }
  }
  const indexStatusFile = "tools/database/check_foundry_platform_db_indexes.mjs";
  const indexStatusSource = sourceWithoutComments(await readFile(join(root, indexStatusFile), "utf8"));
  for (const token of [
    "criticalPostgresIndexes",
    "compareIndexCoverage",
    "buildIndexRepairPlan",
    "validateCriticalIndexDefinitions",
    "Invalid critical PostgreSQL index definitions",
    "duplicate critical index definition",
    "canonical createSql table mismatch",
    "canonicalIndexDefinition",
    "--repair-plan",
    "pg_indexes",
    "current_schema()",
    "indisvalid",
    "indisready",
    "begin transaction read only",
    "rollback",
    "missing_indexes",
    "missing_and_definition_drift",
    "index_definition_drift",
    "invalid_indexes",
    "missing_and_invalid_drift",
    "definition_and_invalid_drift",
    "definitionDrift",
    "invalid",
    "create_missing",
    "recreate_drifted",
    "recreate_invalid",
    "toConcurrentCreateIndexSql",
    "index concurrently",
    "transactionMode",
    "no_transaction_block",
    "requires autocommit",
    "dropSql",
    "drop index concurrently",
    "renameSql",
    "steps",
    "__repair",
    "createSql",
    "platform_transaction_idempotency_ledger_idx",
    "create unique index platform_object_index_snapshots_latest_idx",
    "platform_transactions_stream_seq_idx",
    "platform_global_search_snapshots_generated_idx",
    "platform_global_search_snapshots_latest_idx",
    "platform_global_search_documents_scope_idx",
    "platform_global_search_documents_resource_idx",
    "platform_global_search_documents_search_gin_idx",
    "platform_projects_status_updated_idx",
    "platform_project_resource_search_project_status_idx",
    "platform_project_resource_search_project_type_status_idx",
    "platform_project_resource_search_text_gin_idx",
    "platform_indexed_objects_search_scope_gin_idx",
    "platform_executions_project_resource_kind_started_idx",
    "platform_executions_correlation_started_idx",
    "platform_execution_attempt_refs_started_idx",
    "platform_execution_attempts_kind_started_idx",
    "platform_execution_attempts_execution_started_idx",
    "platform_ontology_definitions_published_idx",
    "platform_workflow_lineage_relationships_runtime_idx",
    "platform_wlr_tombstones_runtime_idx",
    "platform_workflow_lineage_removed_edges_runtime_idx",
    "platform_wlre_tombstones_runtime_idx",
    "process.exitCode = 1",
    "Does not modify schema",
    "match canonical SQL",
    "valid/ready",
    "no_transaction_block must be run outside an explicit transaction block",
    "missing, drifted, invalid, or not ready"
  ]) {
    if (!indexStatusSource.includes(token)) {
      errors.push(`${indexStatusFile}: database index status CLI must remain read-only and cover critical PostgreSQL persistence indexes (${token})`);
    }
  }
  const indexStatusTestFile = "tools/database/check_foundry_platform_db_indexes.test.mjs";
  const indexStatusTestSource = sourceWithoutComments(await readFile(join(root, indexStatusTestFile), "utf8"));
  for (const token of [
    "criticalPostgresIndexes",
    "compareIndexCoverage",
    "buildIndexRepairPlan",
    "validateCriticalIndexDefinitions",
    "canonical createSql index name mismatch",
    "canonical createSql table mismatch",
    "duplicate critical index definition",
    "canonicalIndexDefinition",
    "platform_transactions_stream_seq_idx",
    "platform_transaction_idempotency_ledger_idx",
    "platform_global_search_snapshots_generated_idx",
    "platform_global_search_snapshots_latest_idx",
    "platform_global_search_documents_scope_idx",
    "platform_global_search_documents_resource_idx",
    "platform_global_search_documents_search_gin_idx",
    "platform_projects_status_updated_idx",
    "platform_project_resource_search_project_status_idx",
    "platform_project_resource_search_project_type_status_idx",
    "platform_project_resource_search_text_gin_idx",
    "platform_object_index_snapshots_latest_idx",
    "platform_executions_project_resource_kind_started_idx",
    "platform_executions_correlation_started_idx",
    "platform_execution_attempt_refs_started_idx",
    "platform_execution_attempts_kind_started_idx",
    "platform_execution_attempts_execution_started_idx",
    "platform_ontology_definitions_published_idx",
    "platform_workflow_lineage_relationships_runtime_idx",
    "platform_wlr_tombstones_runtime_idx",
    "platform_wlre_tombstones_runtime_idx",
    "definition drift",
    "combined missing and definition drift state",
    "invalid or not-ready indexes",
    "indexCoverageStatus",
    "missing_and_definition_drift",
    "index_definition_drift",
    "invalid_indexes",
    "drop-and-create statements",
    "toConcurrentCreateIndexSql",
    "no_transaction_block",
    "canonical create-index statements",
    "missing_indexes",
    "summary"
  ]) {
    if (!indexStatusTestSource.includes(token)) {
      errors.push(`${indexStatusTestFile}: database index status tests must cover critical index list and missing-index summaries (${token})`);
    }
  }
  const readinessFile = "tools/database/check_foundry_platform_db_readiness.mjs";
  const readinessSource = sourceWithoutComments(await readFile(join(root, readinessFile), "utf8"));
  for (const token of [
    "summarizeReadiness",
    "summarizeReadinessRepairPlan",
    "countRepairPlanSqlStatements",
    "check_foundry_platform_db_schema.mjs",
    "check_foundry_platform_db_indexes.mjs",
    "read-only schema baseline and critical-index diagnostics",
    "also aggregates the child read-only repair plans",
    "--repair-plan",
    "repairStepCount",
    "sqlStatementCount",
    "not_ready",
    "process.exitCode = 1",
    "Does not modify schema"
  ]) {
    if (!readinessSource.includes(token)) {
      errors.push(`${readinessFile}: database readiness status CLI must aggregate read-only schema baseline and index diagnostics (${token})`);
    }
  }
  const readinessTestFile = "tools/database/check_foundry_platform_db_readiness.test.mjs";
  const readinessTestSource = sourceWithoutComments(await readFile(join(root, readinessTestFile), "utf8"));
  for (const token of [
    "summarizeReadiness",
    "summarizeReadinessRepairPlan",
    "countRepairPlanSqlStatements",
    "reports ready",
    "reports not_ready",
    "aggregates child repair plans",
    "counts nested SQL steps and review SQL artifacts",
    "preserves parser and stderr diagnostics",
    "missing_and_definition_drift"
  ]) {
    if (!readinessTestSource.includes(token)) {
      errors.push(`${readinessTestFile}: database readiness tests must cover ready, not-ready, and child diagnostic failures (${token})`);
    }
  }
  const storageStatusFile = storageStatusDiagnosticFiles.join(", ");
  const storageStatusSource = await readStorageStatusDiagnosticSource(root);
  for (const token of [
    "storageWatchTables",
    "defaultStorageThresholds",
    "defaultProjectResourceFileCompactionThresholds",
    "normalizeStorageTableRow",
    "summarizeStorageTables",
    "normalizeProjectResourceFileCompactionCandidate",
    "summarizeProjectResourceFileCompaction",
    "summarizeStorageStatus",
    "readPostgresStorageStatus",
    "readPostgresStorageFootprint",
    "databasePhysicalStorageMetric",
    "pg_database_size(current_database())",
    "databaseOverheadBytes",
    "uncapturedUserRelationBytes",
    "readPostgresWalStorage",
    "pg_replication_slots",
    "pg_ls_waldir",
    "pg_stat_archiver",
    "replicationSlotRetainedBytes",
    "walArchiverUnresolvedFailure",
    "replication_slot_wal_retention_unbounded",
    "replication_slots_unavailable",
    "tablespaceFreeBytesAvailable",
    "readPostgresHostStorage",
    "readDockerStorageInventory",
    "external_dangling_volume_pressure",
    "autoRemovalAllowed",
    "buildPostgresStorageSummary",
    "pg_stat_io",
    "hostDiskAvailableBytes",
    "hostBackingDiskAvailableBytes",
    "dockerExternalDanglingVolumeBytes",
    "dockerFoundryActiveVolumeCount",
    "ioAverageFsyncMs",
    "--require-host-disk",
    "relationsTruncated",
    "pg_stat_user_tables",
    "pg_total_relation_size",
    "pg_indexes_size",
    "platform_project_resource_file_transactions",
    "platform_project_resource_file_transaction_refs",
    "platform_project_resource_file_manifests",
    "platform_project_resource_files",
    "platform_execution_kinds",
    "platform_executions",
    "platform_execution_attempt_refs",
    "platform_execution_attempts",
    "platform_execution_leases",
    "platform_execution_idempotency",
    "platform_execution_outbox",
    "platform_workflow_lineage_relationships",
    "platform_workflow_lineage_relationship_tombstones",
    "platform_workflow_lineage_removed_edges",
    "platform_workflow_lineage_removed_edge_tombstones",
    "begin transaction read only",
    "rollback",
    "--strict",
    "--limit",
    "Does not modify schema",
    "stale_object_index_compaction",
    "process.exitCode = 1"
  ]) {
    if (!storageStatusSource.includes(token)) {
      errors.push(`${storageStatusFile}: database storage status CLI must remain read-only and report high-growth table and compaction diagnostics (${token})`);
    }
  }
  const storageHostTestFile = "tools/database/check_foundry_platform_db_storage_host.test.mjs";
  const storageHostTestSource = sourceWithoutComments(await readFile(join(root, storageHostTestFile), "utf8"));
  for (const token of [
    "isLoopbackDatabaseUrl",
    "normalizeHostDiskFootprint",
    "normalizeServerClockDrift",
    "summarizePgStatIoRows",
    "resolveHostDiskFootprint",
    "resolveDockerBackingDiskFootprint",
    "readPostgresHostStorage",
    "publish=5432",
    "not a host path"
  ]) {
    if (!storageHostTestSource.includes(token)) {
      errors.push(`${storageHostTestFile}: host storage tests must cover local detection, bounded Docker resolution, disk capacity, and I/O timing (${token})`);
    }
  }
  const storageSummaryTestFile = "tools/database/check_foundry_platform_db_storage_summary.test.mjs";
  const storageSummaryTestSource = sourceWithoutComments(await readFile(join(root, storageSummaryTestFile), "utf8"));
  for (const token of [
    "buildPostgresStorageSummary",
    "skippedHostStorageSummary",
    "hostDiskAvailableBytes",
    "hostClockStatus",
    "serverClockAbsoluteDriftMs",
    "hostBackingDiskAvailableBytes",
    "ioAverageFsyncMs",
    "clusterTablespaceBytes",
    "durabilityStatus",
    "pitrCapable"
  ]) {
    if (!storageSummaryTestSource.includes(token)) {
      errors.push(`${storageSummaryTestFile}: storage summary tests must keep database, cluster, host disk, and I/O evidence separate (${token})`);
    }
  }
  const storageWalTestFile = "tools/database/check_foundry_platform_db_storage_wal.test.mjs";
  const storageWalFile = "tools/database/check_foundry_platform_db_storage_wal.mjs";
  const storageWalSource = sourceWithoutComments(await readFile(join(root, storageWalFile), "utf8"));
  for (const token of [
    "normalizePostgresDurability",
    "normalizeWalEfficiency",
    "critical_fsync_disabled",
    "critical_full_page_writes_disabled",
    "critical_synchronous_commit_disabled",
    "data_checksums_disabled",
    "wal_level_minimal",
    "critical_wal_archive_target_missing",
    "wal_compression_disabled",
    "archive_library",
    "pitrCapable"
  ]) {
    if (!storageWalSource.includes(token)) {
      errors.push(`${storageWalFile}: WAL storage diagnostics must fail closed on crash-durability drift and distinguish logical backups from PITR (${token})`);
    }
  }
  const storageWalTestSource = sourceWithoutComments(await readFile(join(root, storageWalTestFile), "utf8"));
  for (const token of [
    "parsePostgresSize",
    "normalizeReplicationSlot",
    "normalizeWalDirectory",
    "normalizeArchiver",
    "normalizePostgresDurability",
    "normalizeWalEfficiency",
    "WAL compression is reported as storage efficiency without weakening durability",
    "durability settings fail closed for crash safety and distinguish PITR capability",
    "readPostgresWalStorage",
    "pg_replication_slots",
    "pg_ls_waldir",
    "permission denied",
    "replication_slot_wal_retention_unbounded",
    "replication_slots_unavailable"
  ]) {
    if (!storageWalTestSource.includes(token)) {
      errors.push(`${storageWalTestFile}: WAL storage tests must cover slot retention, archive recovery, normal recycling, and permission degradation (${token})`);
    }
  }
  const storageFootprintTestFile = "tools/database/check_foundry_platform_db_storage_footprint.test.mjs";
  const storageFootprintTestSource = sourceWithoutComments(await readFile(join(root, storageFootprintTestFile), "utf8"));
  for (const token of [
    "normalizeStorageFootprintSummary",
    "normalizeStorageFootprintRelation",
    "readPostgresStorageFootprint",
    "database_physical_bytes_v1",
    "pg_database_size(current_database())",
    "relationsTruncated"
  ]) {
    if (!storageFootprintTestSource.includes(token)) {
      errors.push(`${storageFootprintTestFile}: storage footprint tests must cover physical totals, bounded relation attribution, and schema-safe keys (${token})`);
    }
  }
  const storageStatusTestFile = "tools/database/check_foundry_platform_db_storage.test.mjs";
  const storageStatusTestSource = sourceWithoutComments(await readFile(join(root, storageStatusTestFile), "utf8"));
  for (const token of [
    "storageWatchTables",
    "normalizeStorageTables",
    "summarizeStorageTables",
    "normalizeProjectResourceFileCompactionCandidate",
    "summarizeProjectResourceFileCompaction",
    "summarizeStorageStatus",
    "platform_transactions",
    "platform_project_resource_file_transactions",
    "platform_indexed_objects",
    "platform_agent_job_terminal_history",
    "platform_agent_runtime_dynamic_nodes",
    "platform_agent_runtime_dynamic_node_terminal_history",
    "platform_execution_attempt_refs",
    "platform_execution_attempts",
    "platform_workflow_lineage_relationships",
    "platform_workflow_lineage_relationship_tombstones",
    "platform_workflow_lineage_removed_edge_tombstones",
    "high_dead_tuple_ratio",
    "missing_table",
    "manifest_history_exceeds_active_view",
    "orphan_manifest_history"
  ]) {
    if (!storageStatusTestSource.includes(token)) {
      errors.push(`${storageStatusTestFile}: database storage status tests must cover watched tables, table risk summaries, and compaction candidate categories (${token})`);
    }
  }
  const capacityStatusFile = "tools/database/check_foundry_platform_db_capacity.mjs";
  const capacityStatusSource = sourceWithoutComments(await readFile(join(root, capacityStatusFile), "utf8"));
  for (const token of [
    "defaultCapacityThresholds",
    "parseCapacityStatusArgs",
    "normalizeCapacityTableRow",
    "normalizeCapacityIndexRow",
    "normalizeSlowQueryRow",
    "summarizeCapacityTables",
    "summarizeCapacityIndexes",
    "summarizeSlowQueries",
    "summarizeCapacityStatus",
    "readPostgresCapacityStatus",
    "pg_stat_user_tables",
    "pg_stat_user_indexes",
    "pg_stat_statements",
    "pg_relation_size",
    "pg_indexes_size",
    "n_mod_since_analyze",
    "seq_scan",
    "idx_scan",
    "unused_large_index",
    "stale_table_statistics",
    "sequential_scan_pressure",
    "begin transaction read only",
    "rollback",
    "--strict",
    "--require-pg-stat-statements",
    "Does not modify schema",
    "reset statistics",
    "process.exitCode = 1"
  ]) {
    if (!capacityStatusSource.includes(token)) {
      errors.push(`${capacityStatusFile}: database capacity status CLI must remain read-only and cover bloat, stale-statistics, index-usage, and optional slow-query diagnostics (${token})`);
    }
  }
  const capacityStatusTestFile = "tools/database/check_foundry_platform_db_capacity.test.mjs";
  const capacityStatusTestSource = sourceWithoutComments(await readFile(join(root, capacityStatusTestFile), "utf8"));
  for (const token of [
    "parseCapacityStatusArgs",
    "normalizeCapacityTableRow",
    "normalizeCapacityTables",
    "normalizeCapacityIndexRow",
    "normalizeSlowQueryRow",
    "summarizeCapacityTables",
    "summarizeCapacityIndexes",
    "summarizeSlowQueries",
    "summarizeCapacityStatus",
    "readPostgresCapacityStatus",
    "platform_transactions",
    "high_dead_tuple_ratio",
    "stale_table_statistics",
    "sequential_scan_pressure",
    "critical_unused_large_index",
    "pg_stat_statements_unavailable",
    "pg_stat_user_indexes"
  ]) {
    if (!capacityStatusTestSource.includes(token)) {
      errors.push(`${capacityStatusTestFile}: database capacity status tests must cover args, table pressure, index usage, slow-query optionality, and SQL shape (${token})`);
    }
  }
  const conflictKeyStatusFile = "tools/database/check_foundry_platform_db_conflict_keys.mjs";
  const conflictKeyStatusSource = sourceWithoutComments(await readFile(join(root, conflictKeyStatusFile), "utf8"));
  for (const token of [
    "conflictKeyContracts",
    "normalizeConflictKeyContract",
    "normalizeConflictKeyContracts",
    "summarizeConflictKeyStatus",
    "normalizeConflictKeyCatalog",
    "validateConflictKeyContracts",
    "readPostgresConflictKeyStatus",
    "platform_transaction_idempotency",
    "platform_project_resource_file_transaction_refs",
    "platform_execution_attempt_refs",
    "platform_execution_idempotency",
    "conflictKeyColumns",
    "supportingIndexes",
    "relrowsecurity",
    "relforcerowsecurity",
    "indisprimary",
    "indisunique",
    "indisvalid",
    "indisready",
    "pg_get_indexdef",
    "begin transaction read only",
    "rollback",
    "--strict",
    "missing_conflict_key",
    "supporting_index_missing",
    "supporting_index_columns_drift",
    "rls_not_forced",
    "Does not modify schema",
    "process.exitCode = 1"
  ]) {
    if (!conflictKeyStatusSource.includes(token)) {
      errors.push(`${conflictKeyStatusFile}: database conflict-key status CLI must remain read-only and cover high-growth idempotency/ref-table contracts (${token})`);
    }
  }
  const conflictKeyStatusTestFile = "tools/database/check_foundry_platform_db_conflict_keys.test.mjs";
  const conflictKeyStatusTestSource = sourceWithoutComments(await readFile(join(root, conflictKeyStatusTestFile), "utf8"));
  for (const token of [
    "conflictKeyContracts",
    "normalizeConflictKeyCatalog",
    "normalizeConflictKeyContracts",
    "summarizeConflictKeyStatus",
    "validateConflictKeyContracts",
    "readPostgresConflictKeyStatus",
    "platform_transaction_idempotency",
    "platform_project_resource_file_transaction_refs",
    "platform_execution_attempt_refs",
    "platform_execution_idempotency",
    "missing_conflict_key",
    "supporting_index_columns_drift",
    "supporting_index_invalid",
    "rls_not_forced"
  ]) {
    if (!conflictKeyStatusTestSource.includes(token)) {
      errors.push(`${conflictKeyStatusTestFile}: database conflict-key status tests must cover ref-table coverage and correctness/performance risk categories (${token})`);
    }
  }
}
