import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { sourceWithoutComments } from "./persistence_checks_shared.mjs";

async function requireTokens(root, errors, file, tokens, message) {
  const source = sourceWithoutComments(await readFile(join(root, file), "utf8"));
  for (const token of tokens) if (!source.includes(token)) errors.push(`${file}: ${message} (${token})`);
}

export async function checkPostgresSchemaToolPitrSchedule(root, errors) {
  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_base_backup.mjs", [
    "selectPitrBackupType",
    "repository-info-before",
    "fullEveryMs",
    "diffEveryMs",
    "policy-selected-base-backup",
    "previousLabels",
    "allowedRepositoryStatusCodes",
    "chainFullBackupLabel",
    "backupType",
    "buildPitrBackupCapacitySnapshot",
    "recommendedBackupCapacityBytes",
    "walArchiveCapacityMeasured"
  ], "PITR backups must select, capacity-model, and prove a new bounded full, differential, or incremental chain member");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_base_backup.test.mjs", [
    "selects bounded full, differential, and incremental chains",
    "records the selected differential backup and rejects stale labels",
    "measures retained backup amplification and forecasts the full/diff/incr policy"
  ], "PITR backup tests must cover policy selection, capacity forecasting, chain identity, and stale repository results");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_backup_scheduled.mjs", [
    "defaultPitrBackupScheduleOptions",
    "parseScheduledPitrBackupArgs",
    "prunePitrBackupEvidence",
    "scheduledPitrBackupPlan",
    "runScheduledPitrBackup",
    "backupType: \"policy\"",
    "skipped_overlap",
    "skipped_not_configured",
    "latest-success.json",
    "baseEvidenceRetention: 384",
    "drillEvidenceRetention: 64",
    "docker:backup:pitr:scheduled:apply"
  ], "scheduled PITR backups must be policy-driven, overlap-safe, explicit, and bounded");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_backup_scheduled.test.mjs", [
    "keep mutation explicit and policy intervals bounded",
    "records selected type, prunes evidence, and releases the shared lock",
    "preserves retained recovery drill references"
  ], "scheduled PITR tests must cover explicit mutation, shared locking, bounded retention, and drill references");

  await requireTokens(root, errors, "tools/database/manage_foundry_platform_postgres_pitr_backup_task.ps1", [
    'ValidateSet("Install", "Status", "RunOnce", "Remove")',
    "IntervalHours = 6",
    "check_foundry_platform_postgres_pitr_config.mjs",
    "--strict",
    "MultipleInstances IgnoreNew",
    "ExecutionTimeLimit",
    "RestartCount 3",
    "LogonType Interactive",
    "run_foundry_platform_postgres_pitr_backup_scheduled.mjs",
    "--apply"
  ], "the Windows PITR task must preflight configuration and run a bounded non-overlapping policy");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_pitr_readiness.mjs", [
    "eligibleDrillBackups",
    "pitr_backup_scheduler_unproven",
    "pitr_backup_scheduler_stale",
    "latest-success.json",
    "recoveryDrillBackupLabel",
    "retained backup in the current PostgreSQL backup chain",
    "chainFullBackupLabel",
    'new Set(["full", "diff", "incr"])'
  ], "PITR readiness must keep fresh drills valid across newer members of the same retained backup chain");

  await requireTokens(root, errors, "tools/database/postgres-pgbackrest/foundry-pgbackrest-entrypoint.sh", [
    "PLATFORM_POSTGRES_PITR_RETENTION_DIFF",
    "repo1-retention-diff=%s",
    "repo1-retention-archive-type=full",
    "repo1-retention-archive=%s"
  ], "pgBackRest repository configuration must bound differential backups and continuous WAL archive retention");

  await requireTokens(root, errors, "tools/database/platform_postgres_pitr_local_s3_integration_runtime.mjs", [
    "integration-full-backup",
    "integration-diff-backup",
    "integration-incr-backup",
    "integration-empty-repository-info",
    "selectPitrBackupType",
    "full_diff_incr_chain",
    "backupChain",
    "repositoryDeltaBytes",
    "actual-object-store-including-wal-archive",
    "recommendedRepositoryCapacityBytes"
  ], "the real local S3 integration must restore, reconcile, and capacity-model a complete full/diff/incr chain");

  await requireTokens(root, errors, "package.json", [
    '"docker:backup:pitr:scheduled"',
    '"docker:backup:pitr:scheduled:apply"',
    '"docker:backup:pitr:scheduler:install"',
    '"docker:backup:pitr:scheduler:status"',
    '"docker:backup:pitr:scheduler:run"',
    '"docker:backup:pitr:scheduler:remove"'
  ], "PITR policy and scheduler lifecycle operations must remain explicit package commands");
}
