import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildScaleSnapshotCommandPlan,
  compactStorageTableMetrics,
  defaultScaleSnapshotOptions,
  parseJsonOutput,
  snapshotStatusOf,
  parseScaleSnapshotArgs,
  pruneScaleSnapshotArtifacts,
  runBoundedSnapshotCommand,
  scaleSnapshotArtifactPaths,
  summarizeScaleSnapshotRun,
  writeScaleSnapshotArtifacts
} from "./run_foundry_platform_db_scale_snapshot.mjs";

test("compactStorageTableMetrics keeps bounded largest discovered relations", () => {
  const rows = compactStorageTableMetrics([
    { table: "small", area: "a", present: true, totalBytes: 10, tableBytes: 6, indexBytes: 4 },
    { table: "large", area: "b", present: true, totalBytes: 30, tableBytes: 20, indexBytes: 10 },
    { table: "missing", area: "c", present: false, totalBytes: 100 }
  ], 1);
  assert.deepEqual(rows, [{
    table: "large",
    area: "b",
    status: "unknown",
    rowEstimate: 0,
    deadTuples: 0,
    tableBytes: 20,
    indexBytes: 10,
    totalBytes: 30
  }]);

  const footprintRows = compactStorageTableMetrics([
    { table: "extension.rollup", area: "other-schema", totalBytes: 50, tableBytes: 40, indexBytes: 10 }
  ]);
  assert.equal(footprintRows[0].table, "extension.rollup");
});

test("parseScaleSnapshotArgs defaults to writing lightweight evidence artifacts", () => {
  const options = parseScaleSnapshotArgs([]);

  assert.equal(options.strict, false);
  assert.equal(options.writeArtifacts, true);
  assert.equal(options.outputDir, defaultScaleSnapshotOptions.outputDir);
  assert.equal(options.reportRetention, 672);
  assert.equal(options.indexSegmentMaxBytes, 4 * 1024 * 1024);
  assert.equal(options.indexSegmentRetention, 16);
  assert.equal(options.commandTimeoutMs, 30_000);
  assert.equal(options.commandMaxOutputBytes, 8 * 1024 * 1024);
  assert.equal(options.skipReadiness, false);
  assert.equal(options.skipBackup, false);
  assert.equal(options.skipDocker, false);
  assert.equal(options.skipStorageTrend, false);
  assert.equal(options.skipCapacity, false);
  assert.equal(options.skipMaintenance, false);
});

test("parseScaleSnapshotArgs accepts strict no-write and skip options", () => {
  const options = parseScaleSnapshotArgs([
    "--strict",
    "--no-write",
    "--output-dir",
    "artifacts/custom-scale-snapshots",
    "--report-retention",
    "2",
    "--index-segment-max-bytes",
    "1",
    "--index-segment-retention",
    "99999",
    "--skip-readiness",
    "--skip-backup",
    "--skip-docker",
    "--skip-storage-trend",
    "--skip-capacity",
    "--skip-maintenance"
  ]);

  assert.equal(options.strict, true);
  assert.equal(options.writeArtifacts, false);
  assert.equal(options.outputDir, "artifacts/custom-scale-snapshots");
  assert.equal(options.reportRetention, 4);
  assert.equal(options.indexSegmentMaxBytes, 64 * 1024);
  assert.equal(options.indexSegmentRetention, 10_000);
  assert.equal(options.skipReadiness, true);
  assert.equal(options.skipBackup, true);
  assert.equal(options.skipDocker, true);
  assert.equal(options.skipStorageTrend, true);
  assert.equal(options.skipCapacity, true);
  assert.equal(options.skipMaintenance, true);
});

test("buildScaleSnapshotCommandPlan wires lightweight status evidence commands", () => {
  const plan = buildScaleSnapshotCommandPlan(parseScaleSnapshotArgs([]));
  const ids = plan.map((command) => command.id);

  assert.deepEqual(ids, [
    "readiness",
    "backup-protection",
    "backup-scheduler",
    "backup-replica",
    "pitr-readiness",
    "pitr-local-integration",
    "storage",
    "docker-volume-ownership",
    "storage-trend",
    "capacity",
    "conflict-keys",
    "materializations",
    "projections",
    "locks",
    "query-plans",
    "query-plan-production-review",
    "maintenance"
  ]);
  assert.deepEqual(plan.find((command) => command.id === "capacity")?.args, ["run", "db:capacity:status"]);
  assert.deepEqual(plan.find((command) => command.id === "backup-protection")?.args, ["run", "docker:backup:status", "--", "--summary-only"]);
  assert.deepEqual(plan.find((command) => command.id === "backup-scheduler")?.args, ["run", "docker:backup:scheduler:status"]);
  assert.deepEqual(plan.find((command) => command.id === "backup-replica")?.args, ["run", "docker:backup:replica:status"]);
  assert.deepEqual(plan.find((command) => command.id === "pitr-readiness")?.args, ["run", "docker:backup:pitr:status"]);
  assert.deepEqual(plan.find((command) => command.id === "pitr-local-integration")?.args, ["run", "docker:backup:pitr:integration:status"]);
  assert.deepEqual(plan.find((command) => command.id === "docker-volume-ownership")?.args, ["run", "db:storage:volumes:audit"]);
  assert.deepEqual(
    plan.find((command) => command.id === "query-plan-production-review")?.args,
    ["run", "db:query-plans:production-review"]
  );
  assert.deepEqual(plan.find((command) => command.id === "maintenance")?.args, ["run", "db:maintenance:run"]);
  assert.equal(plan.find((command) => command.id === "storage-trend")?.internal, true);
  assert.equal(plan.some((command) => command.id === "benchmark-soak"), false);
});

test("buildScaleSnapshotCommandPlan can isolate PostgreSQL evidence from Docker", () => {
  const plan = buildScaleSnapshotCommandPlan(parseScaleSnapshotArgs([
    "--skip-docker",
    "--skip-backup"
  ]));
  assert.deepEqual(
    plan.find((command) => command.id === "storage")?.args,
    ["run", "db:storage:status", "--", "--skip-host-storage"]
  );
  assert.equal(plan.some((command) => command.id === "docker-volume-ownership"), false);
  assert.equal(plan.some((command) => command.id.startsWith("backup-") || command.id.startsWith("pitr-")), false);
});

test("summarizeScaleSnapshotRun does not reintroduce Docker history into a skipped baseline", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "storage" }, { id: "storage-trend" }],
    results: [
      {
        id: "storage",
        exitCode: 0,
        status: "ok",
        summary: {
          status: "ok",
          databaseStatus: "ok",
          hostDiskEvidenceSkipped: true,
          hostDiskStatus: "skipped",
          dockerStorageStatus: "skipped",
          pgStatIoAvailable: true,
          ioStatus: "ok"
        }
      },
      {
        id: "storage-trend",
        exitCode: 0,
        status: "ok",
        summary: {
          dockerPressureStatus: "critical",
          dockerExternalDanglingTrend: { status: "critical" },
          dockerReclaimableVolumeTrend: { status: "critical" },
          hostDiskTrend: { status: "critical" },
          hostBackingDiskTrend: { status: "critical" }
        }
      }
    ]
  });
  assert.equal(summary.storageDockerEvidenceSkipped, true);
  assert.equal(summary.storageDockerPressureStatus, "skipped");
  assert.equal(summary.storageDockerExternalDanglingTrendStatus, "skipped");
  assert.equal(summary.storageHostDiskTrendStatus, "skipped");
  assert.equal(summary.dockerVolumeAuditStatus, "skipped");
  assert.equal(summary.dockerVolumeAuditClockSkewCompliant, null);
  assert.equal(summary.storagePgStatIoAvailable, true);
});

test("parseJsonOutput ignores npm preface lines", () => {
  const parsed = parseJsonOutput([
    "> foundry-platform-app@0.1.0 db:capacity:status",
    "> node tools/database/check_foundry_platform_db_capacity.mjs",
    "",
    "{\"status\":\"ok\",\"summary\":{\"status\":\"ok\"}}"
  ].join("\n"));

  assert.equal(parsed.status, "ok");
  assert.equal(parsed.summary.status, "ok");
});

test("snapshot child status preserves the command-level storage verdict", () => {
  assert.equal(snapshotStatusOf({ status: "attention", summary: { status: "ok" } }), "attention");
  assert.equal(snapshotStatusOf({ summary: { status: "ready" } }), "ready");
});

test("snapshot child execution bounds output bytes and fails closed on overflow", async () => {
  const result = await runBoundedSnapshotCommand(process.execPath, [
    "-e",
    "process.stdout.write('x'.repeat(200000))"
  ], { timeoutMs: 5000, maxOutputBytes: 64 * 1024 });
  assert.equal(result.overflow, true);
  assert.equal(result.timedOut, false);
  assert.ok(Buffer.byteLength(result.stdout) <= 64 * 1024);
  assert.match(result.parseError, /bounded capture/u);
});

test("snapshot child execution enforces a bounded timeout", async () => {
  const result = await runBoundedSnapshotCommand(process.execPath, [
    "-e",
    "setTimeout(() => process.stdout.write('{}'), 5000)"
  ], { timeoutMs: 1000, maxOutputBytes: 64 * 1024 });
  assert.equal(result.timedOut, true);
  assert.equal(result.overflow, false);
  assert.match(result.parseError, /timeout/u);
});

test("summarizeScaleSnapshotRun reports attention and critical child evidence", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "storage" }, { id: "capacity" }, { id: "maintenance" }],
    results: [
      { id: "storage", exitCode: 0, status: "ok" },
      { id: "capacity", exitCode: 0, status: "attention" },
      { id: "maintenance", exitCode: 1, status: "critical" }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.equal(summary.plannedChecks, 3);
  assert.equal(summary.executedChecks, 3);
  assert.equal(summary.failedChecks, 1);
  assert.deepEqual(summary.childStatuses, {
    storage: "ok",
    capacity: "attention",
    maintenance: "critical"
  });
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "snapshot_status_not_ok",
    "snapshot_command_failed",
    "snapshot_status_critical"
  ]);
});

test("summarizeScaleSnapshotRun reports timeout and output overflow explicitly", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "storage" }, { id: "capacity" }],
    results: [
      { id: "storage", exitCode: 1, status: "unknown", parseError: "timeout", timedOut: true },
      { id: "capacity", exitCode: 1, status: "unknown", parseError: "overflow", outputOverflow: true }
    ]
  });
  assert.equal(summary.status, "critical");
  assert.ok(summary.findings.some((item) => item.code === "snapshot_command_timeout"));
  assert.ok(summary.findings.some((item) => item.code === "snapshot_output_overflow"));
});

test("summarizeScaleSnapshotRun exposes production review counters", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "query-plan-production-review" }],
    results: [
      {
        id: "query-plan-production-review",
        exitCode: 0,
        status: "ok",
        summary: {
          checkedQueries: 37,
          productionSizedQueries: 12,
          attentionQueries: 0,
          criticalQueries: 0,
          planAttentionQueries: 0,
          missingExpectedIndexes: 0,
          unusedExpectedIndexesOnProductionTables: 1,
          staleProductionTableStatistics: 2,
          sequentialScanPressureTables: 3
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.productionReviewStatus, "ok");
  assert.equal(summary.productionReviewCheckedQueries, 37);
  assert.equal(summary.productionReviewProductionSizedQueries, 12);
  assert.equal(summary.productionReviewUnusedExpectedIndexesOnProductionTables, 1);
  assert.equal(summary.productionReviewStaleProductionTableStatistics, 2);
  assert.equal(summary.productionReviewSequentialScanPressureTables, 3);
});

test("summarizeScaleSnapshotRun exposes maintenance retention and partition counters", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "maintenance" }],
    results: [
      {
        id: "maintenance",
        exitCode: 0,
        status: "ok",
        summary: {
          status: "ok",
          databaseStatus: "ok",
          retentionStatus: "noop",
          retentionMode: "dry-run",
          retentionEligibleFamilies: 0,
          retentionEstimatedTargetRows: 0,
          retentionEstimatedSkippedRows: 0,
          retentionDeletedRows: 0,
          partitionStatus: "ready",
          partitionParentRebuildFamilies: 0,
          partitionDeferredParentRebuildFamilies: 2,
          partitionChildPartitions: 0,
          partitionStatements: 0,
          partitionExecutedStatements: 0
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.retentionMaintenanceStatus, "noop");
  assert.equal(summary.retentionMaintenanceMode, "dry-run");
  assert.equal(summary.retentionEligibleFamilies, 0);
  assert.equal(summary.retentionEstimatedTargetRows, 0);
  assert.equal(summary.retentionEstimatedSkippedRows, 0);
  assert.equal(summary.retentionDeletedRows, 0);
  assert.equal(summary.partitionMaintenanceStatus, "ready");
  assert.equal(summary.partitionParentRebuildFamilies, 0);
  assert.equal(summary.partitionDeferredParentRebuildFamilies, 2);
  assert.equal(summary.partitionChildPartitions, 0);
  assert.equal(summary.partitionStatements, 0);
  assert.equal(summary.partitionExecutedStatements, 0);
});

test("summarizeScaleSnapshotRun exposes encrypted backup RPO and restore RTO evidence", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "backup-protection" }],
    results: [{
      id: "backup-protection",
      exitCode: 0,
      status: "ok",
      summary: {
        protectionReady: true,
        total: 1,
        verified: 1,
        encrypted: 1,
        plaintext: 0,
        backupAgeHours: 0.5,
        backupFutureSkewHours: 0,
        restoreEvidenceFutureSkewHours: 0,
        clockSkewCompliant: true,
        rpoCompliant: true,
        latestRestoreVerifiedAt: "2026-08-10T00:22:15.152Z",
        latestRestoreDurationSeconds: 20.563,
        rtoCompliant: true,
        minimumVerifiedCopiesMet: true,
        encryptionCompliant: true
      }
    }]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.backupProtectionStatus, "ok");
  assert.equal(summary.backupProtectionReady, true);
  assert.equal(summary.backupTotal, 1);
  assert.equal(summary.backupVerified, 1);
  assert.equal(summary.backupAgeHours, 0.5);
  assert.equal(summary.backupFutureSkewHours, 0);
  assert.equal(summary.backupRestoreEvidenceFutureSkewHours, 0);
  assert.equal(summary.backupClockSkewCompliant, true);
  assert.equal(summary.backupLatestRestoreDurationSeconds, 20.563);
  assert.equal(summary.backupRtoCompliant, true);
  assert.equal(summary.backupEncryptionCompliant, true);
});

test("summarizeScaleSnapshotRun exposes automatic backup scheduler evidence", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "backup-scheduler" }],
    results: [{
      id: "backup-scheduler",
      exitCode: 0,
      status: "ok",
      summary: {
        latestStatus: "ok",
        latestOutcome: "completed",
        latestCompletedAt: "2026-08-10T00:44:41.662Z",
        latestAgeMs: 1000,
        latestFutureSkewMs: 0,
        clockSkewCompliant: true,
        lockPresent: false,
        lockFutureSkewMs: 0,
        lockClockSkewCompliant: true,
        backupIntegrityStatus: "ok",
        backupIntegrityChecked: 8,
        backupIntegrityMatched: 8,
        backupIntegrityMismatches: 0,
        backupIntegrityUnchecked: 0,
        backupIntegrityCheckedBytes: 151_005_907,
        backupIntegrityHashed: 2,
        backupIntegrityHashedBytes: 36_340_928,
        backupIntegrityCached: 6,
        backupIntegrityStale: 0,
        durationTrendStatus: "ok",
        restoreDurationSamples: 6,
        restoreDurationLatestMs: 28_816,
        restoreDurationP95Ms: 80_400,
        restoreDurationTrendStatus: "improving",
        restoreDurationBudgetStatus: "ok",
        restoreDurationBudgetUtilization: 0.032,
        cycleDurationLatestMs: 34_837,
        cycleDurationP95Ms: 86_545,
        cycleScheduleBudgetStatus: "ok",
        cycleScheduleBudgetUtilization: 0.00081,
        taskInstalled: true,
        taskState: "Ready",
        taskLastResult: 0,
        taskNextRunTime: "2026-08-10T12:44:16.000Z"
      }
    }]
  });
  assert.equal(summary.status, "ok");
  assert.equal(summary.backupSchedulerStatus, "ok");
  assert.equal(summary.backupSchedulerLatestOutcome, "completed");
  assert.equal(summary.backupSchedulerLatestFutureSkewMs, 0);
  assert.equal(summary.backupSchedulerClockSkewCompliant, true);
  assert.equal(summary.backupSchedulerLockPresent, false);
  assert.equal(summary.backupSchedulerLockFutureSkewMs, 0);
  assert.equal(summary.backupSchedulerLockClockSkewCompliant, true);
  assert.equal(summary.backupIntegrityStatus, "ok");
  assert.equal(summary.backupIntegrityMatched, 8);
  assert.equal(summary.backupIntegrityMismatches, 0);
  assert.equal(summary.backupIntegrityCheckedBytes, 151_005_907);
  assert.equal(summary.backupIntegrityHashed, 2);
  assert.equal(summary.backupIntegrityHashedBytes, 36_340_928);
  assert.equal(summary.backupIntegrityCached, 6);
  assert.equal(summary.backupDurationTrendStatus, "ok");
  assert.equal(summary.backupRestoreDurationLatestMs, 28_816);
  assert.equal(summary.backupRestoreDurationP95Ms, 80_400);
  assert.equal(summary.backupRestoreDurationTrendStatus, "improving");
  assert.equal(summary.backupRestoreDurationBudgetStatus, "ok");
  assert.equal(summary.backupCycleDurationLatestMs, 34_837);
  assert.equal(summary.backupCycleScheduleBudgetStatus, "ok");
  assert.equal(summary.backupSchedulerTaskInstalled, true);
  assert.equal(summary.backupSchedulerTaskLastResult, 0);
});

test("summarizeScaleSnapshotRun persists full disaster recovery readiness", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "backup-protection" }, { id: "backup-scheduler" }, { id: "backup-replica" }, { id: "pitr-readiness" }, { id: "pitr-local-integration" }, { id: "storage" }],
    results: [
      { id: "backup-protection", exitCode: 0, status: "ok", summary: { protectionReady: true } },
      { id: "backup-scheduler", exitCode: 0, status: "ok", summary: { latestOutcome: "completed" } },
      { id: "backup-replica", exitCode: 0, status: "ok", summary: { configured: true, offHostReady: true, remoteReceiptVerified: true, futureSkewMs: 0, clockSkewCompliant: true } },
      { id: "pitr-readiness", exitCode: 0, status: "ok", summary: { pitrReady: true, archiveEnabled: true,
        archiveTargetConfigured: true, baseBackupPresent: true, baseBackupOffHostVerified: true,
        schedulerSuccessPresent: true, recoveryDrillPresent: true, clockSkewCompliant: true, clockSkewSources: [] } },
      { id: "pitr-local-integration", exitCode: 0, status: "ok", summary: { localPitrIntegrationReady: true,
        completedAt: "2026-08-10T05:00:51.482Z", durationSeconds: 32.298, futureSkewMs: 0,
        clockSkewCompliant: true, rtoCompliant: true, cleanupVerified: true } },
      { id: "storage", exitCode: 0, status: "ok", summary: { hostStorageStatus: "ok", dockerStorageStatus: "ok" } }
    ]
  });
  assert.equal(summary.status, "ok");
  assert.equal(summary.backupReplicaOffHostReady, true);
  assert.equal(summary.backupReplicaRemoteReceiptVerified, true);
  assert.equal(summary.backupReplicaFutureSkewMs, 0);
  assert.equal(summary.backupReplicaClockSkewCompliant, true);
  assert.equal(summary.pitrReady, true);
  assert.equal(summary.pitrClockSkewCompliant, true);
  assert.equal(summary.pitrRecoveryDrillPresent, true);
  assert.equal(summary.pitrLocalIntegrationReady, true);
  assert.equal(summary.pitrLocalIntegrationDurationSeconds, 32.298);
  assert.equal(summary.pitrLocalIntegrationFutureSkewMs, 0);
  assert.equal(summary.pitrLocalIntegrationClockSkewCompliant, true);
  assert.equal(summary.pitrLocalIntegrationCleanupVerified, true);
  assert.equal(summary.localRecoveryReady, true);
  assert.equal(summary.fullDataProtectionReady, true);
});

test("summarizeScaleSnapshotRun exposes capacity, Docker ownership, and post-reclaim trend", () => {
  const summary = summarizeScaleSnapshotRun({
    commands: [{ id: "storage" }, { id: "docker-volume-ownership" }, { id: "storage-trend" }],
    results: [
      {
        id: "storage",
        exitCode: 0,
        status: "ok",
        summary: {
          status: "ok",
          rowEstimate: 100,
          tableBytes: 600,
          indexBytes: 400,
          totalBytes: 1000,
          storageMetric: "database_physical_bytes_v1",
          databaseBytes: 1600,
          userRelationBytes: 1200,
          databaseOverheadBytes: 400,
          userRelationCoverageRatio: 0.75,
          userRelations: 208,
          capturedRelations: 208,
          capturedRelationBytes: 1200,
          uncapturedUserRelationBytes: 0,
          relationsTruncated: false,
          tempFiles: 2,
          tempBytes: 8192,
          tempIoEffectiveStatus: "ok",
          tempIoAvailable: true,
          tempDatabaseWrittenBytesPerHour: 2048,
          tempStatementWrittenBytes: 4096,
          tempStatementStatsStartedAt: "2026-08-09T00:00:00.000Z",
          tempStatementWrittenBytesPerHour: 1024,
          tempStatementAttributionAvailable: false,
          tempStatementAttributionWindowSkewMs: 77 * 60 * 60 * 1000,
          tempStatementAttributionReason: "temp_io_attribution_windows_misaligned",
          tempStatementAttributedRatio: null,
          tempIoTopRelation: "platform_dataset_kernel_primitives",
          walStorageStatus: "ok",
          durabilityStatus: "ok",
          fsync: "on",
          fullPageWrites: "on",
          synchronousCommit: "on",
          dataChecksums: "on",
          walLevel: "replica",
          walCompression: "lz4",
          pitrCapable: false,
          walConfigurationStatus: "ok",
          walEfficiencyStatus: "ok",
          walEfficiencyReasons: [],
          maxSlotWalRetentionUnlimited: false,
          walDirectoryStatus: "ok",
          walDirectoryAvailable: true,
          walDirectoryBytes: 1024,
          replicationSlots: 0,
          replicationSlotRetainedBytes: 0,
          walArchiverStatus: "ok",
          walArchiverUnresolvedFailure: false,
          clusterTablespaceBytes: 2048,
          tablespaceFreeBytesAvailable: false,
          hostStorageStatus: "ok",
          hostDiskEvidenceSkipped: false,
          hostClockStatus: "ok",
          hostClockAvailable: true,
          serverClock: "2026-08-10T05:00:00.000Z",
          hostObservedAt: "2026-08-10T05:00:00.000Z",
          serverClockDriftMs: 0,
          serverClockAbsoluteDriftMs: 0,
          hostDiskStatus: "ok",
          hostDiskAvailable: true,
          hostDiskSource: "docker",
          hostDiskTotalBytes: 10_000,
          hostDiskAvailableBytes: 4000,
          hostDiskAvailableRatio: 0.4,
          hostInodeAvailableRatio: 0.9,
          hostBackingDiskStatus: "ok",
          hostBackingDiskAvailable: true,
          hostBackingDiskSource: "docker-backing-volume",
          hostBackingDiskTotalBytes: 20_000,
          hostBackingDiskAvailableBytes: 5000,
          hostBackingDiskAvailableRatio: 0.25,
          dockerStorageStatus: "attention",
          dockerStorageReasons: ["external_dangling_volume_pressure", "reclaimable_build_cache_pressure"],
          dockerImageBytes: 100,
          dockerReclaimableImageBytes: 40,
          dockerVolumeBytes: 200,
          dockerReclaimableVolumeBytes: 150,
          dockerBuildCacheBytes: 50,
          dockerReclaimableBuildCacheBytes: 20,
          dockerReclaimableBuildCacheToBackingAvailableRatio: 0.1,
          dockerExternalDanglingVolumeBytes: 120,
          dockerFoundryActiveVolumeCount: 8,
          dockerFoundryDanglingVolumeBytes: 30,
          ioStatus: "ok",
          pgStatIoAvailable: true,
          ioTimingAvailable: true,
          ioStatsReset: "2026-08-01T00:00:00.000Z",
          ioReads: 100,
          ioReadBytes: 1000,
          ioReadTimeMs: 10,
          ioAverageReadMs: 0.1,
          ioWrites: 50,
          ioWriteBytes: 500,
          ioWriteTimeMs: 10,
          ioAverageWriteMs: 0.2,
          ioFsyncs: 10,
          ioFsyncTimeMs: 10,
          ioAverageFsyncMs: 1
        }
      },
      {
        id: "docker-volume-ownership",
        exitCode: 0,
        status: "attention",
        summary: {
          volumeCount: 79,
          danglingVolumeCount: 70,
          danglingBytes: 482_213_663_187,
          currentPostgresVolume: "foundry_platform_foundry_platform_postgres_data",
          currentPostgresBytes: 1_297_000_000,
          foundryDanglingCount: 3,
          foundryDanglingBytes: 15_716_774_847,
          declaredDanglingCount: 2,
          declaredDanglingBytes: 56_774_847,
          foundryDeclaredDanglingCount: 2,
          foundryDeclaredDanglingBytes: 56_774_847,
          manualReviewCandidates: 68,
          manualReviewBytes: 482_156_888_340,
          highRiskDanglingCount: 12,
          highRiskDanglingBytes: 30_137_570_000,
          foundryManualReviewCount: 1,
          foundryManualReviewBytes: 15_660_000_000,
          foundryHighRiskDanglingCount: 1,
          foundryHighRiskDanglingBytes: 15_660_000_000,
          externalManualReviewCount: 67,
          externalManualReviewBytes: 466_496_888_340,
          automaticRemovalCandidates: 0,
          futureDatedVolumeCount: 0,
          maximumFutureSkewMs: 0,
          clockSkewCompliant: true,
          inventorySha256: "f5793321"
        }
      },
      {
        id: "storage-trend",
        exitCode: 0,
        status: "ok",
        summary: {
          trendStatus: "insufficient",
          futureSamplesExcluded: 0,
          latestFutureSkewMs: 0,
          clockSkewCompliant: true,
          samples: 4,
          epochSamples: 2,
          reclaimEvents: 1,
          growthBytesPerDay: 0,
          tempTrendStatus: "ok",
          tempBytesPerDay: 2048,
          ioTrendStatus: "ok",
          ioReadIops: 12.5,
          ioReadBytesPerSecond: 1024,
          ioIntervalAverageReadMs: 0.5,
          ioWriteIops: 5,
          ioWriteBytesPerSecond: 512,
          ioIntervalAverageWriteMs: 0.25,
          ioFsyncsPerSecond: 2,
          ioIntervalAverageFsyncMs: 1.5,
          dockerPressureStatus: "attention",
          dockerExternalDanglingTrend: { status: "ok", movement: "static", samples: 4, growthBytesPerDay: 0, reclaimEvents: 0 },
          dockerReclaimableVolumeTrend: { status: "attention", movement: "growing", samples: 4, growthBytesPerDay: 4096, reclaimEvents: 1 },
          hostDiskTrend: { status: "ok", consumptionBytesPerDay: 1024, daysToWarning: 30, daysToCritical: 60 },
          hostBackingDiskTrend: { status: "insufficient", consumptionBytesPerDay: 0, daysToWarning: null, daysToCritical: null }
        }
      }
    ]
  });

  assert.equal(summary.status, "attention");
  assert.equal(summary.storageDatabaseStatus, "ok");
  assert.equal(summary.storageTotalBytes, 1000);
  assert.equal(summary.storageTempIoStatus, "ok");
  assert.equal(summary.storageTempStatementWrittenBytesPerHour, 1024);
  assert.equal(summary.storageTempDatabaseWrittenBytesPerHour, 2048);
  assert.equal(summary.storageTempStatementAttributionAvailable, false);
  assert.equal(summary.storageTempStatementAttributionWindowSkewMs, 77 * 60 * 60 * 1000);
  assert.equal(summary.storageTempStatementAttributionReason, "temp_io_attribution_windows_misaligned");
  assert.equal(summary.storageTempStatementAttributedRatio, null);
  assert.equal(summary.storageTempIoTopRelation, "platform_dataset_kernel_primitives");
  assert.equal(summary.storageMetric, "database_physical_bytes_v1");
  assert.equal(summary.storageDatabaseBytes, 1600);
  assert.equal(summary.storageUserRelationBytes, 1200);
  assert.equal(summary.storageDatabaseOverheadBytes, 400);
  assert.equal(summary.storageUserRelationCoverageRatio, 0.75);
  assert.equal(summary.storageUserRelations, 208);
  assert.equal(summary.storageCapturedRelations, 208);
  assert.equal(summary.storageCapturedRelationBytes, 1200);
  assert.equal(summary.storageUncapturedUserRelationBytes, 0);
  assert.equal(summary.storageRelationsTruncated, false);
  assert.equal(summary.storageTempFiles, 2);
  assert.equal(summary.storageTempBytes, 8192);
  assert.equal(summary.storageWalStatus, "ok");
  assert.equal(summary.storageDurabilityStatus, "ok");
  assert.equal(summary.storageFsync, "on");
  assert.equal(summary.storageFullPageWrites, "on");
  assert.equal(summary.storageSynchronousCommit, "on");
  assert.equal(summary.storageDataChecksums, "on");
  assert.equal(summary.storageWalLevel, "replica");
  assert.equal(summary.storageWalCompression, "lz4");
  assert.equal(summary.storagePitrCapable, false);
  assert.equal(summary.storageWalConfigurationStatus, "ok");
  assert.equal(summary.storageWalEfficiencyStatus, "ok");
  assert.deepEqual(summary.storageWalEfficiencyReasons, []);
  assert.equal(summary.storageMaxSlotWalRetentionUnlimited, false);
  assert.equal(summary.storageWalDirectoryAvailable, true);
  assert.equal(summary.storageWalDirectoryBytes, 1024);
  assert.equal(summary.storageReplicationSlots, 0);
  assert.equal(summary.storageReplicationSlotRetainedBytes, 0);
  assert.equal(summary.storageWalArchiverStatus, "ok");
  assert.equal(summary.storageClusterTablespaceBytes, 2048);
  assert.equal(summary.storageTablespaceFreeBytesAvailable, false);
  assert.equal(summary.storageHostStatus, "ok");
  assert.equal(summary.storageClockStatus, "ok");
  assert.equal(summary.storageClockAvailable, true);
  assert.equal(summary.storageServerClockAbsoluteDriftMs, 0);
  assert.equal(summary.storageHostDiskSource, "docker");
  assert.equal(summary.storageHostDiskAvailableBytes, 4000);
  assert.equal(summary.storageHostDiskEvidenceSkipped, false);
  assert.equal(summary.storageHostBackingDiskAvailableBytes, 5000);
  assert.equal(summary.storageDockerStatus, "attention");
  assert.equal(summary.storageDockerReclaimableVolumeBytes, 150);
  assert.equal(summary.storageDockerExternalDanglingVolumeBytes, 120);
  assert.equal(summary.storageDockerFoundryActiveVolumeCount, 8);
  assert.equal(summary.dockerVolumeAuditStatus, "attention");
  assert.equal(summary.dockerVolumeAuditDanglingCount, 70);
  assert.equal(summary.dockerVolumeAuditDanglingBytes, 482_213_663_187);
  assert.equal(summary.dockerVolumeAuditCurrentPostgresVolume, "foundry_platform_foundry_platform_postgres_data");
  assert.equal(summary.dockerVolumeAuditFoundryDanglingBytes, 15_716_774_847);
  assert.equal(summary.dockerVolumeAuditFoundryDeclaredDanglingCount, 2);
  assert.equal(summary.dockerVolumeAuditFoundryManualReviewCount, 1);
  assert.equal(summary.dockerVolumeAuditFoundryManualReviewBytes, 15_660_000_000);
  assert.equal(summary.dockerVolumeAuditFoundryHighRiskDanglingCount, 1);
  assert.equal(summary.dockerVolumeAuditFoundryHighRiskDanglingBytes, 15_660_000_000);
  assert.equal(summary.dockerVolumeAuditExternalManualReviewCount, 67);
  assert.equal(summary.dockerVolumeAuditExternalManualReviewBytes, 466_496_888_340);
  assert.equal(summary.dockerVolumeAuditManualReviewCandidates, 68);
  assert.equal(summary.dockerVolumeAuditAutomaticRemovalCandidates, 0);
  assert.equal(summary.dockerVolumeAuditFutureDatedVolumeCount, 0);
  assert.equal(summary.dockerVolumeAuditMaximumFutureSkewMs, 0);
  assert.equal(summary.dockerVolumeAuditClockSkewCompliant, true);
  assert.equal(summary.storageIoStatus, "ok");
  assert.equal(summary.storageIoAverageFsyncMs, 1);
  assert.equal(summary.storageTableBytes, 600);
  assert.equal(summary.storageIndexBytes, 400);
  assert.equal(summary.storageTrendStatus, "insufficient");
  assert.equal(summary.storageTrendFutureSamplesExcluded, 0);
  assert.equal(summary.storageTrendFutureSkewMs, 0);
  assert.equal(summary.storageTrendClockSkewCompliant, true);
  assert.equal(summary.storageTrendReclaimEvents, 1);
  assert.equal(summary.storageTempTrendStatus, "ok");
  assert.equal(summary.storageTempBytesPerDay, 2048);
  assert.equal(summary.storageIoTrendStatus, "ok");
  assert.equal(summary.storageIoReadIops, 12.5);
  assert.equal(summary.storageIoIntervalAverageFsyncMs, 1.5);
  assert.equal(summary.storageDockerPressureStatus, "attention");
  assert.equal(summary.storageDockerExternalDanglingMovement, "static");
  assert.equal(summary.storageDockerExternalDanglingTrendSamples, 4);
  assert.equal(summary.storageDockerReclaimableVolumeGrowthBytesPerDay, 4096);
  assert.equal(summary.storageDockerReclaimableVolumeReclaimEvents, 1);
  assert.equal(summary.storageHostDiskTrendStatus, "ok");
  assert.equal(summary.storageHostDiskConsumptionBytesPerDay, 1024);
  assert.equal(summary.storageHostDiskDaysToWarning, 30);
  assert.equal(summary.storageHostBackingDiskTrendStatus, "insufficient");
});

test("writeScaleSnapshotArtifacts writes report, latest pointer, and JSONL index", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-snapshot-"));
  try {
    const report = {
      checkedAt: "2026-06-20T00:00:00.000Z",
      strict: false,
      writeArtifacts: true,
      outputDir: dir,
      commandPlan: [],
      results: [],
      summary: {
        status: "ok",
        plannedChecks: 0,
        executedChecks: 0,
        failedChecks: 0,
        attentionChecks: 0,
        criticalChecks: 0,
        childStatuses: {},
        backupIntegrityStatus: "ok",
        backupIntegrityChecked: 8,
        backupIntegrityMatched: 8,
        backupIntegrityMismatches: 0,
        backupIntegrityUnchecked: 0,
        backupIntegrityCheckedBytes: 151_005_907,
        backupIntegrityHashed: 2,
        backupIntegrityHashedBytes: 36_340_928,
        backupIntegrityCached: 6,
        backupIntegrityStale: 0,
        backupDurationTrendStatus: "ok",
        backupRestoreDurationSamples: 6,
        backupRestoreDurationLatestMs: 28_816,
        backupRestoreDurationP95Ms: 80_400,
        backupRestoreDurationTrendStatus: "improving",
        backupRestoreDurationBudgetStatus: "ok",
        backupRestoreDurationBudgetUtilization: 0.032,
        backupCycleDurationLatestMs: 34_837,
        backupCycleDurationP95Ms: 86_545,
        backupCycleScheduleBudgetStatus: "ok",
        backupCycleScheduleBudgetUtilization: 0.00081,
        backupSchedulerLockPresent: false,
        backupSchedulerLockFutureSkewMs: 0,
        backupSchedulerLockClockSkewCompliant: true,
        backupReplicaStatus: "ok",
        backupReplicaConfigured: true,
        backupReplicaOffHostReady: true,
        backupReplicaRemoteReceiptVerified: true,
        backupReplicaFutureSkewMs: 0,
        backupReplicaClockSkewCompliant: true,
        pitrReadinessStatus: "ok",
        pitrReady: true,
        pitrClockSkewCompliant: true,
        pitrClockSkewSources: [],
        pitrArchiveEnabled: true,
        pitrArchiveTargetConfigured: true,
        pitrBaseBackupPresent: true,
        pitrBaseBackupOffHostVerified: true,
        pitrSchedulerSuccessPresent: true,
        pitrRecoveryDrillPresent: true,
        pitrLocalIntegrationFutureSkewMs: 0,
        pitrLocalIntegrationClockSkewCompliant: true,
        localRecoveryReady: true,
        fullDataProtectionReady: true,
        dockerVolumeAuditFutureDatedVolumeCount: 0,
        dockerVolumeAuditMaximumFutureSkewMs: 0,
        dockerVolumeAuditClockSkewCompliant: true,
        storageRowEstimate: 100,
        storageDatabaseStatus: "ok",
        storageTableBytes: 600,
        storageIndexBytes: 400,
        storageTotalBytes: 1000,
        storageMetric: "database_physical_bytes_v1",
        storageDatabaseBytes: 1600,
        storageUserRelationBytes: 1200,
        storageDatabaseOverheadBytes: 400,
        storageUserRelationCoverageRatio: 0.75,
        storageUserRelations: 208,
        storageCapturedRelations: 208,
        storageCapturedRelationBytes: 1200,
        storageUncapturedUserRelationBytes: 0,
        storageRelationsTruncated: false,
        storageTempFiles: 2,
        storageTempBytes: 8192,
        storageTempStatementStatsStartedAt: "2026-08-09T00:00:00.000Z",
        storageTempStatementAttributionAvailable: false,
        storageTempDatabaseWrittenBytesPerHour: 2048,
        storageTempStatementAttributionWindowSkewMs: 77 * 60 * 60 * 1000,
        storageTempStatementAttributionReason: "temp_io_attribution_windows_misaligned",
        storageTempStatementAttributedRatio: null,
        storageWalStatus: "ok",
        storageWalConfigurationStatus: "ok",
        storageMaxSlotWalRetentionUnlimited: false,
        storageWalDirectoryStatus: "ok",
        storageWalDirectoryAvailable: true,
        storageWalDirectoryBytes: 1024,
        storageReplicationSlots: 0,
        storageReplicationSlotRetainedBytes: 0,
        storageWalArchiverStatus: "ok",
        storageWalArchiverUnresolvedFailure: false,
        storageClusterTablespaceBytes: 2048,
        storageTablespaceFreeBytesAvailable: false,
        storageHostStatus: "ok",
        storageClockStatus: "ok",
        storageClockAvailable: true,
        storageServerClock: "2026-08-10T05:00:00.000Z",
        storageHostObservedAt: "2026-08-10T05:00:00.000Z",
        storageServerClockDriftMs: 0,
        storageServerClockAbsoluteDriftMs: 0,
        storageHostDiskStatus: "ok",
        storageHostDiskAvailable: true,
        storageHostDiskSource: "docker",
        storageHostDiskTotalBytes: 10_000,
        storageHostDiskAvailableBytes: 4000,
        storageHostDiskAvailableRatio: 0.4,
        storageHostInodeAvailableRatio: 0.9,
        storageHostBackingDiskStatus: "ok",
        storageHostBackingDiskAvailable: true,
        storageHostBackingDiskSource: "docker-backing-volume",
        storageHostBackingDiskTotalBytes: 20_000,
        storageHostBackingDiskAvailableBytes: 5000,
        storageHostBackingDiskAvailableRatio: 0.25,
        storageDockerStatus: "attention",
        storageDockerReasons: ["external_dangling_volume_pressure", "reclaimable_build_cache_pressure"],
        storageDockerImageBytes: 100,
        storageDockerReclaimableImageBytes: 40,
        storageDockerVolumeBytes: 200,
        storageDockerReclaimableVolumeBytes: 150,
        storageDockerBuildCacheBytes: 50,
        storageDockerReclaimableBuildCacheBytes: 20,
        storageDockerReclaimableBuildCacheToBackingAvailableRatio: 0.1,
        storageDockerExternalDanglingVolumeBytes: 120,
        storageDockerFoundryActiveVolumeCount: 8,
        storageDockerFoundryDanglingVolumeBytes: 30,
        storageIoStatus: "ok",
        storagePgStatIoAvailable: true,
        storageIoTimingAvailable: true,
        storageIoStatsReset: "2026-08-01T00:00:00.000Z",
        storageIoReads: 100,
        storageIoReadBytes: 1000,
        storageIoReadTimeMs: 10,
        storageIoAverageReadMs: 0.1,
        storageIoWrites: 50,
        storageIoWriteBytes: 500,
        storageIoWriteTimeMs: 10,
        storageIoAverageWriteMs: 0.2,
        storageIoFsyncs: 10,
        storageIoFsyncTimeMs: 10,
        storageIoAverageFsyncMs: 1,
        storageTrendStatus: "ok",
        storageTrendFutureSamplesExcluded: 0,
        storageTrendFutureSkewMs: 0,
        storageTrendClockSkewCompliant: true,
        storageTrendSamples: 3,
        storageTrendEpochSamples: 3,
        storageTrendReclaimEvents: 0,
        storageGrowthBytesPerDay: 25,
        storageTempTrendStatus: "ok",
        storageTempBytesPerDay: 2048,
        storageIoTrendStatus: "ok",
        storageIoReadIops: 12.5,
        storageIoReadBytesPerSecond: 1024,
        storageIoIntervalAverageReadMs: 0.5,
        storageIoWriteIops: 5,
        storageIoWriteBytesPerSecond: 512,
        storageIoIntervalAverageWriteMs: 0.25,
        storageIoFsyncsPerSecond: 2,
        storageIoIntervalAverageFsyncMs: 1.5,
        storageDockerPressureStatus: "attention",
        storageDockerExternalDanglingTrendStatus: "ok",
        storageDockerExternalDanglingMovement: "static",
        storageDockerExternalDanglingTrendSamples: 3,
        storageDockerExternalDanglingGrowthBytesPerDay: 0,
        storageDockerExternalDanglingReclaimEvents: 0,
        storageDockerReclaimableVolumeTrendStatus: "attention",
        storageDockerReclaimableVolumeMovement: "growing",
        storageDockerReclaimableVolumeTrendSamples: 3,
        storageDockerReclaimableVolumeGrowthBytesPerDay: 4096,
        storageDockerReclaimableVolumeReclaimEvents: 1,
        storageHostDiskTrendStatus: "ok",
        storageHostDiskConsumptionBytesPerDay: 1024,
        storageHostDiskDaysToWarning: 30,
        storageHostDiskDaysToCritical: 60,
        storageHostBackingDiskTrendStatus: "insufficient",
        storageHostBackingDiskConsumptionBytesPerDay: 0,
        storageHostBackingDiskDaysToWarning: null,
        storageHostBackingDiskDaysToCritical: null,
        productionReviewStatus: "ok",
        productionReviewCheckedQueries: 37,
        productionReviewProductionSizedQueries: 2,
        productionReviewUnusedExpectedIndexesOnProductionTables: 0,
        partitionMaintenanceStatus: "ready",
        partitionParentRebuildFamilies: 0,
        partitionDeferredParentRebuildFamilies: 2,
        partitionChildPartitions: 0,
        partitionStatements: 0,
        partitionExecutedStatements: 0,
        findings: []
      }
    };
    const written = await writeScaleSnapshotArtifacts(report, { outputDir: dir });
    const paths = scaleSnapshotArtifactPaths(dir, report.checkedAt);
    const reportJson = JSON.parse(await readFile(paths.reportPath, "utf8"));
    const latestJson = JSON.parse(await readFile(paths.latestPath, "utf8"));
    const indexRows = (await readFile(paths.indexPath, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));

    assert.equal(written.artifacts.reportPath, paths.reportPath);
    assert.equal(paths.indexPath.endsWith("index.jsonl"), true);
    assert.equal(reportJson.summary.status, "ok");
    assert.equal(latestJson.checkedAt, report.checkedAt);
    assert.equal(indexRows.length, 1);
    assert.equal(indexRows[0].status, "ok");
    assert.equal(indexRows[0].backupReplicaOffHostReady, true);
    assert.equal(indexRows[0].pitrRecoveryDrillPresent, true);
    assert.equal(indexRows[0].fullDataProtectionReady, true);
    assert.equal(indexRows[0].backupIntegrityStatus, "ok");
    assert.equal(indexRows[0].backupIntegrityMatched, 8);
    assert.equal(indexRows[0].backupIntegrityMismatches, 0);
    assert.equal(indexRows[0].backupIntegrityCheckedBytes, 151_005_907);
    assert.equal(indexRows[0].backupIntegrityHashed, 2);
    assert.equal(indexRows[0].backupIntegrityHashedBytes, 36_340_928);
    assert.equal(indexRows[0].backupIntegrityCached, 6);
    assert.equal(indexRows[0].backupDurationTrendStatus, "ok");
    assert.equal(indexRows[0].backupRestoreDurationLatestMs, 28_816);
    assert.equal(indexRows[0].backupRestoreDurationP95Ms, 80_400);
    assert.equal(indexRows[0].backupRestoreDurationBudgetStatus, "ok");
    assert.equal(indexRows[0].backupCycleDurationLatestMs, 34_837);
    assert.equal(indexRows[0].backupCycleScheduleBudgetStatus, "ok");
    assert.equal(indexRows[0].backupSchedulerLockClockSkewCompliant, true);
    assert.equal(indexRows[0].dockerVolumeAuditFutureDatedVolumeCount, 0);
    assert.equal(indexRows[0].dockerVolumeAuditMaximumFutureSkewMs, 0);
    assert.equal(indexRows[0].dockerVolumeAuditClockSkewCompliant, true);
    assert.equal(indexRows[0].storageTotalBytes, 1000);
    assert.equal(indexRows[0].storageDatabaseStatus, "ok");
    assert.equal(indexRows[0].storageTempStatementAttributionAvailable, false);
    assert.equal(indexRows[0].storageTempDatabaseWrittenBytesPerHour, 2048);
    assert.equal(indexRows[0].storageTempStatementAttributionReason, "temp_io_attribution_windows_misaligned");
    assert.equal(indexRows[0].storageMetric, "database_physical_bytes_v1");
    assert.equal(indexRows[0].storageDatabaseBytes, 1600);
    assert.equal(indexRows[0].storageUserRelations, 208);
    assert.equal(indexRows[0].storageCapturedRelationBytes, 1200);
    assert.equal(indexRows[0].storageUncapturedUserRelationBytes, 0);
    assert.equal(indexRows[0].storageWalStatus, "ok");
    assert.equal(indexRows[0].storageWalConfigurationStatus, "ok");
    assert.equal(indexRows[0].storageHostStatus, "ok");
    assert.equal(indexRows[0].storageClockStatus, "ok");
    assert.equal(indexRows[0].storageServerClockAbsoluteDriftMs, 0);
    assert.equal(indexRows[0].storageHostDiskAvailableBytes, 4000);
    assert.equal(indexRows[0].storageHostBackingDiskAvailableBytes, 5000);
    assert.equal(indexRows[0].storageDockerReclaimableVolumeBytes, 150);
    assert.equal(indexRows[0].storageDockerExternalDanglingVolumeBytes, 120);
    assert.equal(indexRows[0].storageIoAverageFsyncMs, 1);
    assert.equal(indexRows[0].storageWalDirectoryBytes, 1024);
    assert.equal(indexRows[0].storageReplicationSlots, 0);
    assert.equal(indexRows[0].storageClusterTablespaceBytes, 2048);
    assert.equal(indexRows[0].storageTrendSamples, 3);
    assert.equal(indexRows[0].storageTrendFutureSamplesExcluded, 0);
    assert.equal(indexRows[0].storageTrendFutureSkewMs, 0);
    assert.equal(indexRows[0].storageTrendClockSkewCompliant, true);
    assert.equal(indexRows[0].storageGrowthBytesPerDay, 25);
    assert.equal(indexRows[0].storageTempTrendStatus, "ok");
    assert.equal(indexRows[0].storageTempBytesPerDay, 2048);
    assert.equal(indexRows[0].storageIoTrendStatus, "ok");
    assert.equal(indexRows[0].storageIoReadIops, 12.5);
    assert.equal(indexRows[0].storageDockerPressureStatus, "attention");
    assert.equal(indexRows[0].storageDockerExternalDanglingMovement, "static");
    assert.equal(indexRows[0].storageDockerReclaimableVolumeGrowthBytesPerDay, 4096);
    assert.equal(indexRows[0].storageHostDiskTrendStatus, "ok");
    assert.equal(indexRows[0].storageHostDiskDaysToWarning, 30);
    assert.equal(indexRows[0].productionReviewStatus, "ok");
    assert.equal(indexRows[0].productionReviewProductionSizedQueries, 2);
    assert.equal(indexRows[0].partitionMaintenanceStatus, "ready");
    assert.equal(indexRows[0].partitionDeferredParentRebuildFamilies, 2);
    assert.equal(indexRows[0].partitionChildPartitions, 0);
    assert.equal(indexRows[0].partitionStatements, 0);
    assert.equal(indexRows[0].reportPath, paths.reportPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("pruneScaleSnapshotArtifacts bounds full reports and size-rotated index segments", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-snapshot-retention-"));
  try {
    for (let index = 0; index < 6; index += 1) {
      await writeFile(
        join(dir, `2026-08-01T00-0${index}-00-000Z-scale-snapshot.json`),
        JSON.stringify({ checkedAt: `2026-08-01T00:0${index}:00.000Z` }),
        "utf8"
      );
    }
    for (let index = 0; index < 4; index += 1) {
      await writeFile(join(dir, `index-2026-07-0${index + 1}T00-00-00-000Z.jsonl`), "{}\n", "utf8");
    }
    await writeFile(join(dir, "index.jsonl"), `${"x".repeat(80)}\n`, "utf8");
    await writeFile(join(dir, "latest.json"), "{}", "utf8");

    const result = await pruneScaleSnapshotArtifacts(dir, "2026-08-01T01:00:00.000Z", {
      reportRetention: 4,
      indexSegmentMaxBytes: 32,
      indexSegmentRetention: 2
    });
    const names = await readdir(dir);

    assert.equal(names.filter((name) => name.endsWith("-scale-snapshot.json")).length, 4);
    assert.equal(names.filter((name) => /^index-.+\.jsonl$/u.test(name)).length, 2);
    assert.equal(names.includes("index-2026-08-01T01-00-00-000Z.jsonl"), true);
    assert.equal(names.includes("index.jsonl"), true);
    assert.equal(await readFile(join(dir, "index.jsonl"), "utf8"), "");
    assert.equal(names.includes("latest.json"), true);
    assert.equal(result.removedReports.length, 2);
    assert.equal(result.removedIndexSegments.length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
