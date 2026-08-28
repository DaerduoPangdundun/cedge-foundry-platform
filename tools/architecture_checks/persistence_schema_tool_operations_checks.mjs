import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sourceWithoutComments } from './persistence_checks_shared.mjs';

export const dbMaintenanceSourceFiles = [
  "tools/database/run_foundry_platform_db_maintenance.mjs",
  "tools/database/run_foundry_platform_db_maintenance_summary.mjs",
  "tools/database/run_foundry_platform_db_maintenance_project_resources.mjs",
  "tools/database/run_foundry_platform_db_maintenance_projections.mjs",
  "tools/database/run_foundry_platform_db_maintenance_job_queue.mjs",
  "tools/database/run_foundry_platform_db_maintenance_physical_storage.mjs"
];

export const dbMaintenanceTestFiles = [
  "tools/database/run_foundry_platform_db_maintenance.test.mjs",
  "tools/database/run_foundry_platform_db_maintenance_summary.test.mjs",
  "tools/database/run_foundry_platform_db_maintenance_job_queue.test.mjs",
  "tools/database/run_foundry_platform_db_maintenance_physical_storage.test.mjs"
];

export async function readDbMaintenanceModuleFamily(root, files) {
  const sources = await Promise.all(files.map((file) => readFile(join(root, file), "utf8")));
  return sourceWithoutComments(sources.join("\n"));
}

export async function checkPostgresSchemaToolOperations(root, errors) {
  const retiredTwoProjectResetFile = "tools/database/prune_to_hong_kong_and_singapore_projects.sql";
  const retiredTwoProjectResetSource = sourceWithoutComments(
    await readFile(join(root, retiredTwoProjectResetFile), "utf8")
  );
  for (const token of [
    "begin transaction read only",
    "project_fk_to_platform_projects",
    "This broad two-project reset mutator is retired",
    "\\quit 3"
  ]) {
    if (!retiredTwoProjectResetSource.includes(token)) {
      errors.push(`${retiredTwoProjectResetFile}: retired broad reset must remain fail-closed and read-only (${token})`);
    }
  }
  for (const forbidden of [
    "session_replication_role",
    "to_jsonb(target)::text",
    "delete from %I.%I",
    "remove_fk_orphans"
  ]) {
    if (retiredTwoProjectResetSource.includes(forbidden)) {
      errors.push(`${retiredTwoProjectResetFile}: project maintenance must not bypass constraints or delete by whole-row textual scans (${forbidden})`);
    }
  }
  const materializationStatusFile = "tools/database/check_foundry_platform_db_materializations.mjs";
  const materializationStatusSource = sourceWithoutComments(await readFile(join(root, materializationStatusFile), "utf8"));
  for (const token of [
    "defaultMaterializationQueueThresholds",
    "parseMaterializationQueueStatusArgs",
    "normalizeMaterializationQueueSummary",
    "normalizeMaterializationKindQueueRow",
    "normalizeMaterializationJobSample",
    "readPostgresMaterializationQueueStatus",
    "platform_materialization_jobs",
    "set_config('foundry.organization_id'",
    "begin transaction read only",
    "rollback",
    "--strict",
    "--namespace",
    "--organization-id",
    "expired_running_jobs",
    "oldest_queued_age",
    "failed_jobs",
    "Does not claim jobs",
    "process.exitCode = 1"
  ]) {
    if (!materializationStatusSource.includes(token)) {
      errors.push(`${materializationStatusFile}: database materialization queue status CLI must remain read-only and report backlog, expired leases, failures, and tenant-scoped queue samples (${token})`);
    }
  }
  const materializationStatusTestFile = "tools/database/check_foundry_platform_db_materializations.test.mjs";
  const materializationStatusTestSource = sourceWithoutComments(await readFile(join(root, materializationStatusTestFile), "utf8"));
  for (const token of [
    "parseMaterializationQueueStatusArgs",
    "normalizeMaterializationQueueSummary",
    "normalizeMaterializationKindQueueRow",
    "normalizeMaterializationJobSample",
    "readPostgresMaterializationQueueStatus",
    "project_resource_compaction",
    "critical_queue_backlog",
    "critical_expired_running_jobs",
    "critical_failed_jobs",
    "critical_oldest_queued_age",
    "missing_materialization_jobs_table",
    "set_config\\('foundry\\.organization_id'"
  ]) {
    if (!materializationStatusTestSource.includes(token)) {
      errors.push(`${materializationStatusTestFile}: database materialization queue status tests must cover args, thresholds, missing table, tenant context, and representative compaction queue rows (${token})`);
    }
  }
  const projectionHealthStatusFile = "tools/database/check_foundry_platform_db_projections.mjs";
  const projectionHealthStatusSource = sourceWithoutComments(await readFile(join(root, projectionHealthStatusFile), "utf8"));
  for (const token of [
    "defaultProjectionHealthThresholds",
    "parseProjectionHealthStatusArgs",
    "normalizeProjectionHealthRow",
    "summarizeProjectionHealth",
    "readPostgresProjectionHealthStatus",
    "platform_projection_checkpoints",
    "platform_projection_leases",
    "platform_transactions",
    "left join lateral",
    "order by transaction_seq desc",
    "set_config('foundry.organization_id'",
    "begin transaction read only",
    "rollback",
    "--strict",
    "--namespace",
    "--organization-id",
    "projection_lag",
    "stale_projection_leases",
    "Does not claim leases",
    "process.exitCode = 1"
  ]) {
    if (!projectionHealthStatusSource.includes(token)) {
      errors.push(`${projectionHealthStatusFile}: database projection health status CLI must remain read-only and report checkpoint lag, stream heads, and stale leases (${token})`);
    }
  }
  const projectionHealthStatusTestFile = "tools/database/check_foundry_platform_db_projections.test.mjs";
  const projectionHealthStatusTestSource = sourceWithoutComments(await readFile(join(root, projectionHealthStatusTestFile), "utf8"));
  for (const token of [
    "parseProjectionHealthStatusArgs",
    "normalizeProjectionHealthRow",
    "summarizeProjectionHealth",
    "projectionHealthTablePresenceSummary",
    "readPostgresProjectionHealthStatus",
    "critical_stale_projection_leases",
    "critical_projection_lag",
    "missing_projection_health_tables",
    "left join lateral",
    "order by transaction_seq desc",
    "set_config\\('foundry\\.organization_id'"
  ]) {
    if (!projectionHealthStatusTestSource.includes(token)) {
      errors.push(`${projectionHealthStatusTestFile}: database projection health status tests must cover args, thresholds, missing table, tenant context, and lateral stream-head SQL (${token})`);
    }
  }
  const projectionHeadRepairFile = "tools/database/repair_foundry_platform_dataset_kernel_projection_heads.mjs";
  const projectionHeadRepairSource = sourceWithoutComments(await readFile(join(root, projectionHeadRepairFile), "utf8"));
  for (const token of [
    "defaultProjectionHeadRepairOptions",
    "parseProjectionHeadRepairArgs",
    "repairPostgresDatasetKernelProjectionHeads",
    "platform_dataset_kernel_projection_heads_ledger_fk",
    "transactions.transaction_seq = heads.transaction_seq",
    "transactions.created_at = heads.created_at",
    "for update of heads skip locked",
    "delete from platform_dataset_kernel_projection_heads",
    "validate constraint",
    "begin transaction read only",
    "rollback",
    "--yes"
  ]) {
    if (!projectionHeadRepairSource.includes(token)) {
      errors.push(`${projectionHeadRepairFile}: Dataset Kernel orphan-head repair must remain bounded, exact-ledger scoped, dry-run first, and atomic with FK validation (${token})`);
    }
  }
  const projectionHeadRepairTestFile = "tools/database/repair_foundry_platform_dataset_kernel_projection_heads.test.mjs";
  const projectionHeadRepairTestSource = sourceWithoutComments(await readFile(join(root, projectionHeadRepairTestFile), "utf8"));
  for (const token of [
    "defaults to bounded read-only mode",
    "apply remains explicit and bounded",
    "never deletes ledger rows",
    "reports candidates without deletes",
    "refuses to delete until the head ledger FK exists"
  ]) {
    if (!projectionHeadRepairTestSource.includes(token)) {
      errors.push(`${projectionHeadRepairTestFile}: Dataset Kernel orphan-head repair tests must cover dry-run, bounds, ledger safety, and FK prerequisites (${token})`);
    }
  }
  const retentionStatusFile = "tools/database/check_foundry_platform_db_retention.mjs";
  const retentionStatusSource = sourceWithoutComments(await readFile(join(root, retentionStatusFile), "utf8"));
  for (const token of [
    "retentionWatchFamilies",
    "tool-results",
    "platform_tool_results",
    "retentionFamilyProbeSql",
    "normalizeRetentionFamilyRow",
    "summarizeRetentionFamilies",
    "readPostgresRetentionStatus",
    "pg_stat_user_tables",
    "begin transaction read only",
    "rollback",
    "--strict",
    "--exact",
    "bounded stale-row existence probes",
    "Does not modify data",
    "partition_recommended",
    "retention_window_exceeded",
    "platform_events",
    "platform_transactions",
    "platform_project_resource_file_transactions",
    "platform_project_resource_file_manifests",
    "platform_data_connection_mirror_generations",
    "platform_execution_attempts",
    "execution-attempts",
    "platform_agent_job_terminal_history",
    "platform_agent_runtime_dynamic_node_terminal_history",
    "terminal_at",
    "platform_workflow_lineage_relationship_tombstones",
    "platform_workflow_lineage_removed_edge_tombstones",
    "tombstoned_at",
    "process.exitCode = 1"
  ]) {
    if (!retentionStatusSource.includes(token)) {
      errors.push(`${retentionStatusFile}: database retention status CLI must remain read-only and cover retention/partition pressure diagnostics (${token})`);
    }
  }
  const retentionStatusTestFile = "tools/database/check_foundry_platform_db_retention.test.mjs";
  const retentionStatusTestSource = sourceWithoutComments(await readFile(join(root, retentionStatusTestFile), "utf8"));
  for (const token of [
    "retentionWatchFamilies",
    "tool-results",
    "platform_tool_results",
    "retentionFamilyProbeSql",
    "normalizeRetentionFamilyRow",
    "summarizeRetentionFamilies",
    "events-ledger",
    "transaction-ledger",
    "project-file-transactions",
    "data-connection-mirror-incomplete-generations",
    "execution-attempts",
    "agent-terminal-dynamic-nodes",
    "platform_agent_job_terminal_history",
    "platform_agent_runtime_dynamic_node_terminal_history",
    "workflow-lineage-relationships",
    "platform_workflow_lineage_relationship_tombstones",
    "platform_workflow_lineage_removed_edge_tombstones",
    "tombstoned_at",
    "retention_window_exceeded",
    "partition_recommended",
    "critical_row_estimate",
    "missing_table"
  ]) {
    if (!retentionStatusTestSource.includes(token)) {
      errors.push(`${retentionStatusTestFile}: database retention status tests must cover watched families, SQL shape, and retention attention categories (${token})`);
    }
  }
  const retentionPolicyFile = "tools/database/check_foundry_platform_db_retention_policy.mjs";
  const retentionPolicySource = sourceWithoutComments(await readFile(join(root, retentionPolicyFile), "utf8"));
  for (const token of [
    "defaultRetentionPolicyOptions",
    "parseRetentionPolicyArgs",
    "buildRetentionFamilyPolicy",
    "summarizeRetentionPolicy",
    "buildRetentionPolicy",
    "readPostgresRetentionPolicy",
    "readPostgresRetentionStatus",
    "buildRetentionArchivePlan",
    "buildRetentionEnforcementPlan",
    "guardedRetentionFamilyIds",
    "archiveBeforeDelete",
    "archiveRequiredBeforeDelete",
    "deleteRequiresArchiveManifest",
    "manual_core_ledger_review",
    "archive_manifest_required",
    "policy_core_ledger_manual_review",
    "policy_archive_ready",
    "begin transaction read only",
    "Does not export rows, delete rows, drop partitions, or alter schema",
    "--include-core-ledgers",
    "--archive-grace-days",
    "process.exitCode = 1"
  ]) {
    if (!retentionPolicySource.includes(token)) {
      errors.push(`${retentionPolicyFile}: retention lifecycle policy must remain read-only and enforce archive-before-delete with manual core-ledger review (${token})`);
    }
  }
  const retentionPolicyTestFile = "tools/database/check_foundry_platform_db_retention_policy.test.mjs";
  const retentionPolicyTestSource = sourceWithoutComments(await readFile(join(root, retentionPolicyTestFile), "utf8"));
  for (const token of [
    "parseRetentionPolicyArgs",
    "buildRetentionPolicy",
    "defaultRetentionPolicyOptions",
    "events-ledger",
    "transaction-ledger",
    "execution-attempts",
    "agent-terminal-jobs",
    "manual_core_ledger_review",
    "archive_manifest_required",
    "archiveBeforeDelete",
    "deleteRequiresArchiveManifest",
    "policy_archive_ready",
    "policy_missing_table",
    "--include-core-ledgers",
    "--archive-grace-days"
  ]) {
    if (!retentionPolicyTestSource.includes(token)) {
      errors.push(`${retentionPolicyTestFile}: retention lifecycle policy tests must cover scoped review, core-ledger manual review, archive-before-delete, and missing tables (${token})`);
    }
  }
  const retentionEnforcementFile = "tools/database/enforce_foundry_platform_db_retention.mjs";
  const retentionEnforcementSource = sourceWithoutComments(await readFile(join(root, retentionEnforcementFile), "utf8"));
  for (const token of [
    "defaultRetentionEnforcementOptions",
    "guardedRetentionFamilyIds",
    "readPostgresRetentionStatus",
    "retentionWatchFamilies",
    "quoteRetentionIdentifier",
    "retentionDeleteSql",
    "retentionArchivedRowsDeleteSql",
    "retentionArchivedRowJsonSql",
    "transactionPayloadBlobGcSql",
    "retentionArchivePreflightSql",
    "buildRetentionEnforcementPlan",
    "enforcePostgresRetention",
    "select unnest($2::text[]) as row_sha256",
    "jsonb_build_object('payload', records.payload)",
    "sha256(convert_to(${rowJson}::text, 'UTF8'))",
    "rowSha256s",
    "ctid",
    "limit $2",
    "set local lock_timeout",
    "set local idle_in_transaction_session_timeout",
    "--yes",
    "--include-core-ledgers",
    "--family",
    "--batch-size",
    "--max-batches",
    "core_ledger_requires_include_core_ledgers",
    "dry-run",
    "delete from",
    "rollback",
    "platform_agent_job_terminal_history",
    "platform_workflow_lineage_relationship_tombstones"
  ]) {
    if (!retentionEnforcementSource.includes(token)) {
      errors.push(`${retentionEnforcementFile}: database retention enforcement must use bounded dry-run-first pruning with explicit core-ledger opt-in (${token})`);
    }
  }
  const retentionEnforcementTestFile = "tools/database/enforce_foundry_platform_db_retention.test.mjs";
  const retentionEnforcementTestSource = sourceWithoutComments(await readFile(join(root, retentionEnforcementTestFile), "utf8"));
  for (const token of [
    "retentionDeleteSql",
    "retentionArchivedRowsDeleteSql",
    "transactionPayloadBlobGcSql",
    "retentionArchivePreflightSql",
    "quoteRetentionIdentifier",
    "buildRetentionEnforcementPlan",
    "guardedRetentionFamilyIds",
    "events-ledger",
    "transaction-ledger",
    "platform_transaction_payload_blobs",
    "agent-terminal-jobs",
    "workflow-lineage-relationships",
    "core_ledger_requires_include_core_ledgers",
    "not_selected",
    "row_sha256",
    "jsonb_array_elements",
    "ctid",
    "limit \\$2"
  ]) {
    if (!retentionEnforcementTestSource.includes(token)) {
      errors.push(`${retentionEnforcementTestFile}: database retention enforcement tests must cover guarded ledgers, SQL shape, and family filtering (${token})`);
    }
  }
  const retentionArchiveFile = "tools/database/archive_foundry_platform_db_retention.mjs";
  const retentionArchiveSource = sourceWithoutComments(await readFile(join(root, retentionArchiveFile), "utf8"));
  for (const token of [
    "defaultRetentionArchiveOptions",
    "guardedRetentionFamilyIds",
    "readPostgresRetentionStatus",
    "retentionWatchFamilies",
    "quoteRetentionIdentifier",
    "retentionArchiveSelectSql",
    "buildRetentionArchivePlan",
    "archivePostgresRetention",
    "readOnlyTransaction",
    "begin isolation level repeatable read, read only",
    "to_jsonb(retention_archive_record) as row_json",
    "sha256(convert_to(archived.row_json::text, 'UTF8'))",
    "rowSha256",
    "manifest.json",
    "JSONL",
    "--yes",
    "--include-core-ledgers",
    "--family",
    "--limit",
    "--output-dir",
    "core_ledger_requires_include_core_ledgers",
    "dry-run",
    "Does not delete rows",
    "rollback",
    "platform_agent_job_terminal_history",
    "platform_workflow_lineage_relationship_tombstones",
    "process.exitCode = 1"
  ]) {
    if (!retentionArchiveSource.includes(token)) {
      errors.push(`${retentionArchiveFile}: database retention archive must export stale rows with dry-run-first JSONL manifests before pruning (${token})`);
    }
  }
  const retentionArchiveTestFile = "tools/database/archive_foundry_platform_db_retention.test.mjs";
  const retentionArchiveTestSource = sourceWithoutComments(await readFile(join(root, retentionArchiveTestFile), "utf8"));
  for (const token of [
    "retentionArchiveSelectSql",
    "buildRetentionArchivePlan",
    "retentionArchiveRunDirectory",
    "guardedRetentionFamilyIds",
    "events-ledger",
    "transaction-ledger",
    "agent-terminal-jobs",
    "workflow-lineage-relationships",
    "core_ledger_requires_include_core_ledgers",
    "not_selected",
    "row_json",
    "row_sha256",
    "limit \\$2",
    "delete from"
  ]) {
    if (!retentionArchiveTestSource.includes(token)) {
      errors.push(`${retentionArchiveTestFile}: database retention archive tests must cover guarded ledgers, SQL shape, filters, and timestamped archive roots (${token})`);
    }
  }
  const retentionArchiveProbeFile = "tools/database/run_foundry_platform_db_retention_archive_probe.mjs";
  const retentionArchiveProbeSource = sourceWithoutComments(await readFile(join(root, retentionArchiveProbeFile), "utf8"));
  for (const token of [
    "defaultRetentionArchiveProbeOptions",
    "retentionArchiveProbeFamilyIds",
    "retentionArchiveProbeFixtureStatements",
    "retentionArchiveProbeFixtureTables",
    "parseRetentionArchiveProbeArgs",
    "buildRetentionArchiveProbePlan",
    "retentionArchiveProbeFixtureSql",
    "runPostgresRetentionArchiveProbe",
    "archivePostgresRetention",
    "readOnlyTransaction: false",
    "readRetentionArchiveProbeExports",
    "vacuumAnalyzeRetentionArchiveProbeTables",
    "summarizeRetentionArchiveProbe",
    "foundry-retention-archive-probe",
    "retention-archive-probe",
    "platform_data_connection_mirror_generations",
    "platform_agent_job_terminal_history",
    "platform_execution_attempts",
    "platform_workflow_lineage_relationship_tombstones",
    "set_config('foundry.organization_id'",
    "set local lock_timeout",
    "rollback",
    "vacuum (analyze)",
    "vacuumedTables",
    "residualRows",
    "exported_probe_rows_below_expected",
    "--keep-artifacts",
    "process.exitCode = 1"
  ]) {
    if (!retentionArchiveProbeSource.includes(token)) {
      errors.push(`${retentionArchiveProbeFile}: database retention archive probe must keep high-cardinality fixture export validation and rollback verification (${token})`);
    }
  }
  const retentionArchiveProbeTestFile = "tools/database/run_foundry_platform_db_retention_archive_probe.test.mjs";
  const retentionArchiveProbeTestSource = sourceWithoutComments(await readFile(join(root, retentionArchiveProbeTestFile), "utf8"));
  for (const token of [
    "parseRetentionArchiveProbeArgs",
    "buildRetentionArchiveProbePlan",
    "retentionArchiveProbeFixtureSql",
    "retentionArchiveProbeFamilyIds",
    "retentionArchiveProbeFixtureTables",
    "readRetentionArchiveProbeExports",
    "summarizeRetentionArchiveProbe",
    "data-connection-mirror-incomplete-generations",
    "agent-terminal-jobs",
    "execution-attempts",
    "workflow-lineage-relationships",
    "foundry-retention-archive-probe",
    "retention-archive-probe",
    "exported_probe_rows_below_expected",
    "--keep-artifacts"
  ]) {
    if (!retentionArchiveProbeTestSource.includes(token)) {
      errors.push(`${retentionArchiveProbeTestFile}: database retention archive probe tests must cover args, fixtures, JSONL probe-row counting, and summary attention (${token})`);
    }
  }
  const partitionPlanFile = "tools/database/check_foundry_platform_db_partitions.mjs";
  const partitionPlanSource = sourceWithoutComments(await readFile(join(root, partitionPlanFile), "utf8"));
  for (const token of [
    "defaultPartitionPlanOptions",
    "partitionPlanFamilyIds",
    "retentionWatchFamilies",
    "readPostgresRetentionStatus",
    "quotePartitionIdentifier",
    "partitionMonthRanges",
    "partitionChildTableName",
    "partitionChildCreateSql",
    "partitionChildMaintenanceSql",
    "normalizePartitionStatusRow",
    "buildPartitionReviewPlan",
    "readPostgresPartitionReviewPlan",
    "pg_partitioned_table",
    "pg_get_partkeydef",
    "pg_inherits",
    "begin transaction read only",
    "rollback",
    "--all",
    "--strict",
    "--family",
    "--months-back",
    "--months-ahead",
    "Does not alter schema",
    "requires_parent_rebuild",
    "needs_child_partitions",
    "existingChildPartitionTables",
    "missingChildPartitions",
    "rebuild_parent_as_range_partitioned_table",
    "include_partition_key_in_unique_constraints",
    "create_missing_child_partitions",
    "PostgreSQL unique constraints on partitioned tables must include the partition key",
    "partition of",
    "platform_events",
    "platform_project_resource_file_transactions",
    "platform_agent_job_terminal_history",
    "platform_agent_runtime_dynamic_node_terminal_history",
    "platform_workflow_lineage_relationship_tombstones",
    "platform_workflow_lineage_removed_edge_tombstones",
    "process.exitCode = 1"
  ]) {
    if (!partitionPlanSource.includes(token)) {
      errors.push(`${partitionPlanFile}: database partition plan must remain read-only and cover parent rebuild plus child partition review DDL (${token})`);
    }
  }
  const partitionPlanTestFile = "tools/database/check_foundry_platform_db_partitions.test.mjs";
  const partitionPlanTestSource = sourceWithoutComments(await readFile(join(root, partitionPlanTestFile), "utf8"));
  for (const token of [
    "partitionMonthRanges",
    "partitionChildCreateSql",
    "quotePartitionIdentifier",
    "normalizePartitionStatusRow",
    "buildPartitionReviewPlan",
    "events-ledger",
    "agent-terminal-jobs",
    "platform_agent_job_term_p_202606",
    "platform_agent_node_term_p_202606",
    "terminal_at",
    "execution-attempts",
    "workflow-lineage-relationships",
    "platform_wlr_tombstones_p_202606",
    "platform_wlre_tombstones_p_202606",
    "tombstoned_at",
    "requires_parent_rebuild",
    "needs_child_partitions",
    "missingChildPartitions",
    "below_partition_threshold",
    "partition of",
    "partition key"
  ]) {
    if (!partitionPlanTestSource.includes(token)) {
      errors.push(`${partitionPlanTestFile}: database partition plan tests must cover month ranges, DDL shape, parent rebuilds, and filters (${token})`);
    }
  }
  const partitionMaintenanceFile = "tools/database/maintain_foundry_platform_db_partitions.mjs";
  const partitionMaintenanceSource = sourceWithoutComments(await readFile(join(root, partitionMaintenanceFile), "utf8"));
  for (const token of [
    "defaultPartitionMaintenanceOptions",
    "readPostgresPartitionReviewPlan",
    "partitionChildMaintenanceSql",
    "buildPartitionMaintenancePlan",
    "readPostgresPartitionMaintenancePlan",
    "begin transaction read only",
    "set local lock_timeout",
    "set local idle_in_transaction_session_timeout",
    "--yes",
    "--recommended-only",
    "--family",
    "--months-ahead",
    "Defaults to dry-run",
    "Does not rebuild parent tables",
    "row-level security",
    "parentRebuildFamilies",
    "executedStatements",
    "process.exitCode = 1"
  ]) {
    if (!partitionMaintenanceSource.includes(token)) {
      errors.push(`${partitionMaintenanceFile}: database partition maintenance must remain explicit, dry-run by default, and apply full child-partition RLS/storage SQL (${token})`);
    }
  }
  const partitionMaintenanceTestFile = "tools/database/maintain_foundry_platform_db_partitions.test.mjs";
  const partitionMaintenanceTestSource = sourceWithoutComments(await readFile(join(root, partitionMaintenanceTestFile), "utf8"));
  for (const token of [
    "buildPartitionMaintenancePlan",
    "defaultPartitionMaintenanceOptions",
    "platform_agent_node_term_p_202606",
    "platform_events_p_202606",
    "tenant_isolation",
    "fillfactor = 100",
    "needs_parent_rebuild",
    "statementCount"
  ]) {
    if (!partitionMaintenanceTestSource.includes(token)) {
      errors.push(`${partitionMaintenanceTestFile}: database partition maintenance tests must cover dry-run SQL shape, storage settings, and parent rebuild reporting (${token})`);
    }
  }
  const dbMaintenanceFile = dbMaintenanceSourceFiles.join(", ");
  const dbMaintenanceSource = await readDbMaintenanceModuleFamily(root, dbMaintenanceSourceFiles);
  for (const token of [
    "defaultDbMaintenanceOptions",
    "readPostgresStorageStatus",
    "readPostgresCapacityStatus",
    "readPostgresMaterializationQueueStatus",
    "readPostgresProjectionHealthStatus",
    "readPostgresLockStatus",
    "readPostgresQueryPlanStatus",
    "enforcePostgresRetention",
    "readPostgresPartitionMaintenancePlan",
    "applyPostgresPartitionMaintenance",
    "parseDbMaintenanceArgs",
    "summarizeDbMaintenanceRun",
    "runPostgresDbMaintenance",
    "begin transaction read only",
    "--yes",
    "--strict",
    "--skip-storage",
    "--skip-capacity",
    "--skip-retention",
    "--skip-partitions",
    "--skip-materializations",
    "--skip-projections",
    "--skip-locks",
    "--skip-query-plans",
    "--allow-query-plan-seqscan",
    "--include-core-ledgers",
    "--namespace",
    "--organization-id",
    "--space-id",
    "--materialization-limit",
    "--capacity-index-limit",
    "--projection-limit",
    "--lock-detail-limit",
    "--enqueue-project-resource-compactions",
    "enqueueProjectResourceFileCompactionJobs",
    "buildProjectResourceFileCompactionJobRows",
    "project_resource_compaction",
    "platform_materialization_jobs",
    "jsonb_to_recordset",
    "not exists",
    "set_config('foundry.organization_id'",
    "materialization_queue_status",
    "materializationQueueStatus",
    "capacity_status",
    "capacityStatus",
    "projection_health_status",
    "projectionHealthStatus",
    "lock_status",
    "lockStatus",
    "query_plan_status",
    "queryPlanStatus",
    "project_resource_compaction_enqueue_available",
    "Defaults to dry-run",
    "safe to schedule",
    "Does not rebuild parent tables",
    "retention_apply_available",
    "partition_parent_rebuild",
    "process.exitCode = 1"
  ]) {
    if (!dbMaintenanceSource.includes(token)) {
      errors.push(`${dbMaintenanceFile}: database maintenance runner must stay schedulable, dry-run by default, and reuse storage/retention/partition helpers (${token})`);
    }
  }
  const dbMaintenanceTestFile = dbMaintenanceTestFiles.join(", ");
  const dbMaintenanceTestSource = await readDbMaintenanceModuleFamily(root, dbMaintenanceTestFiles);
  for (const token of [
    "parseDbMaintenanceArgs",
    "summarizeDbMaintenanceRun",
    "defaultDbMaintenanceOptions",
    "retention_apply_available",
    "retention_skipped_rows",
    "retention_partial",
    "partition_parent_rebuild",
    "materialization_queue_status",
    "capacity_status",
    "projection_health_status",
    "lock_status",
    "query_plan_status",
    "agent-terminal-jobs",
    "execution-attempts",
    "--include-core-ledgers",
    "--skip-storage",
    "--skip-capacity",
    "--skip-materializations",
    "--skip-projections",
    "--skip-locks",
    "--skip-query-plans",
    "--allow-query-plan-seqscan",
    "--materialization-limit",
    "--capacity-index-limit",
    "--projection-limit",
    "--lock-detail-limit",
    "--enqueue-project-resource-compactions",
    "enqueueProjectResourceFileCompactionJobs",
    "buildProjectResourceFileCompactionJobRows",
    "project_resource_compaction_enqueue_available",
    "jsonb_to_recordset",
    "not exists"
  ]) {
    if (!dbMaintenanceTestSource.includes(token)) {
      errors.push(`${dbMaintenanceTestFile}: database maintenance runner tests must cover default dry-run, explicit apply options, and summary attention categories (${token})`);
    }
  }
}
