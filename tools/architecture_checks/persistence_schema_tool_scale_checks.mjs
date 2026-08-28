import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sourceWithoutComments } from './persistence_checks_shared.mjs';

export async function checkPostgresSchemaToolScale(root, errors) {
  const benchmarkSoakFile = "tools/database/run_foundry_platform_db_benchmark_soak.mjs";
  const benchmarkSoakSource = sourceWithoutComments(await readFile(join(root, benchmarkSoakFile), "utf8"));
  for (const token of [
    "defaultBenchmarkSoakOptions",
    "parseBenchmarkSoakArgs",
    "benchmarkSoakBenchmarkArgs",
    "benchmarkSoakCleanupArgs",
    "parseJsonOutput",
    "summarizeBenchmarkSoak",
    "benchmarkSoakSeriesArtifactPaths",
    "summarizeBenchmarkSoakSeries",
    "writeBenchmarkSoakSeriesArtifacts",
    "writeBenchmarkSoakSeriesStartArtifacts",
    "appendBenchmarkSoakSeriesProgress",
    "runBenchmarkSoak",
    "runBenchmarkSoakSeries",
    "postgres:benchmark",
    "--dry-run",
    "--assume-schema-current",
    "--cleanup",
    "--yes",
    "--strict",
    "--min-ops-per-second",
    "--min-total-operations",
    "--min-series-total-operations",
    "--min-worker-count",
    "--iterations",
    "--interval-ms",
    "--resume-started-at",
    "artifacts/db-benchmark-soak-series",
    "soak-series-latest.json",
    "soak-series-index.jsonl",
    "manifestPath",
    "progressPath",
    "series_started",
    "snapshot_completed",
    "series_aborted",
    "series_resumed",
    "snapshot_reused",
    "series_completed",
    "benchmark soak series resume manifest does not match command plan",
    "db:locks:status:strict",
    "cleanupHygiene",
    "cleanup_residual_rows",
    "cleanup_hygiene_failed",
    "benchmark_soak_series_snapshot_not_ok",
    "benchmark_soak_series_total_operations_below_minimum",
    "throughput_below_minimum",
    "total_operations_below_minimum",
    "worker_count_below_minimum",
    "write_impact_critical",
    "Defaults to dry-run",
    "Cleanup is scoped",
    "process.exitCode = 1"
  ]) {
    if (!benchmarkSoakSource.includes(token)) {
      errors.push(`${benchmarkSoakFile}: benchmark soak runner must remain dry-run-first, run current-schema concurrent writes only with --yes, and verify locks plus cleanup (${token})`);
    }
  }
  const benchmarkSoakTestFile = "tools/database/run_foundry_platform_db_benchmark_soak.test.mjs";
  const benchmarkSoakTestSource = sourceWithoutComments(await readFile(join(root, benchmarkSoakTestFile), "utf8"));
  for (const token of [
    "parseBenchmarkSoakArgs",
    "benchmarkSoakBenchmarkArgs",
    "benchmarkSoakCleanupArgs",
    "parseJsonOutput",
    "summarizeBenchmarkSoak",
    "summarizeBenchmarkSoakSeries",
    "writeBenchmarkSoakSeriesArtifacts",
    "runBenchmarkSoakSeries",
    "defaultBenchmarkSoakOptions",
    "postgres-benchmark-soak-route",
    "--min-ops-per-second",
    "--min-total-operations",
    "--min-series-total-operations",
    "--min-worker-count",
    "--iterations",
    "--interval-ms",
    "--resume-started-at",
    "--assume-schema-current",
    "--cleanup",
    "resumes successful completed snapshots from progress JSONL",
    "strict benchmark soak series aborts immediately after the first non-ok snapshot",
    "refuses to resume when the series command plan changed",
    "series_resumed",
    "snapshot_reused",
    "write_impact_attention",
    "cleanupHygiene",
    "throughput_below_minimum",
    "cleanup_hygiene_failed",
    "total_operations_below_minimum",
    "benchmark_soak_series_total_operations_below_minimum",
    "worker_count_below_minimum",
    "cleanup_residual_rows",
    "soak-series-index.jsonl"
  ]) {
    if (!benchmarkSoakTestSource.includes(token)) {
      errors.push(`${benchmarkSoakTestFile}: benchmark soak runner tests must cover default dry-run, apply commands, JSON parsing, throughput findings, and cleanup residuals (${token})`);
    }
  }
  const scaleGateFile = "tools/database/run_foundry_platform_db_scale_gate.mjs";
  const scaleGateSource = sourceWithoutComments(await readFile(join(root, scaleGateFile), "utf8"));
  for (const token of [
    "defaultScaleGateOptions",
    "parseScaleGateArgs",
    "buildScaleGateCommandPlan",
    "summarizeScaleGateRun",
    "runScaleGate",
    "db:readiness:status",
    "db:storage:status:strict",
    "db:capacity:status:strict",
    "db:conflict-keys:status:strict",
    "db:materializations:status:strict",
    "db:projections:status:strict",
    "db:locks:status:strict",
    "db:query-plans:status:strict",
    "db:query-plans:production-review:strict",
    "db:query-plans:production-seed",
    "db:maintenance:run",
    "db:scale:evidence:status",
    "db:query-plans:probe",
    "db:retention:archive:probe",
    "db:benchmark:soak",
    "--scale-evidence-profile",
    "--scale-evidence-within-ms",
    "--skip-scale-evidence-status",
    "--require-completed-profile",
    "--require-completed-within-ms",
    "--query-plan-rows",
    "--query-plan-production-seed-rows",
    "--skip-query-plan-production-seed",
    "--require-completed-min-query-plan-production-seed-rows",
    "--require-completed-max-query-plan-production-seed-cleanup-residual-rows",
    "--archive-rows",
    "--benchmark-batches",
    "--min-total-operations",
    "--min-worker-count",
    "gate_json_missing",
    "gate_status_not_ok",
    "Defaults to dry-run",
    "rollback-scoped",
    "benchmark-namespace scoped",
    "process.exitCode = 1"
  ]) {
    if (!scaleGateSource.includes(token)) {
      errors.push(`${scaleGateFile}: scale gate must remain dry-run-first and compose readiness, query-plan, archive, and benchmark soak gates (${token})`);
    }
  }
  const scaleGateTestFile = "tools/database/run_foundry_platform_db_scale_gate.test.mjs";
  const scaleGateTestSource = sourceWithoutComments(await readFile(join(root, scaleGateTestFile), "utf8"));
  for (const token of [
    "parseScaleGateArgs",
    "buildScaleGateCommandPlan",
    "summarizeScaleGateRun",
    "parseJsonOutput",
    "db:storage:status:strict",
    "db:capacity:status:strict",
    "projections",
    "query-plan-production-review",
    "db:query-plans:production-review:strict",
    "scale-evidence-status",
    "query-plan-probe",
    "query-plan-production-seed",
    "archive-probe",
    "benchmark-soak",
    "db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-within-ms 604800000",
    "--min-total-operations 100000 --min-worker-count 10",
    "gate_failed",
    "gate_json_missing",
    "gate_status_not_ok"
  ]) {
    if (!scaleGateTestSource.includes(token)) {
      errors.push(`${scaleGateTestFile}: scale gate tests must cover dry-run planning, child command wiring, JSON parsing, and failed gates (${token})`);
    }
  }
  const scaleSnapshotFile = "tools/database/run_foundry_platform_db_scale_snapshot.mjs";
  const scaleSnapshotSource = sourceWithoutComments(await readFile(join(root, scaleSnapshotFile), "utf8"));
  for (const token of [
    "defaultScaleSnapshotOptions",
    "parseScaleSnapshotArgs",
    "buildScaleSnapshotCommandPlan",
    "runBoundedSnapshotCommand",
    "commandTimeoutMs",
    "commandMaxOutputBytes",
    "summarizeScaleSnapshotRun",
    "writeScaleSnapshotArtifacts",
    "runScaleSnapshot",
    "db:readiness:status",
    "docker:backup:status",
    "skipBackup",
    "backupProtectionStatus",
    "backupFutureSkewHours",
    "backupClockSkewCompliant",
    "backupSchedulerStatus",
    "backupSchedulerLatestFutureSkewMs",
    "backupSchedulerClockSkewCompliant",
    "backupSchedulerLockClockSkewCompliant",
    "backup-replica",
    "docker:backup:replica:status",
    "pitr-readiness",
    "docker:backup:pitr:status",
    "backupReplicaOffHostReady",
    "backupReplicaClockSkewCompliant",
    "pitrClockSkewCompliant",
    "pitrLocalIntegrationClockSkewCompliant",
    "pitrRecoveryDrillPresent",
    "fullDataProtectionReady",
    "storageClockStatus",
    "storageServerClockAbsoluteDriftMs",
    "storageDockerReclaimableVolumeBytes",
    "storageDockerExternalDanglingVolumeBytes",
    "dockerVolumeAuditFutureDatedVolumeCount",
    "dockerVolumeAuditMaximumFutureSkewMs",
    "dockerVolumeAuditClockSkewCompliant",
    "docker:backup:scheduler:status",
    "storageDurabilityStatus",
    "storageFsync",
    "storageFullPageWrites",
    "storageSynchronousCommit",
    "storageDataChecksums",
    "storagePitrCapable",
    "--summary-only",
    "backupProtectionReady",
    "backupLatestRestoreDurationSeconds",
    "db:storage:status",
    "readStorageTrendSamples",
    "storageTrendSampleFromScaleSnapshot",
    "compactStorageTableMetrics",
    "tableStorage",
    "storageDatabaseBytes",
    "storageUserRelationBytes",
    "storageUncapturedUserRelationBytes",
    "storageMetric",
    "storage-trend",
    "db:capacity:status",
    "backup-protection",
    "backup-scheduler",
    "docker:backup:status",
    "encrypted backup RPO and isolated restore RTO protection",
    "db:conflict-keys:status",
    "db:materializations:status",
    "db:projections:status",
    "db:locks:status",
    "db:query-plans:status",
    "db:query-plans:production-review",
    "db:maintenance:run",
    "retentionMaintenanceStatus",
    "retentionEstimatedTargetRows",
    "retentionDeletedRows",
    "index.jsonl",
    "storageTotalBytes",
    "storageDatabaseStatus",
    "storageDatabaseBytes",
    "storageUncapturedUserRelationBytes",
    "storageGrowthBytesPerDay",
    "storageTempTrendStatus",
    "storageTempBytesPerDay",
    "storageTempDatabaseWrittenBytesPerHour",
    "storageTempStatementAttributionAvailable",
    "storageTempStatementAttributionWindowSkewMs",
    "storageTempStatementAttributionReason",
    "storageWalStatus",
    "storageDurabilityStatus",
    "storageFsync",
    "storageFullPageWrites",
    "storageSynchronousCommit",
    "storageDataChecksums",
    "storagePitrCapable",
    "storageWalConfigurationStatus",
    "storageMaxSlotWalRetentionUnlimited",
    "storageWalDirectoryBytes",
    "storageReplicationSlotRetainedBytes",
    "storageWalArchiverStatus",
    "storageClusterTablespaceBytes",
    "storageTablespaceFreeBytesAvailable",
    "storageHostDiskAvailableBytes",
    "storageHostDiskAvailableRatio",
    "storageHostBackingDiskAvailableBytes",
    "storageIoAverageFsyncMs",
    "storageIoReadTimeMs",
    "storageIoTrendStatus",
    "storageIoReadIops",
    "storageIoIntervalAverageFsyncMs",
    "storageHostDiskTrendStatus",
    "storageHostBackingDiskDaysToWarning",
    "latest.json",
    "Does not run high-cardinality probes",
    "--no-write",
    "--output-dir",
    "snapshot_json_missing",
    "snapshot_status_not_ok",
    "snapshot_command_timeout",
    "snapshot_output_overflow",
    "process.exitCode = 1"
  ]) {
    if (!scaleSnapshotSource.includes(token)) {
      errors.push(`${scaleSnapshotFile}: scale snapshot runner must stay lightweight, write trendable artifacts, and compose only read-only or dry-run status evidence (${token})`);
    }
  }
  const scaleSnapshotTestFile = "tools/database/run_foundry_platform_db_scale_snapshot.test.mjs";
  const scaleSnapshotTestSource = sourceWithoutComments(await readFile(join(root, scaleSnapshotTestFile), "utf8"));
  for (const token of [
    "parseScaleSnapshotArgs",
    "buildScaleSnapshotCommandPlan",
    "summarizeScaleSnapshotRun",
    "snapshot child execution bounds output bytes and fails closed on overflow",
    "snapshot child execution enforces a bounded timeout",
    "summarizeScaleSnapshotRun reports timeout and output overflow explicitly",
    "writeScaleSnapshotArtifacts",
    "scaleSnapshotArtifactPaths",
    "db:capacity:status",
    "backup-protection",
    "docker:backup:status",
    "encrypted backup RPO and restore RTO evidence",
    "backupProtectionStatus",
    "backupFutureSkewHours",
    "backupClockSkewCompliant",
    "backup-scheduler",
    "docker:backup:scheduler:status",
    "automatic backup scheduler evidence",
    "backupSchedulerStatus",
    "backupSchedulerLatestFutureSkewMs",
    "backupSchedulerClockSkewCompliant",
    "backupSchedulerLockClockSkewCompliant",
    "full disaster recovery readiness",
    "backupReplicaOffHostReady",
    "backupReplicaClockSkewCompliant",
    "pitrClockSkewCompliant",
    "pitrLocalIntegrationClockSkewCompliant",
    "pitrRecoveryDrillPresent",
    "fullDataProtectionReady",
    "storageClockStatus",
    "storageServerClockAbsoluteDriftMs",
    "storageDockerReclaimableVolumeBytes",
    "storageDockerExternalDanglingVolumeBytes",
    "dockerVolumeAuditFutureDatedVolumeCount",
    "dockerVolumeAuditMaximumFutureSkewMs",
    "dockerVolumeAuditClockSkewCompliant",
    "storage-trend",
    "compactStorageTableMetrics",
    "storageTotalBytes",
    "storageDatabaseStatus",
    "storageDatabaseBytes",
    "database_physical_bytes_v1",
    "storageGrowthBytesPerDay",
    "storageTrendClockSkewCompliant",
    "storageTrendFutureSamplesExcluded",
    "storageTempTrendStatus",
    "storageTempBytesPerDay",
    "storageTempDatabaseWrittenBytesPerHour",
    "storageTempStatementAttributionAvailable",
    "temp_io_attribution_windows_misaligned",
    "storageWalStatus",
    "storageWalConfigurationStatus",
    "storageWalDirectoryBytes",
    "storageReplicationSlots",
    "storageClusterTablespaceBytes",
    "storageHostDiskAvailableBytes",
    "storageHostBackingDiskAvailableBytes",
    "storageIoAverageFsyncMs",
    "storageIoTrendStatus",
    "storageIoReadIops",
    "storageHostDiskTrendStatus",
    "storageHostDiskDaysToWarning",
    "db:query-plans:production-review",
    "db:maintenance:run",
    "maintenance retention and partition counters",
    "retentionMaintenanceStatus",
    "retentionEstimatedTargetRows",
    "retentionDeletedRows",
    "benchmark-soak",
    "snapshot_command_failed",
    "snapshot_status_critical",
    "index.jsonl"
  ]) {
    if (!scaleSnapshotTestSource.includes(token)) {
      errors.push(`${scaleSnapshotTestFile}: scale snapshot tests must cover planning, status findings, and trendable artifact output (${token})`);
    }
  }
  const storageTrendFile = "tools/database/check_foundry_platform_db_storage_trend.mjs";
  const storageTrendSource = sourceWithoutComments(await readFile(join(root, storageTrendFile), "utf8"));
  for (const token of [
    "defaultStorageTrendOptions",
    "parseStorageTrendArgs",
    "storageTrendSampleFromScaleSnapshot",
    "readStorageTrendSamples",
    "analyzeStorageTrend",
    "checkStorageTrend",
    "report_too_large",
    "storage_trend_samples_missing",
    "storage_trend_sample_stale",
    "storage_trend_clock_skew_detected",
    "storage_trend_evidence_insufficient",
    "storage_growth_rate_attention",
    "storage_growth_rate_critical",
    "storage_physical_reclaim_observed",
    "storage_metric_transition_observed",
    "incompatibleSamples",
    "temp_spill_evidence_insufficient",
    "temp_spill_rate_attention",
    "temp_spill_rate_critical",
    "temp_spill_stats_reset_observed",
    "io_interval_evidence_insufficient",
    "io_interval_latency_attention",
    "io_interval_latency_critical",
    "io_stats_reset_observed",
    "disk_consumption_evidence_insufficient",
    "host_disk_exhaustion_forecast_attention",
    "host_disk_exhaustion_forecast_critical",
    "host_disk_capacity_epoch_reset",
    "pairRates",
    "topGrowingTables",
    "topReclaimedTables",
    "newlyObservedTables",
    "--snapshot-dir",
    "--max-report-bytes",
    "--table-limit",
    "--contributor-limit",
    "--minimum-temp-span-hours",
    "--warning-temp-bytes-per-day",
    "--critical-temp-bytes-per-day",
    "--minimum-io-span-hours",
    "--minimum-io-operations",
    "--warning-interval-io-ms",
    "--critical-interval-io-ms",
    "--minimum-disk-samples",
    "--minimum-disk-span-hours",
    "--warning-disk-forecast-days",
    "--critical-disk-forecast-days",
    "--strict",
    "never connects to or mutates PostgreSQL",
    "process.exitCode = 1"
  ]) {
    if (!storageTrendSource.includes(token)) {
      errors.push(`${storageTrendFile}: storage trend diagnostics must remain bounded, read-only, reclaim-aware, and strict-capable (${token})`);
    }
  }
  const storageTrendTestFile = "tools/database/check_foundry_platform_db_storage_trend.test.mjs";
  const storageTrendTestSource = sourceWithoutComments(await readFile(join(root, storageTrendTestFile), "utf8"));
  for (const token of [
    "parseStorageTrendArgs",
    "storageTrendSampleFromScaleSnapshot",
    "readStorageTrendSamples",
    "analyzeStorageTrend",
    "storage_growth_rate_attention",
    "storage_trend_evidence_insufficient",
    "storage_physical_reclaim_observed",
    "storage_metric_transition_observed",
    "database_physical_bytes_v1",
    "temp_spill_rate_attention",
    "temp_spill_stats_reset_observed",
    "io_interval_latency_attention",
    "io_stats_reset_observed",
    "host_disk_exhaustion_forecast_critical",
    "host_disk_capacity_epoch_reset",
    "storage_trend_sample_stale",
    "storage trend rejects a latest snapshot from the future",
    "futureSamplesExcluded",
    "topGrowingTables",
    "topReclaimedTables",
    "newlyObservedTables"
  ]) {
    if (!storageTrendTestSource.includes(token)) {
      errors.push(`${storageTrendTestFile}: storage trend tests must cover bounded loading, sustained growth, reclaim reset, and stale evidence (${token})`);
    }
  }
  const dockerVolumeAuditFile = "tools/database/audit_foundry_platform_docker_volumes.mjs";
  const dockerVolumeAuditSource = sourceWithoutComments(await readFile(join(root, dockerVolumeAuditFile), "utf8"));
  for (const token of [
    "normalizeEvidenceAge",
    "docker_volume_clock_skew_detected",
    "futureDatedVolumeCount",
    "maximumFutureSkewMs",
    "clockSkewCompliant",
    "autoRemovalAllowed: false"
  ]) {
    if (!dockerVolumeAuditSource.includes(token)) {
      errors.push(`${dockerVolumeAuditFile}: Docker volume audits must fail closed on future timestamps and never authorize automatic removal (${token})`);
    }
  }
  const dockerVolumeAuditTestFile = "tools/database/audit_foundry_platform_docker_volumes.test.mjs";
  const dockerVolumeAuditTestSource = sourceWithoutComments(await readFile(join(root, dockerVolumeAuditTestFile), "utf8"));
  for (const token of [
    "Docker volume ownership rejects future creation timestamps",
    "docker_volume_clock_skew_detected",
    "autoRemovalAllowed === false"
  ]) {
    if (!dockerVolumeAuditTestSource.includes(token)) {
      errors.push(`${dockerVolumeAuditTestFile}: Docker volume audit tests must cover future timestamps and deletion safety (${token})`);
    }
  }
  const scaleEvidenceFile = "tools/database/run_foundry_platform_db_scale_evidence.mjs";
  const scaleEvidenceSource = sourceWithoutComments(await readFile(join(root, scaleEvidenceFile), "utf8"));
  for (const token of [
    "defaultScaleEvidenceOptions",
    "scaleEvidenceProfiles",
    "parseScaleEvidenceArgs",
    "parseScaleEvidenceStatusArgs",
    "classifyOpenScaleEvidenceRun",
    "buildScaleEvidenceCommandPlan",
    "buildScaleEvidenceRunManifest",
    "describeScaleEvidenceDatabaseTarget",
    "estimateScaleEvidenceScheduleDelayMs",
    "summarizeScaleEvidenceRun",
    "writeScaleEvidenceStartArtifacts",
    "appendScaleEvidenceProgress",
    "writeScaleEvidenceArtifacts",
    "readScaleEvidenceStatus",
    "runScaleEvidence",
    "smoke",
    "multi-hour",
    "unsupported scale evidence profile",
    "db:scale:snapshot",
    "db:query-plans:evidence",
    "db:query-plans:production-seed",
    "db:benchmark:soak",
    "--query-plan-iterations",
    "--benchmark-iterations",
    "--profile",
    "--status",
    "--strict",
    "--resume-started-at",
    "--stale-grace-ms",
    "--stale-after-ms",
    "--clock-skew-tolerance-minutes",
    "--require-completed-within-ms",
    "--require-completed-profile",
    "--require-completed-min-query-plan-iterations",
    "--require-completed-min-query-plan-interval-ms",
    "--require-completed-min-query-plan-rows",
    "--require-completed-min-query-plan-production-seed-rows",
    "--require-completed-max-query-plan-production-seed-cleanup-residual-rows",
    "--require-completed-min-benchmark-iterations",
    "--require-completed-min-series-total-operations",
    "scaleEvidenceProfileMinimums",
    "buildScaleEvidenceProfileContract",
    "scale_evidence_completed_run_below_profile_contract",
    "--min-series-total-operations",
    "artifacts/db-scale-evidence",
    "runManifest",
    "estimatedScheduleDelayMs",
    "databaseTarget",
    "manifestPath",
    "progressPath",
    "resumeStartedAt",
    "command_started",
    "command_completed",
    "run_aborted",
    "guardIntervalMs",
    "guardFn",
    "guardFailed",
    "source or schema changed while",
    "run_resumed",
    "command_reused",
    "run_completed",
    "running",
    "interrupted",
    "latestCompleted",
    "requiredCompleted",
    "childSeries",
    "readScaleEvidenceChildSeriesStatus",
    "queryPlanEvidence",
    "queryPlanProductionSeed",
    "benchmarkSoak",
    "startedSnapshots",
    "completedSnapshots",
    "lastSnapshotIteration",
    "childProgressParseErrors",
    "scale_evidence_run_interrupted",
    "scale_evidence_child_series_progress_parse_error",
    "scale_evidence_completed_run_missing",
    "scale_evidence_completed_run_stale",
    "scale_evidence_clock_skew_detected",
    "scale_evidence_completed_run_clock_skew_detected",
    "invalid_clock_skew",
    "normalizeEvidenceAge",
    "scale_evidence_artifacts_missing",
    "scale evidence resume manifest does not match command plan",
    "index.jsonl",
    "latest.json",
    "scale_evidence_json_missing",
    "scale_evidence_status_not_ok",
    "process.exitCode = 1"
  ]) {
    if (!scaleEvidenceSource.includes(token)) {
      errors.push(`${scaleEvidenceFile}: scale evidence runner must remain dry-run-first and compose snapshots, query-plan evidence series, and benchmark soak series (${token})`);
    }
  }
  const scaleEvidenceTestFiles = [
    "tools/database/run_foundry_platform_db_scale_evidence.test.mjs",
    "tools/database/run_foundry_platform_db_scale_evidence_status.test.mjs",
    "tools/database/run_foundry_platform_db_scale_evidence_health_contract.test.mjs",
    "tools/database/run_foundry_platform_db_scale_evidence_summary.test.mjs",
    "tools/database/run_foundry_platform_db_scale_evidence.test_support.mjs"
  ];
  const scaleEvidenceTestSource = sourceWithoutComments((await Promise.all(
    scaleEvidenceTestFiles.map((file) => readFile(join(root, file), "utf8"))
  )).join("\n"));
  for (const token of [
    "parseScaleEvidenceArgs",
    "parseScaleEvidenceStatusArgs",
    "scaleEvidenceProfiles",
    "readScaleEvidenceStatus",
    "buildScaleEvidenceCommandPlan",
    "buildScaleEvidenceRunManifest",
    "describeScaleEvidenceDatabaseTarget",
    "estimateScaleEvidenceScheduleDelayMs",
    "summarizeScaleEvidenceRun",
    "writeScaleEvidenceStartArtifacts",
    "writeScaleEvidenceArtifacts",
    "scaleEvidenceArtifactPaths",
    "query-plan-evidence-series",
    "query-plan-production-seed",
    "benchmark-soak-series",
    "applies scale evidence profiles before explicit overrides",
    "accepts an explicit resume timestamp",
    "accepts status directory and stale thresholds",
    "rejects completed evidence below the required profile contract",
    "unsupported scale evidence profile: tiny",
    "redacts configured database URLs",
    "records long-window intent without secrets",
    "keeps dry-run child commands copy-safe",
    "writes start manifest and progress artifacts during execution",
    "strict scale evidence aborts after the first gating child failure",
    "scale evidence wires a live source guard into every running child command",
    "resumes successful completed child evidence from progress JSONL",
    "refuses to resume when the manifest command plan changed",
    "reports completed, running, and interrupted evidence runs",
    "writeQueryPlanChildSeriesProgress",
    "childSeries.queryPlanEvidence",
    "startedSnapshots",
    "completedSnapshots",
    "lastSnapshotIteration",
    "reports stale and missing required completed evidence",
    "rejects future completed evidence as fresh",
    "reports a missing artifact directory",
    "scale_evidence_completed_run_missing",
    "scale_evidence_completed_run_stale",
    "scale_evidence_completed_run_clock_skew_detected",
    "runCommandFn",
    "--resume-started-at",
    "run_resumed",
    "command_reused",
    "--include-probe --yes --probe-rows 10000",
    "--cleanup-after --rows 100000 --production-min-rows 100000",
    "queryPlanProductionSeedInsertedRows",
    "scale_evidence_command_failed",
    "scale_evidence_json_missing",
    "scale_evidence_status_critical",
    "index.jsonl"
  ]) {
    if (!scaleEvidenceTestSource.includes(token)) {
      errors.push(`${scaleEvidenceTestFiles.join(", ")}: scale evidence tests must cover planning, child evidence wiring, status findings, and unified artifact output (${token})`);
    }
  }
  const boundedChildFile = "tools/database/bounded_child_process.mjs";
  const boundedChildSource = sourceWithoutComments(await readFile(join(root, boundedChildFile), "utf8"));
  for (const token of [
    "terminateProcessTree",
    "taskkill.exe",
    "process.kill(-child.pid",
    "guardIntervalMs",
    "guardFn",
    "guardFailed",
    "guardError"
  ]) {
    if (!boundedChildSource.includes(token)) {
      errors.push(`${boundedChildFile}: bounded evidence commands must terminate descendant process trees and support live integrity guards (${token})`);
    }
  }
  const boundedChildTestFile = "tools/database/bounded_child_process.test.mjs";
  const boundedChildTestSource = sourceWithoutComments(await readFile(join(root, boundedChildTestFile), "utf8"));
  for (const token of [
    "bounded child guard terminates a running command and reports its failure",
    "bounded child timeout terminates the complete descendant process tree"
  ]) {
    if (!boundedChildTestSource.includes(token)) {
      errors.push(`${boundedChildTestFile}: bounded child tests must prove guard cancellation and descendant process retirement (${token})`);
    }
  }
  const lockStatusFile = "tools/database/check_foundry_platform_db_locks.mjs";
  const lockStatusSource = sourceWithoutComments(await readFile(join(root, lockStatusFile), "utf8"));
  for (const token of [
    "lockWatchTables",
    "defaultLockStatusThresholds",
    "writeBatchLockGuards",
    "normalizePostgresSetting",
    "normalizeLockRow",
    "normalizeTransactionRow",
    "normalizeAdvisoryLockRow",
    "summarizeLockStatus",
    "readPostgresLockStatus",
    "pg_locks",
    "pg_stat_activity",
    "pg_settings",
    "pg_blocking_pids",
    "begin transaction read only",
    "rollback",
    "--strict",
    "--limit",
    "Does not modify schema",
    "terminate sessions",
    "waiting_locks",
    "critical_long_transactions",
    "critical_idle_in_transaction",
    "lock_timeout",
    "idle_in_transaction_session_timeout",
    "platform_indexed_objects",
    "platform_project_resource_file_transactions",
    "platform_agent_runtime_dynamic_nodes",
    "process.exitCode = 1"
  ]) {
    if (!lockStatusSource.includes(token)) {
      errors.push(`${lockStatusFile}: database lock status CLI must remain read-only and cover watched table lock and transaction diagnostics (${token})`);
    }
  }
  const lockStatusTestFile = "tools/database/check_foundry_platform_db_locks.test.mjs";
  const lockStatusTestSource = sourceWithoutComments(await readFile(join(root, lockStatusTestFile), "utf8"));
  for (const token of [
    "lockWatchTables",
    "postgresSettingMs",
    "normalizePostgresSetting",
    "normalizeLockRow",
    "normalizeTransactionRow",
    "normalizeAdvisoryLockRow",
    "summarizeLockStatus",
    "platform_events",
    "platform_transactions",
    "platform_project_resource_file_transactions",
    "platform_indexed_objects",
    "waiting_locks",
    "critical_long_transactions",
    "critical_idle_in_transaction"
  ]) {
    if (!lockStatusTestSource.includes(token)) {
      errors.push(`${lockStatusTestFile}: database lock status tests must cover watched tables, setting parsing, waiting locks, and long transaction categories (${token})`);
    }
  }
}
