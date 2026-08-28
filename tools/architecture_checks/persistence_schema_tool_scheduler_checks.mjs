import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { sourceWithoutComments } from "./persistence_checks_shared.mjs";

async function requireTokens(root, errors, file, tokens, message) {
  const source = sourceWithoutComments(await readFile(join(root, file), "utf8"));
  for (const token of tokens) {
    if (!source.includes(token)) errors.push(`${file}: ${message} (${token})`);
  }
}

export async function checkPostgresSchemaToolScheduler(root, errors) {
  await requireTokens(root, errors, "tools/database/check_foundry_platform_db_scale_snapshot_scheduler.mjs", [
    "defaultSnapshotSchedulerHealthOptions",
    "parseSnapshotSchedulerHealthArgs",
    "readWindowsSnapshotTaskStatus",
    "checkSnapshotSchedulerHealth",
    "snapshot_scheduler_latest_missing",
    "snapshot_scheduler_clock_skew_detected",
    "snapshot_scheduler_evidence_critical_stale",
    "snapshot_scheduler_report_path_escape",
    "snapshot_scheduler_lock_stale",
    "lockClockSkewCompliant",
    "snapshot_scheduler_recent_run_invalid",
    "snapshot_scheduler_overlap_pressure",
    "snapshot_scheduler_task_missing",
    "snapshot_scheduler_task_disabled",
    "snapshot_scheduler_task_last_run_failed",
    "snapshot_scheduler_latest_attention",
    "snapshot_scheduler_task_attention_exit",
    "snapshot_scheduler_task_overlap_policy_drift",
    "snapshot_scheduler_task_retry_policy_missing",
    "never connects to or mutates PostgreSQL",
    "process.exitCode = 1"
  ], "scheduler health must stay bounded, read-only, fail-closed, and task-configuration aware");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_db_scale_snapshot_scheduler.test.mjs", [
    "snapshot scheduler health arguments stay bounded",
    "snapshot scheduler health rejects future completion evidence",
    "snapshot scheduler health rejects a future lock timestamp",
    "snapshot scheduler health accepts fresh evidence and a hardened task",
    "snapshot scheduler health preserves attention severity for a completed strict snapshot",
    "snapshot scheduler health flags stale failed evidence, missing reports, and stale locks",
    "snapshot scheduler health fails closed on absent or drifted task configuration",
    "snapshot scheduler health rejects report and state paths outside the repository",
    "snapshot scheduler health bounds malformed and overlapping recent run evidence"
  ], "scheduler health tests must cover freshness, task drift, path boundaries, locks, and malformed evidence");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_db_scale_snapshot.mjs", [
    "pruneScaleSnapshotArtifacts",
    "reportRetention",
    "indexSegmentMaxBytes",
    "indexSegmentRetention",
    "removedReports",
    "rotatedIndex",
    "removedIndexSegments"
  ], "scale snapshot evidence must use bounded full-report retention and size-rotated compact indexes");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_db_scale_snapshot.test.mjs", [
    "pruneScaleSnapshotArtifacts bounds full reports and size-rotated index segments",
    "indexSegmentMaxBytes",
    "indexSegmentRetention"
  ], "scale snapshot tests must cover bounded report and index-segment retention");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_db_scale_snapshot_scheduled.mjs", [
    "defaultScheduledSnapshotOptions",
    "parseScheduledSnapshotArgs",
    "acquireScheduledSnapshotLock",
    "releaseScheduledSnapshotLock",
    "writeScheduledSnapshotRun",
    "runScheduledSnapshot",
    'open(lockPath, "wx")',
    "active_overlap",
    "skipped_overlap",
    "lock_clock_skew_detected",
    "failed_lock_clock_skew",
    "normalizeEvidenceAge",
    "lockStaleMs",
    "logRetention",
    "latest-status.json",
    "runScaleSnapshot",
    "ensureInsideRepo",
    "process.exitCode = 1"
  ], "scheduled scale snapshots must remain strict, bounded, overlap-safe, and repository-scoped");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_db_scale_snapshot_scheduled.test.mjs", [
    "scheduled snapshot arguments stay bounded and strict by default",
    "scheduled snapshot lock skips a live overlapping owner",
    "scheduled snapshot lock recovers a stale dead owner",
    "scheduled snapshot lock fails closed without replacing future lock evidence",
    "scheduled snapshot fails closed when completion precedes start beyond clock tolerance",
    "scheduled snapshot run records are retained with a bounded latest pointer",
    "scheduled snapshot runner writes compact success and failure evidence",
    "scheduled snapshot paths cannot escape the repository root",
    "active_overlap",
    "latest-status.json"
  ], "scheduled snapshot tests must cover overlap, stale-lock recovery, retention, evidence, and path boundaries");

  await requireTokens(root, errors, "tools/database/manage_foundry_platform_db_scale_snapshot_task.ps1", [
    'ValidateSet("Install", "Status", "RunOnce", "Remove")',
    "New-ScheduledTaskAction",
    "New-ScheduledTaskTrigger",
    "RepetitionInterval",
    "MultipleInstances IgnoreNew",
    "ExecutionTimeLimit",
    "RestartCount 3",
    "RestartInterval",
    "LogonType Interactive",
    "StartWhenAvailable",
    "Start-ScheduledTask",
    "Unregister-ScheduledTask",
    "run_foundry_platform_db_scale_snapshot_scheduled.mjs"
  ], "Windows task management must keep lifecycle operations explicit and prevent overlapping runs");

  await requireTokens(root, errors, "tools/database/manage_foundry_platform_db_scale_snapshot_task.test.mjs", [
    "scheduled task manager keeps install, status, run, and removal explicit",
    "scheduled task status is read-only and reports an absent unique task",
    "MultipleInstances IgnoreNew",
    "LogonType Interactive"
  ], "scheduled task tests must cover lifecycle contracts and read-only absent-task status");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_backup_cycle_scheduled.mjs", [
    "defaultBackupCycleOptions",
    "parseBackupCycleArgs",
    "acquireBackupCycleLock",
    "releaseBackupCycleLock",
    "backupCycleCommandPlan",
    "runBoundedCommand",
    "writeBackupCycleRun",
    "runBackupCycle",
    'open(lockPath, "wx")',
    "active_overlap",
    "skipped_overlap",
    "lock_clock_skew_detected",
    "failed_lock_clock_skew",
    "normalizeEvidenceAge",
    "isolated-restore-verification",
    "off-host-replica",
    "off-host-replica-status",
    "verified-retention",
    "strict-protection-status",
    "latest-status.json",
    "ensureInsideRepo",
    "process.exitCode = 1"
  ], "scheduled backup cycles must remain sequential, bounded, overlap-safe, restore-verified, and repository-scoped");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_backup_cycle_scheduled.test.mjs", [
    "backup cycle arguments and command plan stay bounded and ordered",
    "backup cycle lock skips live overlap and recovers stale dead owner",
    "backup cycle lock fails closed without replacing future lock evidence",
    "backup cycle fails closed when completion precedes start beyond clock tolerance",
    "successful cycle records backup, restore, retention, and strict protection evidence",
    "cycle stops before retention when restore verification fails",
    "configured off-host replica is verified before retention",
    "configured replica failure stops before retention",
    "unexpected cycle errors still release the lock and persist failure evidence",
    "backup cycle run evidence retention is bounded",
    "backup cycle state cannot escape repository root"
  ], "scheduled backup tests must cover ordering, restore gates, overlap, retention, evidence, and path boundaries");

  await requireTokens(root, errors, "tools/database/manage_foundry_platform_postgres_backup_task.ps1", [
    'ValidateSet("Install", "Status", "RunOnce", "Remove")',
    "IntervalHours = 12",
    "New-ScheduledTaskAction",
    "RepetitionInterval",
    "MultipleInstances IgnoreNew",
    "ExecutionTimeLimit",
    "RestartCount 3",
    "RestartInterval",
    "LogonType Interactive",
    "StartWhenAvailable",
    "run_foundry_platform_postgres_backup_task.ps1",
    "run_foundry_platform_postgres_backup_cycle_scheduled.mjs"
  ], "Windows backup task management must run twice daily, retry safely, and prevent overlapping cycles");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_backup_task.ps1", [
    "Set-Location -LiteralPath $repoRoot",
    "& $nodePath $runnerPath",
    "$runnerExitCode = $LASTEXITCODE",
    "exit $runnerExitCode"
  ], "Windows backup task host must use a stable non-interactive PowerShell boundary and preserve runner failures");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_backup_scheduler.mjs", [
    "defaultBackupSchedulerHealthOptions",
    "parseBackupSchedulerHealthArgs",
    "readWindowsBackupTaskStatus",
    "checkBackupSchedulerHealth",
    "backup_scheduler_latest_missing",
    "backup_scheduler_clock_skew_detected",
    "backup_scheduler_evidence_critical_stale",
    "backup_scheduler_step_contract_failed",
    "backup_scheduler_protection_not_ready",
    "backup_scheduler_replica_not_ready",
    "backup_scheduler_lock_stale",
    "backup_scheduler_lock_clock_skew_detected",
    "backup_scheduler_task_missing",
    "backup_scheduler_task_disabled",
    "backup_scheduler_task_last_run_failed",
    "backup_scheduler_task_overlap_policy_drift",
    "backup_scheduler_task_action_drift",
    "never connects to or mutates PostgreSQL",
    "process.exitCode = 1"
  ], "backup scheduler health must stay bounded, read-only, fail-closed, and task-configuration aware");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_backup_scheduler.test.mjs", [
    "backup scheduler health arguments stay bounded and strict only when requested",
    "backup scheduler health accepts fresh complete evidence and hardened task",
    "backup scheduler health rejects future completion evidence beyond clock tolerance",
    "backup scheduler health rejects a future lock timestamp",
    "backup scheduler health fails closed on stale or incomplete cycle evidence",
    "backup scheduler health requires configured off-host replica evidence and remote verification",
    "backup scheduler health detects missing and drifted Windows tasks",
    "backup scheduler health rejects evidence and state paths outside repository"
  ], "backup scheduler health tests must cover freshness, task drift, step contracts, and path boundaries");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_protection.mjs", [
    "protectionDiagnosticSpecs",
    "summarizePostgresProtection",
    "checkPostgresProtection",
    "redactProtectionDiagnosticText",
    "localRecoveryReady",
    "protectionReady",
    "offHostReplicaReady",
    "pointInTimeRecoveryReady",
    "storage_capacity_not_ready",
    "diagnostic output exceeded the bounded capture",
    "Never creates backups, restarts PostgreSQL, activates PITR, or removes Docker resources"
  ], "data protection readiness must aggregate bounded backup, scheduler, replica, PITR, and capacity evidence without mutation");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_protection.test.mjs", [
    "data protection gate requires every recovery layer for full readiness",
    "local recovery remains explicit when off-host PITR and capacity are incomplete",
    "missing local backup evidence fails closed as critical",
    "protection diagnostics are parallel bounded and read only",
    "malformed child output cannot fabricate protection readiness",
    "protection diagnostics redact credential-bearing failures",
    "failed child diagnostics expose only redacted bounded errors"
  ], "data protection readiness tests must cover complete, degraded, unavailable, bounded, and read-only states");

  await requireTokens(root, errors, "tools/database/platform_postgres_backup_replica_s3.mjs", [
    "readBackupReplicaS3Config",
    "uploadImmutableBackupReplicaFile",
    "readVerifiedBackupReplicaReceipt",
    "IfNoneMatch",
    "ChecksumSHA256",
    "MAX_DIRECTORY_ENTRIES",
    "10_000",
    "writeBackupReplicaEvidence"
  ], "off-host backup replication must stay dedicated, immutable, bounded, checksummed, and evidence-backed");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_backup_replica.mjs", [
    "checkBackupReplicaStatus",
    "backup_replica_not_configured",
    "backup_replica_evidence_missing",
    "backup_replica_evidence_stale",
    "backup_replica_clock_skew_detected",
    "backup_replica_remote_receipt_invalid",
    "offHostReady",
    "remoteReceiptVerified",
    "Never reports offHostReady"
  ], "off-host replica status must fail closed and require current remote receipt verification");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_backup_replica.test.mjs", [
    "never fabricates readiness without dedicated configuration",
    "future replica completion evidence cannot establish off-host readiness",
    "requires evidence for the latest verified encrypted backup",
    "local-only replica status remains attention",
    "remote receipt verification establishes current off-host readiness",
    "stale or contradictory remote receipt fails closed"
  ], "off-host replica tests must cover configuration, latest-backup identity, freshness, and remote proof");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_pitr_readiness.mjs", [
    "evaluatePitrReadiness",
    "readPitrEvidence",
    "pg_basebackup",
    "pitr_archive_mode_disabled",
    "pitr_archive_target_missing",
    "pitr_wal_archive_unproven",
    "pitr_base_backup_missing",
    "pitr_recovery_drill_missing",
    "pitr_recovery_drill_rto_exceeded",
    "pitr_clock_skew_detected",
    "begin transaction read only"
  ], "PITR readiness must require live WAL archive health, off-host base backup evidence, and a matching recovery drill");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_pitr_readiness.test.mjs", [
    "rejects archive-disabled pg_dump-only protection",
    "rejects future WAL, base backup, scheduler, and drill evidence",
    "requires a base backup and matching recovery drill",
    "accepts fresh WAL, off-host base backup, and matching recovery drill",
    "fails closed on stale WAL, stale evidence, RTO breach, and archiver failure",
    "PITR evidence paths stay repository-scoped"
  ], "PITR readiness tests must cover the complete recovery proof and stale or unsafe states");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_pitr_local_integration.mjs", [
    "normalizeEvidenceAge",
    "pitr_local_integration_clock_skew_detected",
    "clockSkewCompliant",
    "futureSkewMs"
  ], "local PITR evidence must fail closed when completion timestamps are in the future");

  await requireTokens(root, errors, "tools/database/platform_time_evidence.test.mjs", [
    "evidence age preserves past age and bounded future clock skew",
    "invalid evidence timestamps fail closed"
  ], "time-based storage evidence must share a tested fail-closed age normalizer");

  await requireTokens(root, errors, "tools/database/check_foundry_platform_postgres_pitr_config.mjs", [
    "readPitrConfig",
    "loadPitrEnvironment",
    "readPitrSecretStatus",
    "readPitrImageStatus",
    "checkPitrConfiguration",
    "pitr_configuration_disabled",
    "pitr_secrets_not_staged",
    "pitr_image_missing",
    "pitr_image_contract_mismatch",
    "postgresPitrImageContractSha256",
    "imageContractSha256",
    "enableReady",
    "aes-256-cbc",
    "tlsVerification"
  ], "PITR activation configuration must be explicit, off-host, encrypted, secret-file staged, and image pinned");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_base_backup.mjs", [
    "pitrBaseBackupCommandPlan",
    "parsePgBackRestJson",
    "parsePgBackRestBaseBackupInfo",
    "writePitrBaseBackupEvidence",
    "runPitrBaseBackup",
    "live-archive-settings",
    "pre-backup-archive-check",
    "repository-info-before",
    "backupType",
    "post-backup-archive-check",
    "repository-info",
    "backupIdentitySha256",
    "offHostVerified",
    "buildPitrBackupCapacitySnapshot",
    "recommendedBackupCapacityBytes",
    "Defaults to a read-only plan"
  ], "PITR base backups must remain dry-run by default and prove archive, repository, identity, and evidence gates");

  await requireTokens(root, errors, "tools/database/postgres-pgbackrest/foundry-pgbackrest-contract.test.mjs", [
    "pins the PostgreSQL base digest and package version",
    "keeps repository credentials private and configuration fail-closed",
    "PITR Compose overlay is opt-in, persistent, encrypted, and restart-explicit"
  ], "pgBackRest image and Compose contracts must stay pinned, private, persistent, and opt-in");

  await requireTokens(root, errors, "tools/database/postgres-pgbackrest/foundry-pgbackrest-image.test.mjs", [
    "pinned PostgreSQL image contains the expected pgBackRest version",
    "creates a private encrypted S3 repository configuration",
    "rejects direct PITR startup on an empty data directory"
  ], "pgBackRest image tests must cover package identity, private configuration, and controlled activation startup");

  await requireTokens(root, errors, "tools/database/postgres-pgbackrest/Dockerfile", [
    "postgis/postgis:18-3.6-alpine@sha256:",
    "PGBACKREST_PACKAGE_VERSION=2.58.0-r0",
    "pgbackrest=${PGBACKREST_PACKAGE_VERSION}",
    "pgbackrest version",
    "FOUNDRY_PITR_CONTRACT_SHA256",
    "io.foundry.postgres-pitr.contract-sha256",
    "foundry-pgbackrest-entrypoint.sh"
  ], "pgBackRest PostgreSQL image must pin both its base digest and package version");

  await requireTokens(root, errors, "tools/database/build_foundry_platform_postgres_pitr_image.mjs", [
    "postgresPitrImageContractSha256",
    "FOUNDRY_PITR_CONTRACT_SHA256=",
    "readPitrImageStatus",
    "does not contain the current source contract identity"
  ], "pgBackRest image builds must inject and verify the current source contract identity");

  await requireTokens(root, errors, "tools/database/postgres-pgbackrest/foundry-pgbackrest-entrypoint.sh", [
    "PLATFORM_POSTGRES_PITR_ENABLED",
    "/run/secrets/platform_pgbackrest_s3_key",
    "/run/secrets/platform_pgbackrest_s3_key_secret",
    "/run/secrets/platform_pgbackrest_cipher_pass",
    "repo1-type=s3",
    "pg1-user=%s",
    "repo1-storage-verify-tls=y",
    "repo1-cipher-type=aes-256-cbc",
    "repo1-retention-archive-type=full",
    "repo1-retention-archive=%s",
    "archive-async=y",
    "chmod 0600",
    "install -d -o postgres -g postgres -m 0700",
    "exec su-exec postgres",
    "[ -s \"$pg_path/PG_VERSION\" ]",
    "PITR activation requires an initialized PostgreSQL data directory",
    "--no-online",
    "stanza-create"
  ], "pgBackRest entrypoint must generate private TLS-verified client-encrypted repository configuration");

  await requireTokens(root, errors, "compose.postgres-pitr.yaml", [
    "archive_mode=on",
    "archive_command=pgbackrest",
    "restore_command=pgbackrest",
    "PLATFORM_POSTGRES_PITR_ARCHIVE_TIMEOUT_SECONDS:-3600",
    "foundry_platform_pgbackrest_spool:/var/spool/pgbackrest",
    "platform_pgbackrest_s3_key",
    "platform_pgbackrest_s3_key_secret",
    "platform_pgbackrest_cipher_pass"
  ], "PITR Compose overlay must keep WAL archiving explicit, persistent, secret-file backed, and restore-capable");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_base_backup.test.mjs", [
    "arguments and command plan remain explicit, bounded, and ordered",
    "deterministic encrypted off-host base-backup evidence",
    "fails closed on repository, encryption, identity, or backup gaps",
    "defaults to a non-mutating plan",
    "applies every gate before writing evidence",
    "measures retained backup amplification and forecasts the full/diff/incr policy",
    "stops on the first failed archive or backup step"
  ], "PITR base backup tests must cover planning, ordering, identity, evidence, and fail-closed execution");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_recovery_drill.mjs", [
    "parsePitrRecoveryDrillArgs",
    "pitrRecoveryDrillPlan",
    "writePitrRecoveryDrillEvidence",
    "runPitrRecoveryDrill",
    "--acknowledge-source-probe",
    "baseBackupIdentitySha256",
    "dedicated-egress-only",
    "cleanupVerified",
    "Writes evidence only after"
  ], "PITR recovery drills must be explicit, base-backup-bound, isolated, reconciled, and cleanup-verified before evidence");

  await requireTokens(root, errors, "tools/database/platform_postgres_pitr_recovery_drill_runtime.mjs", [
    "createPitrRecoveryDrillRuntime",
    "verifyDrillTargetsAvailable",
    "foundry.platform.purpose=pitr-recovery-drill",
    "pgbackrest-target-time-restore",
    "--target-action=promote",
    "listen_addresses=",
    "source-probe-cleanup-verify",
    "recovery-isolation-inspect",
    "verifyCleanup"
  ], "PITR recovery runtime must use target-time restore, zero-listener isolation, and verified disposable resources");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_recovery_drill.test.mjs", [
    "arguments require explicit apply and bound all deadlines",
    "binds one encrypted base backup and explicit isolation",
    "defaults to a non-mutating plan",
    "requires explicit source-probe acknowledgement",
    "writes evidence only after cleanup",
    "still removes the source probe and isolated resources",
    "refuses an unverified or mismatched base backup"
  ], "PITR drill tests must prove dry-run safety, target-boundary evidence, failure cleanup, and backup identity binding");

  await requireTokens(root, errors, "tools/database/platform_postgres_pitr_recovery_drill_runtime.test.mjs", [
    "emits a selected target-time restore and verifies isolated reconciliation",
    "fails before mutation when any target resource name already exists",
    "--set=20260810-000000F",
    "--target-action=promote",
    "listen_addresses=",
    "platform_pgbackrest_cipher_pass"
  ], "PITR runtime tests must cover exact backup selection, target-time recovery, secret mounts, listener isolation, and collision safety");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_activation.mjs", [
    "parsePitrActivationArgs",
    "writePitrActivationEvidence",
    "runPitrActivation",
    "--acknowledge-postgres-restart",
    "fresh encrypted logical backup plus isolated restore verification",
    "automaticRollbackPerformed: false",
    "runPitrBaseBackup",
    "continuity(before, after)"
  ], "PITR activation must remain backup-first, restart-explicit, continuity-verified, and base-backup-gated without unsafe automatic rollback");

  await requireTokens(root, errors, "tools/database/platform_postgres_pitr_activation_runtime.mjs", [
    "createPitrActivationRuntime",
    "activation-compose-config",
    "--no-deps",
    "--force-recreate",
    "activation-stanza-create",
    "activation-archive-precheck",
    "activation-wal-switch",
    "activation-archive-postcheck"
  ], "PITR activation runtime must recreate only PostgreSQL and prove archive initialization before base backup");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_activation.test.mjs", [
    "defaults to a read-only restart plan",
    "refuses a required restart without explicit acknowledgement",
    "backs up before restart and writes evidence after archive and base-backup verification",
    "stops before restart when the fresh safety backup is incomplete",
    "fails closed on data-volume or system-identity discontinuity",
    "already-active PITR skips restart and safety backup"
  ], "PITR activation tests must cover dry-run, acknowledgement, backup ordering, continuity, and idempotent activation");

  await requireTokens(root, errors, "tools/database/platform_postgres_pitr_activation_runtime.test.mjs", [
    "recreates only PostgreSQL and preserves explicit continuity probes",
    "rejects an ambiguous source data-volume identity",
    "--no-deps",
    "--force-recreate",
    "activation-archive-postcheck"
  ], "PITR activation runtime tests must prevent ambiguous volumes and broad service recreation");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_local_s3_integration.mjs", [
    "parsePitrLocalS3IntegrationArgs",
    "pitrLocalS3IntegrationPlan",
    "runPitrLocalS3Integration",
    "--yes",
    "platform_postgres_pitr_local_s3_integration_evidence",
    "establishesProductionReadiness: false",
    "cleanupVerified",
    "local-only"
  ], "local S3 PITR integration must be explicit, cleanup-verified, and unable to claim production readiness");

  await requireTokens(root, errors, "tools/database/platform_postgres_pitr_local_s3_integration_runtime.mjs", [
    "minio/minio@sha256:",
    "minio/mc@sha256:",
    "repo1-storage-verify-tls=y",
    "--no-online",
    "--target-action=promote",
    "foundry.platform.purpose=pitr-local-s3-integration",
    "cleanup",
    "verifyCleanup"
  ], "local S3 PITR runtime must pin images, verify TLS, restore to a target time, and remove isolated resources");

  await requireTokens(root, errors, "tools/database/run_foundry_platform_postgres_pitr_local_s3_integration.test.mjs", [
    "requires explicit confirmation and bounded deadlines",
    "defaults to a non-mutating plan",
    "success writes evidence only after reconciliation, inventory, and cleanup"
  ], "local S3 integration tests must cover dry-run safety, explicit mutation, and cleanup-gated evidence");

  await requireTokens(root, errors, "tools/database/platform_postgres_pitr_local_s3_integration_contract.test.mjs", [
    "runtime pins images and requires trusted TLS plus client-side repository encryption",
    "runner cannot be interpreted as off-host or production readiness evidence",
    "assert.doesNotMatch(runtime, /max_connections=/u)"
  ], "local S3 integration contracts must cover image identity, listener isolation, and recovery compatibility");

  await requireTokens(root, errors, "package.json", [
    '"db:execution-payloads:gc:test"',
    '"db:protection:status"',
    '"db:protection:status:strict"',
    '"db:protection:status:test"',
    '"docker:backup:cycle:scheduled"',
    '"docker:backup:scheduler:status:strict"',
    '"docker:backup:scheduler:health:test"',
    '"docker:backup:replica:s3:apply"',
    '"docker:backup:replica:status:strict"',
    '"docker:backup:replica:test"',
    '"docker:backup:pitr:status:strict"',
    '"docker:backup:pitr:config:strict"',
    '"docker:backup:pitr:image:build"',
    '"docker:backup:pitr:image:test"',
    '"docker:backup:pitr:base:apply"',
    '"docker:backup:pitr:activate:apply"',
    '"docker:backup:pitr:drill:apply"',
    '"docker:backup:pitr:integration:apply"',
    '"docker:backup:pitr:integration:test"',
    '"docker:backup:pitr:test"',
    '"docker:backup:scheduler:install"',
    '"docker:backup:scheduler:run"'
  ], "backup cycle, health, installation, and run operations must remain explicit package commands");

  await requireTokens(root, errors, ".github/workflows/quality.yml", [
    'FOUNDRY_OBJECT_INDEX_SEAL_POSTGRES_SMOKE: "1"',
    'FOUNDRY_EXECUTION_PAYLOAD_BLOB_GC_POSTGRES_SMOKE: "1"',
    'FOUNDRY_DATA_CONNECTION_REGISTRY_REDIS_SMOKE: "1"',
    "npm run db:execution-payloads:gc:test",
    "registry_materialization_redis_smoke.test.ts"
  ], "infrastructure CI must execute the database seal invariant and real execution payload blob GC smoke");

  await requireTokens(root, errors, "tools/database/maintain_foundry_platform_execution_payload_blobs.mjs", [
    "defaultExecutionPayloadBlobGcOptions",
    "executionPayloadBlobGcPlanSql",
    "executionPayloadBlobGcDeleteSql",
    "pg_try_advisory_xact_lock",
    "for update of payloads skip locked",
    "platform_executions executions",
    "platform_execution_attempts attempts",
    "maintainExecutionPayloadBlobs"
  ], "execution payload blob GC must remain age-gated, bounded, locked, and reference-safe");

  await requireTokens(root, errors, "apps/api/schema/baseline/manifest.json", [
    '"zz_execution_payload_blob_gc.sql"'
  ], "execution payload blob GC support must remain an append-only checksum-pinned schema module");
}
