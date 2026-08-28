import { spawn } from "node:child_process";
import { appendFile, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  analyzeStorageTrend,
  readStorageTrendSamples,
  storageTrendSampleFromScaleSnapshot
} from "./check_foundry_platform_db_storage_trend.mjs";

export const defaultScaleSnapshotOptions = {
  outputDir: "artifacts/db-scale-snapshots",
  reportRetention: 672,
  indexSegmentMaxBytes: 4 * 1024 * 1024,
  indexSegmentRetention: 16,
  commandTimeoutMs: 30_000,
  commandMaxOutputBytes: 8 * 1024 * 1024
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL scale snapshot",
    "",
    "Usage:",
    "  npm run db:scale:snapshot",
    "  npm run db:scale:snapshot -- --strict",
    "  npm run db:scale:snapshot -- --output-dir artifacts/db-scale-snapshots",
    "  npm run db:scale:snapshot -- --report-retention 672 --index-segment-retention 16",
    "  npm run db:scale:snapshot -- --no-write",
    "  npm run db:scale:snapshot -- --skip-docker --skip-backup",
    "  npm run db:scale:snapshot:help",
    "  npm run db:scale:snapshot:test",
    "",
    "Behavior:",
    "  Runs lightweight read-only storage health commands and writes a timestamped evidence report.",
    "  Captures readiness, backup, off-host replica, PITR, storage, capacity, conflict-key, materialization, projection, lock, query-plan, production-data index review, and maintenance summaries.",
    "  Computes a bounded post-reclaim storage growth trend including the current snapshot.",
    "  Bounds every child command by timeout and combined stdout/stderr bytes; overflow fails closed.",
    "  Does not run high-cardinality probes, archive probes, benchmark soak, schema changes, retention deletes, or compaction jobs.",
    "  Retains 7 days of 15-minute full reports and size-rotated compact JSONL segments for longer-horizon capacity trends.",
    "  The active index is index.jsonl; completed bounded segments are named index-<timestamp>.jsonl.",
    "  Use --no-write when only the composed JSON response is needed.",
    "  --skip-docker keeps PostgreSQL evidence while omitting host/Docker storage inspection and volume ownership.",
    "",
    "Exit codes:",
    "  0  Snapshot completed. With --strict, every child status was ok/ready/noop/planned.",
    "  1  With --strict, one or more child commands failed, lacked JSON evidence, or reported attention/critical status.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function integerArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, Math.floor(value))) : fallback;
}

export function parseScaleSnapshotArgs(args) {
  return {
    strict: args.includes("--strict"),
    writeArtifacts: !args.includes("--no-write"),
    outputDir: stringArg(args, "--output-dir", defaultScaleSnapshotOptions.outputDir),
    reportRetention: integerArg(args, "--report-retention", defaultScaleSnapshotOptions.reportRetention, 4, 100_000),
    indexSegmentMaxBytes: integerArg(args, "--index-segment-max-bytes", defaultScaleSnapshotOptions.indexSegmentMaxBytes, 64 * 1024, 1024 * 1024 * 1024),
    indexSegmentRetention: integerArg(args, "--index-segment-retention", defaultScaleSnapshotOptions.indexSegmentRetention, 2, 10_000),
    commandTimeoutMs: integerArg(args, "--command-timeout-ms", defaultScaleSnapshotOptions.commandTimeoutMs, 1000, 300_000),
    commandMaxOutputBytes: integerArg(args, "--command-max-output-bytes", defaultScaleSnapshotOptions.commandMaxOutputBytes, 64 * 1024, 16 * 1024 * 1024),
    skipReadiness: args.includes("--skip-readiness"),
    skipBackup: args.includes("--skip-backup"),
    skipDocker: args.includes("--skip-docker"),
    skipStorage: args.includes("--skip-storage"),
    skipStorageTrend: args.includes("--skip-storage-trend"),
    skipCapacity: args.includes("--skip-capacity"),
    skipConflictKeys: args.includes("--skip-conflict-keys"),
    skipMaterializations: args.includes("--skip-materializations"),
    skipProjections: args.includes("--skip-projections"),
    skipLocks: args.includes("--skip-locks"),
    skipQueryPlans: args.includes("--skip-query-plans"),
    skipMaintenance: args.includes("--skip-maintenance")
  };
}

function npmExecutable() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function npmRunArgs(script, forwardedArgs = []) {
  return ["run", script, ...(forwardedArgs.length ? ["--", ...forwardedArgs] : [])];
}

function snapshotCommand(id, description, script, args = []) {
  return {
    id,
    description,
    command: npmExecutable(),
    args: npmRunArgs(script, args)
  };
}

function internalSnapshotCommand(id, description) {
  return { id, description, command: "internal", args: [], internal: true };
}

export function buildScaleSnapshotCommandPlan(options) {
  const commands = [];
  if (!options.skipReadiness) {
    commands.push(snapshotCommand("readiness", "schema baseline and critical-index readiness", "db:readiness:status"));
  }
  if (!options.skipBackup) {
    commands.push(snapshotCommand("backup-protection", "encrypted backup RPO and isolated restore RTO protection", "docker:backup:status", ["--summary-only"]));
    commands.push(snapshotCommand("backup-scheduler", "automatic backup cycle freshness and task configuration", "docker:backup:scheduler:status"));
    commands.push(snapshotCommand("backup-replica", "off-host immutable backup replica readiness", "docker:backup:replica:status"));
    commands.push(snapshotCommand("pitr-readiness", "WAL archive, physical backup, and recovery drill readiness", "docker:backup:pitr:status"));
    commands.push(snapshotCommand("pitr-local-integration", "local-only encrypted target-time recovery integration status", "docker:backup:pitr:integration:status"));
  }
  if (!options.skipStorage) {
    commands.push(snapshotCommand(
      "storage",
      "high-growth storage and compaction pressure",
      "db:storage:status",
      options.skipDocker ? ["--skip-host-storage"] : []
    ));
    if (!options.skipDocker) {
      commands.push(snapshotCommand("docker-volume-ownership", "bounded Docker volume ownership and protection audit", "db:storage:volumes:audit"));
    }
    if (!options.skipStorageTrend) {
      commands.push(internalSnapshotCommand("storage-trend", "bounded post-reclaim storage growth trend"));
    }
  }
  if (!options.skipCapacity) {
    commands.push(snapshotCommand("capacity", "capacity, bloat-pressure, stale-statistics, and index-usage diagnostics", "db:capacity:status"));
  }
  if (!options.skipConflictKeys) {
    commands.push(snapshotCommand("conflict-keys", "tenant-scoped idempotency and ref-table indexes", "db:conflict-keys:status"));
  }
  if (!options.skipMaterializations) {
    commands.push(snapshotCommand("materializations", "materialization queue backlog and lease health", "db:materializations:status"));
  }
  if (!options.skipProjections) {
    commands.push(snapshotCommand("projections", "projection checkpoint lag and lease health", "db:projections:status"));
  }
  if (!options.skipLocks) {
    commands.push(snapshotCommand("locks", "lock pressure and long transactions", "db:locks:status"));
  }
  if (!options.skipQueryPlans) {
    commands.push(snapshotCommand("query-plans", "hot read query plans on current data", "db:query-plans:status"));
    commands.push(snapshotCommand("query-plan-production-review", "production-data hot read index review", "db:query-plans:production-review"));
  }
  if (!options.skipMaintenance) {
    commands.push(snapshotCommand("maintenance", "scheduled dry-run maintenance summary", "db:maintenance:run"));
  }
  return commands;
}

export function parseJsonOutput(output) {
  const lines = String(output ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().startsWith("{"));
  if (start < 0) return undefined;
  return JSON.parse(lines.slice(start).join("\n"));
}

export async function runBoundedSnapshotCommand(command, args, options = {}) {
  return await new Promise((resolve) => {
    const useWindowsCmd = process.platform === "win32" && command.endsWith(".cmd");
    const resolvedCommand = useWindowsCmd ? process.env.ComSpec ?? "cmd.exe" : command;
    const resolvedArgs = useWindowsCmd ? ["/d", "/s", "/c", command, ...args] : args;
    const child = spawn(resolvedCommand, resolvedArgs, {
      cwd: options.cwd ?? process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let outputBytes = 0;
    let overflow = false;
    let timedOut = false;
    let settled = false;
    const timeoutMs = Math.max(1000, Math.min(Number(options.timeoutMs ?? defaultScaleSnapshotOptions.commandTimeoutMs), 300_000));
    const maxOutputBytes = Math.max(64 * 1024, Math.min(Number(options.maxOutputBytes ?? defaultScaleSnapshotOptions.commandMaxOutputBytes), 16 * 1024 * 1024));
    const append = (current, chunk) => {
      if (overflow) return current;
      const bytes = Buffer.from(chunk, "utf8");
      const remaining = Math.max(0, maxOutputBytes - outputBytes);
      outputBytes += bytes.length;
      if (bytes.length <= remaining) return current + chunk;
      overflow = true;
      child.kill();
      return current + bytes.subarray(0, remaining).toString("utf8");
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout = append(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = append(stderr, chunk); });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.on("close", (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      let parsed;
      let parseError;
      if (overflow) parseError = "snapshot child output exceeded the bounded capture";
      else if (timedOut) parseError = "snapshot child command exceeded its timeout";
      else {
        try {
          parsed = parseJsonOutput(stdout);
        } catch (error) {
          parseError = error instanceof Error ? error.message : String(error);
        }
      }
      resolve({
        command,
        args,
        exitCode: exitCode ?? 1,
        stdout,
        stderr,
        parsed,
        parseError,
        timedOut,
        overflow,
        outputBytes
      });
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        command,
        args,
        exitCode: 1,
        stdout,
        stderr,
        error: error.message,
        timedOut,
        overflow,
        outputBytes
      });
    });
  });
}

export function snapshotStatusOf(parsed) {
  return parsed?.status ?? parsed?.summary?.status ?? parsed?.summary?.readinessStatus ?? "unknown";
}

export function compactStorageTableMetrics(tables, limit = 250) {
  return (Array.isArray(tables) ? tables : [])
    .filter((table) => table?.present !== false && typeof table?.table === "string")
    .map((table) => ({
      table: table.table,
      area: typeof table.area === "string" ? table.area : "unknown",
      status: typeof table.status === "string" ? table.status : "unknown",
      rowEstimate: numberField(table.rowEstimate),
      deadTuples: numberField(table.deadTuples),
      tableBytes: numberField(table.tableBytes),
      indexBytes: numberField(table.indexBytes),
      totalBytes: numberField(table.totalBytes)
    }))
    .sort((left, right) => right.totalBytes - left.totalBytes || left.table.localeCompare(right.table))
    .slice(0, Math.max(1, Math.min(250, Math.floor(limit))));
}

function compactSummary(parsed, commandId) {
  if (!parsed) return undefined;
  const summary = parsed.summary ? { ...parsed.summary } : {
    status: parsed.status,
    readinessStatus: parsed.readinessStatus
  };
  if (commandId === "storage") {
    summary.tableStorage = compactStorageTableMetrics(parsed.footprint?.relations ?? parsed.tables);
  }
  return summary;
}

function compactCommandResult(command, result) {
  return {
    id: command.id,
    description: command.description,
    command: command.command,
    args: command.args,
    exitCode: result.exitCode,
    status: snapshotStatusOf(result.parsed),
    summary: compactSummary(result.parsed, command.id),
    parseError: result.parseError,
    error: result.error,
    timedOut: Boolean(result.timedOut),
    outputOverflow: Boolean(result.overflow),
    outputBytes: numberField(result.outputBytes)
  };
}

function addFinding(findings, severity, code, message, snapshotId) {
  findings.push({ severity, code, message, snapshotId });
}

const okSnapshotStatuses = new Set(["ok", "ready", "noop", "planned"]);

function numberField(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function summarizeProductionReview(results) {
  const review = results.find((result) => result.id === "query-plan-production-review");
  if (!review?.summary) return {};
  return {
    productionReviewStatus: review.status,
    productionReviewCheckedQueries: numberField(review.summary.checkedQueries),
    productionReviewProductionSizedQueries: numberField(review.summary.productionSizedQueries),
    productionReviewAttentionQueries: numberField(review.summary.attentionQueries),
    productionReviewCriticalQueries: numberField(review.summary.criticalQueries),
    productionReviewPlanAttentionQueries: numberField(review.summary.planAttentionQueries),
    productionReviewMissingExpectedIndexes: numberField(review.summary.missingExpectedIndexes),
    productionReviewUnusedExpectedIndexesOnProductionTables: numberField(review.summary.unusedExpectedIndexesOnProductionTables),
    productionReviewStaleProductionTableStatistics: numberField(review.summary.staleProductionTableStatistics),
    productionReviewSequentialScanPressureTables: numberField(review.summary.sequentialScanPressureTables)
  };
}

function summarizeMaintenancePartitions(results) {
  const maintenance = results.find((result) => result.id === "maintenance");
  if (!maintenance?.summary) return {};
  return {
    retentionMaintenanceStatus: maintenance.summary.retentionStatus,
    retentionMaintenanceMode: maintenance.summary.retentionMode,
    retentionEligibleFamilies: numberField(maintenance.summary.retentionEligibleFamilies),
    retentionEstimatedTargetRows: numberField(maintenance.summary.retentionEstimatedTargetRows),
    retentionEstimatedSkippedRows: numberField(maintenance.summary.retentionEstimatedSkippedRows),
    retentionDeletedRows: numberField(maintenance.summary.retentionDeletedRows),
    partitionMaintenanceStatus: maintenance.summary.partitionStatus,
    partitionParentRebuildFamilies: numberField(maintenance.summary.partitionParentRebuildFamilies),
    partitionDeferredParentRebuildFamilies: numberField(maintenance.summary.partitionDeferredParentRebuildFamilies),
    partitionChildPartitions: numberField(maintenance.summary.partitionChildPartitions),
    partitionStatements: numberField(maintenance.summary.partitionStatements),
    partitionExecutedStatements: numberField(maintenance.summary.partitionExecutedStatements)
  };
}

function summarizeBackupProtection(results) {
  const backup = results.find((result) => result.id === "backup-protection");
  if (!backup?.summary) return {};
  return {
    backupProtectionStatus: backup.status,
    backupProtectionReady: Boolean(backup.summary.protectionReady),
    backupTotal: numberField(backup.summary.total),
    backupVerified: numberField(backup.summary.verified),
    backupEncrypted: numberField(backup.summary.encrypted),
    backupPlaintext: numberField(backup.summary.plaintext),
    backupAgeHours: backup.summary.backupAgeHours ?? null,
    backupFutureSkewHours: backup.summary.backupFutureSkewHours ?? null,
    backupRestoreEvidenceFutureSkewHours: backup.summary.restoreEvidenceFutureSkewHours ?? null,
    backupClockSkewCompliant: backup.summary.clockSkewCompliant === true,
    backupRpoCompliant: Boolean(backup.summary.rpoCompliant),
    backupLatestRestoreVerifiedAt: backup.summary.latestRestoreVerifiedAt ?? null,
    backupLatestRestoreDurationSeconds: backup.summary.latestRestoreDurationSeconds ?? null,
    backupRtoCompliant: backup.summary.rtoCompliant === true,
    backupMinimumVerifiedCopiesMet: Boolean(backup.summary.minimumVerifiedCopiesMet),
    backupEncryptionCompliant: Boolean(backup.summary.encryptionCompliant)
  };
}

function summarizeBackupScheduler(results) {
  const scheduler = results.find((result) => result.id === "backup-scheduler");
  if (!scheduler?.summary) return {};
  return {
    backupSchedulerStatus: scheduler.status,
    backupSchedulerLatestStatus: scheduler.summary.latestStatus,
    backupSchedulerLatestOutcome: scheduler.summary.latestOutcome,
    backupSchedulerLatestCompletedAt: scheduler.summary.latestCompletedAt,
    backupSchedulerLatestAgeMs: numberField(scheduler.summary.latestAgeMs),
    backupSchedulerLatestFutureSkewMs: scheduler.summary.latestFutureSkewMs ?? null,
    backupSchedulerClockSkewCompliant: scheduler.summary.clockSkewCompliant === true,
    backupSchedulerLockPresent: scheduler.summary.lockPresent === true,
    backupSchedulerLockFutureSkewMs: scheduler.summary.lockFutureSkewMs ?? null,
    backupSchedulerLockClockSkewCompliant: scheduler.summary.lockClockSkewCompliant === true,
    backupIntegrityStatus: scheduler.summary.backupIntegrityStatus,
    backupIntegrityChecked: numberField(scheduler.summary.backupIntegrityChecked),
    backupIntegrityMatched: numberField(scheduler.summary.backupIntegrityMatched),
    backupIntegrityMismatches: numberField(scheduler.summary.backupIntegrityMismatches),
    backupIntegrityUnchecked: numberField(scheduler.summary.backupIntegrityUnchecked),
    backupIntegrityCheckedBytes: numberField(scheduler.summary.backupIntegrityCheckedBytes),
    backupIntegrityHashed: numberField(scheduler.summary.backupIntegrityHashed),
    backupIntegrityHashedBytes: numberField(scheduler.summary.backupIntegrityHashedBytes),
    backupIntegrityCached: numberField(scheduler.summary.backupIntegrityCached),
    backupIntegrityStale: numberField(scheduler.summary.backupIntegrityStale),
    backupDurationTrendStatus: scheduler.summary.durationTrendStatus,
    backupRestoreDurationSamples: numberField(scheduler.summary.restoreDurationSamples),
    backupRestoreDurationLatestMs: numberField(scheduler.summary.restoreDurationLatestMs),
    backupRestoreDurationP95Ms: numberField(scheduler.summary.restoreDurationP95Ms),
    backupRestoreDurationTrendStatus: scheduler.summary.restoreDurationTrendStatus,
    backupRestoreDurationBudgetStatus: scheduler.summary.restoreDurationBudgetStatus,
    backupRestoreDurationBudgetUtilization: scheduler.summary.restoreDurationBudgetUtilization ?? null,
    backupCycleDurationLatestMs: numberField(scheduler.summary.cycleDurationLatestMs),
    backupCycleDurationP95Ms: numberField(scheduler.summary.cycleDurationP95Ms),
    backupCycleScheduleBudgetStatus: scheduler.summary.cycleScheduleBudgetStatus,
    backupCycleScheduleBudgetUtilization: scheduler.summary.cycleScheduleBudgetUtilization ?? null,
    backupSchedulerTaskInstalled: Boolean(scheduler.summary.taskInstalled),
    backupSchedulerTaskState: scheduler.summary.taskState,
    backupSchedulerTaskLastResult: scheduler.summary.taskLastResult,
    backupSchedulerTaskNextRunTime: scheduler.summary.taskNextRunTime
  };
}

function summarizeDisasterRecovery(results) {
  const replica = results.find((result) => result.id === "backup-replica");
  const pitr = results.find((result) => result.id === "pitr-readiness");
  const localIntegration = results.find((result) => result.id === "pitr-local-integration");
  return {
    backupReplicaStatus: replica?.status,
    backupReplicaConfigured: Boolean(replica?.summary?.configured),
    backupReplicaOffHostReady: Boolean(replica?.summary?.offHostReady),
    backupReplicaRemoteReceiptVerified: Boolean(replica?.summary?.remoteReceiptVerified),
    backupReplicaFutureSkewMs: replica?.summary?.futureSkewMs ?? null,
    backupReplicaClockSkewCompliant: replica?.summary?.clockSkewCompliant ?? null,
    pitrReadinessStatus: pitr?.status,
    pitrReady: Boolean(pitr?.summary?.pitrReady),
    pitrClockSkewCompliant: pitr?.summary?.clockSkewCompliant === true,
    pitrClockSkewSources: pitr?.summary?.clockSkewSources ?? [],
    pitrArchiveEnabled: Boolean(pitr?.summary?.archiveEnabled),
    pitrArchiveTargetConfigured: Boolean(pitr?.summary?.archiveTargetConfigured),
    pitrBaseBackupPresent: Boolean(pitr?.summary?.baseBackupPresent),
    pitrBaseBackupOffHostVerified: Boolean(pitr?.summary?.baseBackupOffHostVerified),
    pitrSchedulerSuccessPresent: Boolean(pitr?.summary?.schedulerSuccessPresent),
    pitrRecoveryDrillPresent: Boolean(pitr?.summary?.recoveryDrillPresent),
    pitrLocalIntegrationStatus: localIntegration?.status,
    pitrLocalIntegrationReady: Boolean(localIntegration?.summary?.localPitrIntegrationReady),
    pitrLocalIntegrationCompletedAt: localIntegration?.summary?.completedAt,
    pitrLocalIntegrationDurationSeconds: localIntegration?.summary?.durationSeconds ?? null,
    pitrLocalIntegrationFutureSkewMs: localIntegration?.summary?.futureSkewMs ?? null,
    pitrLocalIntegrationClockSkewCompliant: localIntegration?.summary?.clockSkewCompliant === true,
    pitrLocalIntegrationRtoCompliant: localIntegration?.summary?.rtoCompliant === true,
    pitrLocalIntegrationCleanupVerified: localIntegration?.summary?.cleanupVerified === true
  };
}

function summarizeStorageCapacity(results) {
  const storage = results.find((result) => result.id === "storage");
  const trend = results.find((result) => result.id === "storage-trend");
  const volumeAudit = results.find((result) => result.id === "docker-volume-ownership");
  const dockerEvidenceSkipped = !volumeAudit && storage?.summary?.dockerStorageStatus === "skipped";
  const diskEvidenceSkipped = storage?.summary?.hostDiskEvidenceSkipped === true;
  return {
    storageDatabaseStatus: storage?.summary?.databaseStatus ?? storage?.summary?.status,
    storageRowEstimate: numberField(storage?.summary?.rowEstimate),
    storageTableBytes: numberField(storage?.summary?.tableBytes),
    storageIndexBytes: numberField(storage?.summary?.indexBytes),
    storageTotalBytes: numberField(storage?.summary?.totalBytes),
    storageMetric: storage?.summary?.storageMetric,
    storageDatabaseBytes: numberField(storage?.summary?.databaseBytes),
    storageUserRelationBytes: numberField(storage?.summary?.userRelationBytes),
    storageDatabaseOverheadBytes: numberField(storage?.summary?.databaseOverheadBytes),
    storageUserRelationCoverageRatio: numberField(storage?.summary?.userRelationCoverageRatio),
    storageUserRelations: numberField(storage?.summary?.userRelations),
    storageCapturedRelations: numberField(storage?.summary?.capturedRelations),
    storageCapturedRelationBytes: numberField(storage?.summary?.capturedRelationBytes),
    storageUncapturedUserRelationBytes: numberField(storage?.summary?.uncapturedUserRelationBytes),
    storageRelationsTruncated: Boolean(storage?.summary?.relationsTruncated),
    storageTempFiles: numberField(storage?.summary?.tempFiles),
    storageTempBytes: numberField(storage?.summary?.tempBytes),
    storageTempIoStatus: storage?.summary?.tempIoEffectiveStatus,
    storageTempIoAvailable: storage?.summary?.tempIoAvailable === true,
    storageTempIoReasons: storage?.summary?.tempIoReasons ?? [],
    storageTempWorkMemBytes: numberField(storage?.summary?.tempWorkMemBytes),
    storageTempFileLimitBytes: numberField(storage?.summary?.tempFileLimitBytes),
    storageTempLogFilesBytes: numberField(storage?.summary?.tempLogFilesBytes),
    storageTempDatabaseWrittenBytesPerHour: numberField(storage?.summary?.tempDatabaseWrittenBytesPerHour),
    storageTempStatementWrittenBytes: numberField(storage?.summary?.tempStatementWrittenBytes),
    storageTempStatementStatsStartedAt: storage?.summary?.tempStatementStatsStartedAt,
    storageTempStatementWrittenBytesPerHour: numberField(storage?.summary?.tempStatementWrittenBytesPerHour),
    storageTempStatementAttributionAvailable: storage?.summary?.tempStatementAttributionAvailable === true,
    storageTempStatementAttributionWindowSkewMs: numberField(storage?.summary?.tempStatementAttributionWindowSkewMs),
    storageTempStatementAttributionReason: storage?.summary?.tempStatementAttributionReason,
    storageTempStatementAttributedRatio: storage?.summary?.tempStatementAttributedRatio ?? null,
    storageTempIoTopRelation: storage?.summary?.tempIoTopRelation,
    storageWalStatus: storage?.summary?.walStorageStatus,
    storageDurabilityStatus: storage?.summary?.durabilityStatus,
    storageFsync: storage?.summary?.fsync,
    storageFullPageWrites: storage?.summary?.fullPageWrites,
    storageSynchronousCommit: storage?.summary?.synchronousCommit,
    storageDataChecksums: storage?.summary?.dataChecksums,
    storageWalLevel: storage?.summary?.walLevel,
    storageWalCompression: storage?.summary?.walCompression,
    storagePitrCapable: Boolean(storage?.summary?.pitrCapable),
    storageWalConfigurationStatus: storage?.summary?.walConfigurationStatus,
    storageWalEfficiencyStatus: storage?.summary?.walEfficiencyStatus,
    storageWalEfficiencyReasons: storage?.summary?.walEfficiencyReasons,
    storageMaxSlotWalRetentionUnlimited: Boolean(storage?.summary?.maxSlotWalRetentionUnlimited),
    storageWalDirectoryStatus: storage?.summary?.walDirectoryStatus,
    storageWalDirectoryAvailable: Boolean(storage?.summary?.walDirectoryAvailable),
    storageWalDirectoryBytes: numberField(storage?.summary?.walDirectoryBytes),
    storageReplicationSlots: numberField(storage?.summary?.replicationSlots),
    storageReplicationSlotRetainedBytes: numberField(storage?.summary?.replicationSlotRetainedBytes),
    storageWalArchiverStatus: storage?.summary?.walArchiverStatus,
    storageWalArchiverUnresolvedFailure: Boolean(storage?.summary?.walArchiverUnresolvedFailure),
    storageClusterTablespaceBytes: numberField(storage?.summary?.clusterTablespaceBytes),
    storageTablespaceFreeBytesAvailable: Boolean(storage?.summary?.tablespaceFreeBytesAvailable),
    storageHostStatus: storage?.summary?.hostStorageStatus,
    storageHostDiskEvidenceSkipped: storage?.summary?.hostDiskEvidenceSkipped === true,
    storageClockStatus: storage?.summary?.hostClockStatus,
    storageClockAvailable: storage?.summary?.hostClockAvailable === true,
    storageServerClock: storage?.summary?.serverClock,
    storageHostObservedAt: storage?.summary?.hostObservedAt,
    storageServerClockDriftMs: storage?.summary?.serverClockDriftMs ?? null,
    storageServerClockAbsoluteDriftMs: storage?.summary?.serverClockAbsoluteDriftMs ?? null,
    storageHostDiskStatus: storage?.summary?.hostDiskStatus,
    storageHostDiskAvailable: Boolean(storage?.summary?.hostDiskAvailable),
    storageHostDiskSource: storage?.summary?.hostDiskSource,
    storageHostDiskTotalBytes: numberField(storage?.summary?.hostDiskTotalBytes),
    storageHostDiskAvailableBytes: numberField(storage?.summary?.hostDiskAvailableBytes),
    storageHostDiskAvailableRatio: numberField(storage?.summary?.hostDiskAvailableRatio),
    storageHostInodeAvailableRatio: numberField(storage?.summary?.hostInodeAvailableRatio),
    storageHostBackingDiskStatus: storage?.summary?.hostBackingDiskStatus,
    storageHostBackingDiskAvailable: Boolean(storage?.summary?.hostBackingDiskAvailable),
    storageHostBackingDiskSource: storage?.summary?.hostBackingDiskSource,
    storageHostBackingDiskTotalBytes: numberField(storage?.summary?.hostBackingDiskTotalBytes),
    storageHostBackingDiskAvailableBytes: numberField(storage?.summary?.hostBackingDiskAvailableBytes),
    storageHostBackingDiskAvailableRatio: numberField(storage?.summary?.hostBackingDiskAvailableRatio),
    storageDockerStatus: storage?.summary?.dockerStorageStatus,
    storageDockerEvidenceSkipped: dockerEvidenceSkipped,
    storageDockerReasons: Array.isArray(storage?.summary?.dockerStorageReasons)
      ? storage.summary.dockerStorageReasons.slice(0, 20)
      : [],
    storageDockerImageBytes: numberField(storage?.summary?.dockerImageBytes),
    storageDockerReclaimableImageBytes: numberField(storage?.summary?.dockerReclaimableImageBytes),
    storageDockerVolumeBytes: numberField(storage?.summary?.dockerVolumeBytes),
    storageDockerReclaimableVolumeBytes: numberField(storage?.summary?.dockerReclaimableVolumeBytes),
    storageDockerBuildCacheBytes: numberField(storage?.summary?.dockerBuildCacheBytes),
    storageDockerReclaimableBuildCacheBytes: numberField(storage?.summary?.dockerReclaimableBuildCacheBytes),
    storageDockerReclaimableBuildCacheToBackingAvailableRatio: numberField(storage?.summary?.dockerReclaimableBuildCacheToBackingAvailableRatio),
    storageDockerExternalDanglingVolumeBytes: numberField(storage?.summary?.dockerExternalDanglingVolumeBytes),
    storageDockerFoundryActiveVolumeCount: numberField(storage?.summary?.dockerFoundryActiveVolumeCount),
    storageDockerFoundryDanglingVolumeBytes: numberField(storage?.summary?.dockerFoundryDanglingVolumeBytes),
    storageIoStatus: storage?.summary?.ioStatus,
    storagePgStatIoAvailable: Boolean(storage?.summary?.pgStatIoAvailable),
    storageIoTimingAvailable: Boolean(storage?.summary?.ioTimingAvailable),
    storageIoStatsReset: storage?.summary?.ioStatsReset,
    storageIoReads: numberField(storage?.summary?.ioReads),
    storageIoReadBytes: numberField(storage?.summary?.ioReadBytes),
    storageIoReadTimeMs: numberField(storage?.summary?.ioReadTimeMs),
    storageIoAverageReadMs: numberField(storage?.summary?.ioAverageReadMs),
    storageIoWrites: numberField(storage?.summary?.ioWrites),
    storageIoWriteBytes: numberField(storage?.summary?.ioWriteBytes),
    storageIoWriteTimeMs: numberField(storage?.summary?.ioWriteTimeMs),
    storageIoAverageWriteMs: numberField(storage?.summary?.ioAverageWriteMs),
    storageIoFsyncs: numberField(storage?.summary?.ioFsyncs),
    storageIoFsyncTimeMs: numberField(storage?.summary?.ioFsyncTimeMs),
    storageIoAverageFsyncMs: numberField(storage?.summary?.ioAverageFsyncMs),
    storageTrendStatus: trend?.summary?.trendStatus,
    storageTrendFutureSamplesExcluded: numberField(trend?.summary?.futureSamplesExcluded),
    storageTrendFutureSkewMs: trend?.summary?.latestFutureSkewMs ?? null,
    storageTrendClockSkewCompliant: trend?.summary?.clockSkewCompliant === true,
    storageTrendSamples: numberField(trend?.summary?.samples),
    storageTrendEpochSamples: numberField(trend?.summary?.epochSamples),
    storageTrendReclaimEvents: numberField(trend?.summary?.reclaimEvents),
    storageGrowthBytesPerDay: numberField(trend?.summary?.growthBytesPerDay),
    storageTempTrendStatus: trend?.summary?.tempTrendStatus,
    storageTempBytesPerDay: numberField(trend?.summary?.tempBytesPerDay),
    storageIoTrendStatus: trend?.summary?.ioTrendStatus,
    storageIoReadIops: numberField(trend?.summary?.ioReadIops),
    storageIoReadBytesPerSecond: numberField(trend?.summary?.ioReadBytesPerSecond),
    storageIoIntervalAverageReadMs: numberField(trend?.summary?.ioIntervalAverageReadMs),
    storageIoWriteIops: numberField(trend?.summary?.ioWriteIops),
    storageIoWriteBytesPerSecond: numberField(trend?.summary?.ioWriteBytesPerSecond),
    storageIoIntervalAverageWriteMs: numberField(trend?.summary?.ioIntervalAverageWriteMs),
    storageIoFsyncsPerSecond: numberField(trend?.summary?.ioFsyncsPerSecond),
    storageIoIntervalAverageFsyncMs: numberField(trend?.summary?.ioIntervalAverageFsyncMs),
    storageDockerPressureStatus: dockerEvidenceSkipped ? "skipped" : trend?.summary?.dockerPressureStatus,
    storageDockerExternalDanglingTrendStatus: dockerEvidenceSkipped ? "skipped" : trend?.summary?.dockerExternalDanglingTrend?.status,
    storageDockerExternalDanglingMovement: trend?.summary?.dockerExternalDanglingTrend?.movement,
    storageDockerExternalDanglingTrendSamples: numberField(trend?.summary?.dockerExternalDanglingTrend?.samples),
    storageDockerExternalDanglingGrowthBytesPerDay: numberField(trend?.summary?.dockerExternalDanglingTrend?.growthBytesPerDay),
    storageDockerExternalDanglingReclaimEvents: numberField(trend?.summary?.dockerExternalDanglingTrend?.reclaimEvents),
    storageDockerReclaimableVolumeTrendStatus: dockerEvidenceSkipped ? "skipped" : trend?.summary?.dockerReclaimableVolumeTrend?.status,
    storageDockerReclaimableVolumeMovement: trend?.summary?.dockerReclaimableVolumeTrend?.movement,
    storageDockerReclaimableVolumeTrendSamples: numberField(trend?.summary?.dockerReclaimableVolumeTrend?.samples),
    storageDockerReclaimableVolumeGrowthBytesPerDay: numberField(trend?.summary?.dockerReclaimableVolumeTrend?.growthBytesPerDay),
    storageDockerReclaimableVolumeReclaimEvents: numberField(trend?.summary?.dockerReclaimableVolumeTrend?.reclaimEvents),
    storageHostDiskTrendStatus: diskEvidenceSkipped ? "skipped" : trend?.summary?.hostDiskTrend?.status,
    storageHostDiskConsumptionBytesPerDay: numberField(trend?.summary?.hostDiskTrend?.consumptionBytesPerDay),
    storageHostDiskDaysToWarning: trend?.summary?.hostDiskTrend?.daysToWarning ?? null,
    storageHostDiskDaysToCritical: trend?.summary?.hostDiskTrend?.daysToCritical ?? null,
    storageHostBackingDiskTrendStatus: diskEvidenceSkipped ? "skipped" : trend?.summary?.hostBackingDiskTrend?.status,
    storageHostBackingDiskConsumptionBytesPerDay: numberField(trend?.summary?.hostBackingDiskTrend?.consumptionBytesPerDay),
    storageHostBackingDiskDaysToWarning: trend?.summary?.hostBackingDiskTrend?.daysToWarning ?? null,
    storageHostBackingDiskDaysToCritical: trend?.summary?.hostBackingDiskTrend?.daysToCritical ?? null,
    dockerVolumeAuditStatus: dockerEvidenceSkipped ? "skipped" : volumeAudit?.status,
    dockerVolumeAuditCount: numberField(volumeAudit?.summary?.volumeCount),
    dockerVolumeAuditDanglingCount: numberField(volumeAudit?.summary?.danglingVolumeCount),
    dockerVolumeAuditDanglingBytes: numberField(volumeAudit?.summary?.danglingBytes),
    dockerVolumeAuditCurrentPostgresVolume: volumeAudit?.summary?.currentPostgresVolume,
    dockerVolumeAuditCurrentPostgresBytes: numberField(volumeAudit?.summary?.currentPostgresBytes),
    dockerVolumeAuditFoundryDanglingCount: numberField(volumeAudit?.summary?.foundryDanglingCount),
    dockerVolumeAuditFoundryDanglingBytes: numberField(volumeAudit?.summary?.foundryDanglingBytes),
    dockerVolumeAuditDeclaredDanglingCount: numberField(volumeAudit?.summary?.declaredDanglingCount),
    dockerVolumeAuditDeclaredDanglingBytes: numberField(volumeAudit?.summary?.declaredDanglingBytes),
    dockerVolumeAuditFoundryDeclaredDanglingCount: numberField(volumeAudit?.summary?.foundryDeclaredDanglingCount),
    dockerVolumeAuditFoundryDeclaredDanglingBytes: numberField(volumeAudit?.summary?.foundryDeclaredDanglingBytes),
    dockerVolumeAuditManualReviewCandidates: numberField(volumeAudit?.summary?.manualReviewCandidates),
    dockerVolumeAuditManualReviewBytes: numberField(volumeAudit?.summary?.manualReviewBytes),
    dockerVolumeAuditHighRiskDanglingCount: numberField(volumeAudit?.summary?.highRiskDanglingCount),
    dockerVolumeAuditHighRiskDanglingBytes: numberField(volumeAudit?.summary?.highRiskDanglingBytes),
    dockerVolumeAuditFoundryManualReviewCount: numberField(volumeAudit?.summary?.foundryManualReviewCount),
    dockerVolumeAuditFoundryManualReviewBytes: numberField(volumeAudit?.summary?.foundryManualReviewBytes),
    dockerVolumeAuditFoundryHighRiskDanglingCount: numberField(volumeAudit?.summary?.foundryHighRiskDanglingCount),
    dockerVolumeAuditFoundryHighRiskDanglingBytes: numberField(volumeAudit?.summary?.foundryHighRiskDanglingBytes),
    dockerVolumeAuditExternalManualReviewCount: numberField(volumeAudit?.summary?.externalManualReviewCount),
    dockerVolumeAuditExternalManualReviewBytes: numberField(volumeAudit?.summary?.externalManualReviewBytes),
    dockerVolumeAuditAutomaticRemovalCandidates: numberField(volumeAudit?.summary?.automaticRemovalCandidates),
    dockerVolumeAuditFutureDatedVolumeCount: numberField(volumeAudit?.summary?.futureDatedVolumeCount),
    dockerVolumeAuditMaximumFutureSkewMs: numberField(volumeAudit?.summary?.maximumFutureSkewMs),
    dockerVolumeAuditClockSkewCompliant: dockerEvidenceSkipped
      ? null
      : volumeAudit?.summary?.clockSkewCompliant === true,
    dockerVolumeAuditInventorySha256: volumeAudit?.summary?.inventorySha256
  };
}

export function summarizeScaleSnapshotRun(run) {
  const findings = [];
  for (const result of run.results) {
    if (result.exitCode !== 0) {
      addFinding(findings, "critical", "snapshot_command_failed", "scale snapshot child command returned a non-zero exit code", result.id);
    }
    if (result.timedOut) {
      addFinding(findings, "critical", "snapshot_command_timeout", "scale snapshot child command exceeded its bounded timeout", result.id);
    }
    if (result.outputOverflow) {
      addFinding(findings, "critical", "snapshot_output_overflow", "scale snapshot child output exceeded its bounded capture", result.id);
    }
    if (result.parseError) {
      addFinding(findings, "critical", "snapshot_json_parse_failed", "scale snapshot child command did not return parseable JSON", result.id);
    }
    if (!result.parseError && result.status === "unknown") {
      addFinding(findings, "critical", "snapshot_json_missing", "scale snapshot child command did not return JSON evidence", result.id);
    }
    if (result.status === "critical") {
      addFinding(findings, "critical", "snapshot_status_critical", "scale snapshot child command reported critical status", result.id);
    } else if (!okSnapshotStatuses.has(result.status)) {
      addFinding(findings, "attention", "snapshot_status_not_ok", "scale snapshot child command reported non-ok status", result.id);
    }
  }
  const productionReview = summarizeProductionReview(run.results);
  const maintenancePartitions = summarizeMaintenancePartitions(run.results);
  const backupProtection = summarizeBackupProtection(run.results);
  const backupScheduler = summarizeBackupScheduler(run.results);
  const disasterRecovery = summarizeDisasterRecovery(run.results);
  const storageCapacity = summarizeStorageCapacity(run.results);
  const localRecoveryReady = Boolean(backupProtection.backupProtectionReady
    && backupScheduler.backupSchedulerStatus === "ok"
    && run.results.find((result) => result.id === "storage")?.status !== "critical");
  const fullDataProtectionReady = Boolean(localRecoveryReady
    && run.results.find((result) => result.id === "storage")?.status === "ok"
    && disasterRecovery.backupReplicaOffHostReady
    && disasterRecovery.pitrReady);
  return {
    status: findings.some((finding) => finding.severity === "critical")
      ? "critical"
      : findings.length
        ? "attention"
        : "ok",
    plannedChecks: run.commands.length,
    executedChecks: run.results.length,
    failedChecks: run.results.filter((result) => result.exitCode !== 0).length,
    attentionChecks: findings.filter((finding) => finding.severity === "attention").length,
    criticalChecks: findings.filter((finding) => finding.severity === "critical").length,
    childStatuses: Object.fromEntries(run.results.map((result) => [result.id, result.status])),
    ...productionReview,
    ...maintenancePartitions,
    ...backupProtection,
    ...backupScheduler,
    ...disasterRecovery,
    localRecoveryReady,
    fullDataProtectionReady,
    ...storageCapacity,
    findings
  };
}

function safeTimestamp(timestamp) {
  return timestamp.replace(/[:.]/g, "-");
}

export function scaleSnapshotArtifactPaths(outputDir, checkedAt) {
  const resolvedOutputDir = resolve(outputDir);
  const fileName = `${safeTimestamp(checkedAt)}-scale-snapshot.json`;
  return {
    outputDir: resolvedOutputDir,
    reportPath: join(resolvedOutputDir, fileName),
    indexPath: join(resolvedOutputDir, "index.jsonl"),
    latestPath: join(resolvedOutputDir, "latest.json")
  };
}

function indexRowForReport(report) {
  return {
    checkedAt: report.checkedAt,
    status: report.summary.status,
    plannedChecks: report.summary.plannedChecks,
    executedChecks: report.summary.executedChecks,
    failedChecks: report.summary.failedChecks,
    attentionChecks: report.summary.attentionChecks,
    criticalChecks: report.summary.criticalChecks,
    childStatuses: report.summary.childStatuses,
    backupProtectionStatus: report.summary.backupProtectionStatus,
    backupProtectionReady: report.summary.backupProtectionReady,
    backupTotal: report.summary.backupTotal,
    backupVerified: report.summary.backupVerified,
    backupAgeHours: report.summary.backupAgeHours,
    backupFutureSkewHours: report.summary.backupFutureSkewHours,
    backupRestoreEvidenceFutureSkewHours: report.summary.backupRestoreEvidenceFutureSkewHours,
    backupClockSkewCompliant: report.summary.backupClockSkewCompliant,
    backupLatestRestoreDurationSeconds: report.summary.backupLatestRestoreDurationSeconds,
    backupSchedulerStatus: report.summary.backupSchedulerStatus,
    backupSchedulerLatestOutcome: report.summary.backupSchedulerLatestOutcome,
    backupSchedulerLatestCompletedAt: report.summary.backupSchedulerLatestCompletedAt,
    backupSchedulerLatestFutureSkewMs: report.summary.backupSchedulerLatestFutureSkewMs,
    backupSchedulerClockSkewCompliant: report.summary.backupSchedulerClockSkewCompliant,
    backupSchedulerLockPresent: report.summary.backupSchedulerLockPresent,
    backupSchedulerLockFutureSkewMs: report.summary.backupSchedulerLockFutureSkewMs,
    backupSchedulerLockClockSkewCompliant: report.summary.backupSchedulerLockClockSkewCompliant,
    backupIntegrityStatus: report.summary.backupIntegrityStatus,
    backupIntegrityChecked: report.summary.backupIntegrityChecked,
    backupIntegrityMatched: report.summary.backupIntegrityMatched,
    backupIntegrityMismatches: report.summary.backupIntegrityMismatches,
    backupIntegrityUnchecked: report.summary.backupIntegrityUnchecked,
    backupIntegrityCheckedBytes: report.summary.backupIntegrityCheckedBytes,
    backupIntegrityHashed: report.summary.backupIntegrityHashed,
    backupIntegrityHashedBytes: report.summary.backupIntegrityHashedBytes,
    backupIntegrityCached: report.summary.backupIntegrityCached,
    backupIntegrityStale: report.summary.backupIntegrityStale,
    backupDurationTrendStatus: report.summary.backupDurationTrendStatus,
    backupRestoreDurationSamples: report.summary.backupRestoreDurationSamples,
    backupRestoreDurationLatestMs: report.summary.backupRestoreDurationLatestMs,
    backupRestoreDurationP95Ms: report.summary.backupRestoreDurationP95Ms,
    backupRestoreDurationTrendStatus: report.summary.backupRestoreDurationTrendStatus,
    backupRestoreDurationBudgetStatus: report.summary.backupRestoreDurationBudgetStatus,
    backupRestoreDurationBudgetUtilization: report.summary.backupRestoreDurationBudgetUtilization,
    backupCycleDurationLatestMs: report.summary.backupCycleDurationLatestMs,
    backupCycleDurationP95Ms: report.summary.backupCycleDurationP95Ms,
    backupCycleScheduleBudgetStatus: report.summary.backupCycleScheduleBudgetStatus,
    backupCycleScheduleBudgetUtilization: report.summary.backupCycleScheduleBudgetUtilization,
    dockerVolumeAuditStatus: report.summary.dockerVolumeAuditStatus,
    dockerVolumeAuditDanglingCount: report.summary.dockerVolumeAuditDanglingCount,
    dockerVolumeAuditDanglingBytes: report.summary.dockerVolumeAuditDanglingBytes,
    dockerVolumeAuditCurrentPostgresVolume: report.summary.dockerVolumeAuditCurrentPostgresVolume,
    dockerVolumeAuditFoundryDanglingBytes: report.summary.dockerVolumeAuditFoundryDanglingBytes,
    dockerVolumeAuditDeclaredDanglingCount: report.summary.dockerVolumeAuditDeclaredDanglingCount,
    dockerVolumeAuditManualReviewCandidates: report.summary.dockerVolumeAuditManualReviewCandidates,
    dockerVolumeAuditHighRiskDanglingCount: report.summary.dockerVolumeAuditHighRiskDanglingCount,
    dockerVolumeAuditAutomaticRemovalCandidates: report.summary.dockerVolumeAuditAutomaticRemovalCandidates,
    dockerVolumeAuditFutureDatedVolumeCount: report.summary.dockerVolumeAuditFutureDatedVolumeCount,
    dockerVolumeAuditMaximumFutureSkewMs: report.summary.dockerVolumeAuditMaximumFutureSkewMs,
    dockerVolumeAuditClockSkewCompliant: report.summary.dockerVolumeAuditClockSkewCompliant,
    dockerVolumeAuditInventorySha256: report.summary.dockerVolumeAuditInventorySha256,
    backupSchedulerTaskInstalled: report.summary.backupSchedulerTaskInstalled,
    backupSchedulerTaskState: report.summary.backupSchedulerTaskState,
    backupSchedulerTaskLastResult: report.summary.backupSchedulerTaskLastResult,
    backupSchedulerTaskNextRunTime: report.summary.backupSchedulerTaskNextRunTime,
    backupReplicaStatus: report.summary.backupReplicaStatus,
    backupReplicaConfigured: report.summary.backupReplicaConfigured,
    backupReplicaOffHostReady: report.summary.backupReplicaOffHostReady,
    backupReplicaRemoteReceiptVerified: report.summary.backupReplicaRemoteReceiptVerified,
    backupReplicaFutureSkewMs: report.summary.backupReplicaFutureSkewMs,
    backupReplicaClockSkewCompliant: report.summary.backupReplicaClockSkewCompliant,
    pitrReadinessStatus: report.summary.pitrReadinessStatus,
    pitrReady: report.summary.pitrReady,
    pitrClockSkewCompliant: report.summary.pitrClockSkewCompliant,
    pitrClockSkewSources: report.summary.pitrClockSkewSources,
    pitrArchiveEnabled: report.summary.pitrArchiveEnabled,
    pitrArchiveTargetConfigured: report.summary.pitrArchiveTargetConfigured,
    pitrBaseBackupPresent: report.summary.pitrBaseBackupPresent,
    pitrBaseBackupOffHostVerified: report.summary.pitrBaseBackupOffHostVerified,
    pitrSchedulerSuccessPresent: report.summary.pitrSchedulerSuccessPresent,
    pitrRecoveryDrillPresent: report.summary.pitrRecoveryDrillPresent,
    pitrLocalIntegrationStatus: report.summary.pitrLocalIntegrationStatus,
    pitrLocalIntegrationReady: report.summary.pitrLocalIntegrationReady,
    pitrLocalIntegrationCompletedAt: report.summary.pitrLocalIntegrationCompletedAt,
    pitrLocalIntegrationDurationSeconds: report.summary.pitrLocalIntegrationDurationSeconds,
    pitrLocalIntegrationFutureSkewMs: report.summary.pitrLocalIntegrationFutureSkewMs,
    pitrLocalIntegrationClockSkewCompliant: report.summary.pitrLocalIntegrationClockSkewCompliant,
    pitrLocalIntegrationCleanupVerified: report.summary.pitrLocalIntegrationCleanupVerified,
    localRecoveryReady: report.summary.localRecoveryReady,
    fullDataProtectionReady: report.summary.fullDataProtectionReady,
    storageRowEstimate: report.summary.storageRowEstimate,
    storageTableBytes: report.summary.storageTableBytes,
    storageIndexBytes: report.summary.storageIndexBytes,
    storageTotalBytes: report.summary.storageTotalBytes,
    storageDatabaseStatus: report.summary.storageDatabaseStatus,
    storageMetric: report.summary.storageMetric,
    storageDatabaseBytes: report.summary.storageDatabaseBytes,
    storageUserRelationBytes: report.summary.storageUserRelationBytes,
    storageDatabaseOverheadBytes: report.summary.storageDatabaseOverheadBytes,
    storageUserRelationCoverageRatio: report.summary.storageUserRelationCoverageRatio,
    storageUserRelations: report.summary.storageUserRelations,
    storageCapturedRelations: report.summary.storageCapturedRelations,
    storageCapturedRelationBytes: report.summary.storageCapturedRelationBytes,
    storageUncapturedUserRelationBytes: report.summary.storageUncapturedUserRelationBytes,
    storageRelationsTruncated: report.summary.storageRelationsTruncated,
    storageTempFiles: report.summary.storageTempFiles,
    storageTempBytes: report.summary.storageTempBytes,
    storageTempIoStatus: report.summary.storageTempIoStatus,
    storageTempIoReasons: report.summary.storageTempIoReasons,
    storageTempWorkMemBytes: report.summary.storageTempWorkMemBytes,
    storageTempFileLimitBytes: report.summary.storageTempFileLimitBytes,
    storageTempLogFilesBytes: report.summary.storageTempLogFilesBytes,
    storageTempStatementStatsStartedAt: report.summary.storageTempStatementStatsStartedAt,
    storageTempStatementWrittenBytesPerHour: report.summary.storageTempStatementWrittenBytesPerHour,
    storageTempDatabaseWrittenBytesPerHour: report.summary.storageTempDatabaseWrittenBytesPerHour,
    storageTempStatementAttributionAvailable: report.summary.storageTempStatementAttributionAvailable,
    storageTempStatementAttributionWindowSkewMs: report.summary.storageTempStatementAttributionWindowSkewMs,
    storageTempStatementAttributionReason: report.summary.storageTempStatementAttributionReason,
    storageTempStatementAttributedRatio: report.summary.storageTempStatementAttributedRatio,
    storageTempIoTopRelation: report.summary.storageTempIoTopRelation,
    storageWalStatus: report.summary.storageWalStatus,
    storageDurabilityStatus: report.summary.storageDurabilityStatus,
    storageFsync: report.summary.storageFsync,
    storageFullPageWrites: report.summary.storageFullPageWrites,
    storageSynchronousCommit: report.summary.storageSynchronousCommit,
    storageDataChecksums: report.summary.storageDataChecksums,
    storageWalLevel: report.summary.storageWalLevel,
    storagePitrCapable: report.summary.storagePitrCapable,
    storageWalConfigurationStatus: report.summary.storageWalConfigurationStatus,
    storageMaxSlotWalRetentionUnlimited: report.summary.storageMaxSlotWalRetentionUnlimited,
    storageWalDirectoryStatus: report.summary.storageWalDirectoryStatus,
    storageWalDirectoryAvailable: report.summary.storageWalDirectoryAvailable,
    storageWalDirectoryBytes: report.summary.storageWalDirectoryBytes,
    storageReplicationSlots: report.summary.storageReplicationSlots,
    storageReplicationSlotRetainedBytes: report.summary.storageReplicationSlotRetainedBytes,
    storageWalArchiverStatus: report.summary.storageWalArchiverStatus,
    storageWalArchiverUnresolvedFailure: report.summary.storageWalArchiverUnresolvedFailure,
    storageClusterTablespaceBytes: report.summary.storageClusterTablespaceBytes,
    storageTablespaceFreeBytesAvailable: report.summary.storageTablespaceFreeBytesAvailable,
    storageHostStatus: report.summary.storageHostStatus,
    storageClockStatus: report.summary.storageClockStatus,
    storageClockAvailable: report.summary.storageClockAvailable,
    storageServerClockDriftMs: report.summary.storageServerClockDriftMs,
    storageServerClockAbsoluteDriftMs: report.summary.storageServerClockAbsoluteDriftMs,
    storageHostDiskStatus: report.summary.storageHostDiskStatus,
    storageHostDiskEvidenceSkipped: report.summary.storageHostDiskEvidenceSkipped,
    storageHostDiskAvailable: report.summary.storageHostDiskAvailable,
    storageHostDiskSource: report.summary.storageHostDiskSource,
    storageHostDiskTotalBytes: report.summary.storageHostDiskTotalBytes,
    storageHostDiskAvailableBytes: report.summary.storageHostDiskAvailableBytes,
    storageHostDiskAvailableRatio: report.summary.storageHostDiskAvailableRatio,
    storageHostInodeAvailableRatio: report.summary.storageHostInodeAvailableRatio,
    storageHostBackingDiskStatus: report.summary.storageHostBackingDiskStatus,
    storageHostBackingDiskAvailable: report.summary.storageHostBackingDiskAvailable,
    storageHostBackingDiskSource: report.summary.storageHostBackingDiskSource,
    storageHostBackingDiskTotalBytes: report.summary.storageHostBackingDiskTotalBytes,
    storageHostBackingDiskAvailableBytes: report.summary.storageHostBackingDiskAvailableBytes,
    storageHostBackingDiskAvailableRatio: report.summary.storageHostBackingDiskAvailableRatio,
    storageDockerStatus: report.summary.storageDockerStatus,
    storageDockerEvidenceSkipped: report.summary.storageDockerEvidenceSkipped,
    storageDockerReasons: report.summary.storageDockerReasons,
    storageDockerImageBytes: report.summary.storageDockerImageBytes,
    storageDockerReclaimableImageBytes: report.summary.storageDockerReclaimableImageBytes,
    storageDockerVolumeBytes: report.summary.storageDockerVolumeBytes,
    storageDockerReclaimableVolumeBytes: report.summary.storageDockerReclaimableVolumeBytes,
    storageDockerBuildCacheBytes: report.summary.storageDockerBuildCacheBytes,
    storageDockerReclaimableBuildCacheBytes: report.summary.storageDockerReclaimableBuildCacheBytes,
    storageDockerReclaimableBuildCacheToBackingAvailableRatio: report.summary.storageDockerReclaimableBuildCacheToBackingAvailableRatio,
    storageDockerExternalDanglingVolumeBytes: report.summary.storageDockerExternalDanglingVolumeBytes,
    storageDockerFoundryActiveVolumeCount: report.summary.storageDockerFoundryActiveVolumeCount,
    storageDockerFoundryDanglingVolumeBytes: report.summary.storageDockerFoundryDanglingVolumeBytes,
    storageIoStatus: report.summary.storageIoStatus,
    storagePgStatIoAvailable: report.summary.storagePgStatIoAvailable,
    storageIoTimingAvailable: report.summary.storageIoTimingAvailable,
    storageIoStatsReset: report.summary.storageIoStatsReset,
    storageIoReads: report.summary.storageIoReads,
    storageIoReadBytes: report.summary.storageIoReadBytes,
    storageIoReadTimeMs: report.summary.storageIoReadTimeMs,
    storageIoAverageReadMs: report.summary.storageIoAverageReadMs,
    storageIoWrites: report.summary.storageIoWrites,
    storageIoWriteBytes: report.summary.storageIoWriteBytes,
    storageIoWriteTimeMs: report.summary.storageIoWriteTimeMs,
    storageIoAverageWriteMs: report.summary.storageIoAverageWriteMs,
    storageIoFsyncs: report.summary.storageIoFsyncs,
    storageIoFsyncTimeMs: report.summary.storageIoFsyncTimeMs,
    storageIoAverageFsyncMs: report.summary.storageIoAverageFsyncMs,
    storageTrendStatus: report.summary.storageTrendStatus,
    storageTrendFutureSamplesExcluded: report.summary.storageTrendFutureSamplesExcluded,
    storageTrendFutureSkewMs: report.summary.storageTrendFutureSkewMs,
    storageTrendClockSkewCompliant: report.summary.storageTrendClockSkewCompliant,
    storageTrendSamples: report.summary.storageTrendSamples,
    storageTrendEpochSamples: report.summary.storageTrendEpochSamples,
    storageTrendReclaimEvents: report.summary.storageTrendReclaimEvents,
    storageGrowthBytesPerDay: report.summary.storageGrowthBytesPerDay,
    storageTempTrendStatus: report.summary.storageTempTrendStatus,
    storageTempBytesPerDay: report.summary.storageTempBytesPerDay,
    storageIoTrendStatus: report.summary.storageIoTrendStatus,
    storageIoReadIops: report.summary.storageIoReadIops,
    storageIoReadBytesPerSecond: report.summary.storageIoReadBytesPerSecond,
    storageIoIntervalAverageReadMs: report.summary.storageIoIntervalAverageReadMs,
    storageIoWriteIops: report.summary.storageIoWriteIops,
    storageIoWriteBytesPerSecond: report.summary.storageIoWriteBytesPerSecond,
    storageIoIntervalAverageWriteMs: report.summary.storageIoIntervalAverageWriteMs,
    storageIoFsyncsPerSecond: report.summary.storageIoFsyncsPerSecond,
    storageIoIntervalAverageFsyncMs: report.summary.storageIoIntervalAverageFsyncMs,
    storageDockerPressureStatus: report.summary.storageDockerPressureStatus,
    storageDockerExternalDanglingTrendStatus: report.summary.storageDockerExternalDanglingTrendStatus,
    storageDockerExternalDanglingMovement: report.summary.storageDockerExternalDanglingMovement,
    storageDockerExternalDanglingTrendSamples: report.summary.storageDockerExternalDanglingTrendSamples,
    storageDockerExternalDanglingGrowthBytesPerDay: report.summary.storageDockerExternalDanglingGrowthBytesPerDay,
    storageDockerExternalDanglingReclaimEvents: report.summary.storageDockerExternalDanglingReclaimEvents,
    storageDockerReclaimableVolumeTrendStatus: report.summary.storageDockerReclaimableVolumeTrendStatus,
    storageDockerReclaimableVolumeMovement: report.summary.storageDockerReclaimableVolumeMovement,
    storageDockerReclaimableVolumeTrendSamples: report.summary.storageDockerReclaimableVolumeTrendSamples,
    storageDockerReclaimableVolumeGrowthBytesPerDay: report.summary.storageDockerReclaimableVolumeGrowthBytesPerDay,
    storageDockerReclaimableVolumeReclaimEvents: report.summary.storageDockerReclaimableVolumeReclaimEvents,
    storageHostDiskTrendStatus: report.summary.storageHostDiskTrendStatus,
    storageHostDiskConsumptionBytesPerDay: report.summary.storageHostDiskConsumptionBytesPerDay,
    storageHostDiskDaysToWarning: report.summary.storageHostDiskDaysToWarning,
    storageHostDiskDaysToCritical: report.summary.storageHostDiskDaysToCritical,
    storageHostBackingDiskTrendStatus: report.summary.storageHostBackingDiskTrendStatus,
    storageHostBackingDiskConsumptionBytesPerDay: report.summary.storageHostBackingDiskConsumptionBytesPerDay,
    storageHostBackingDiskDaysToWarning: report.summary.storageHostBackingDiskDaysToWarning,
    storageHostBackingDiskDaysToCritical: report.summary.storageHostBackingDiskDaysToCritical,
    productionReviewStatus: report.summary.productionReviewStatus,
    productionReviewCheckedQueries: report.summary.productionReviewCheckedQueries,
    productionReviewProductionSizedQueries: report.summary.productionReviewProductionSizedQueries,
    productionReviewAttentionQueries: report.summary.productionReviewAttentionQueries,
    productionReviewCriticalQueries: report.summary.productionReviewCriticalQueries,
    productionReviewPlanAttentionQueries: report.summary.productionReviewPlanAttentionQueries,
    productionReviewMissingExpectedIndexes: report.summary.productionReviewMissingExpectedIndexes,
    productionReviewUnusedExpectedIndexesOnProductionTables: report.summary.productionReviewUnusedExpectedIndexesOnProductionTables,
    productionReviewStaleProductionTableStatistics: report.summary.productionReviewStaleProductionTableStatistics,
    productionReviewSequentialScanPressureTables: report.summary.productionReviewSequentialScanPressureTables,
    retentionMaintenanceStatus: report.summary.retentionMaintenanceStatus,
    retentionMaintenanceMode: report.summary.retentionMaintenanceMode,
    retentionEligibleFamilies: report.summary.retentionEligibleFamilies,
    retentionEstimatedTargetRows: report.summary.retentionEstimatedTargetRows,
    retentionEstimatedSkippedRows: report.summary.retentionEstimatedSkippedRows,
    retentionDeletedRows: report.summary.retentionDeletedRows,
    partitionMaintenanceStatus: report.summary.partitionMaintenanceStatus,
    partitionParentRebuildFamilies: report.summary.partitionParentRebuildFamilies,
    partitionDeferredParentRebuildFamilies: report.summary.partitionDeferredParentRebuildFamilies,
    partitionChildPartitions: report.summary.partitionChildPartitions,
    partitionStatements: report.summary.partitionStatements,
    partitionExecutedStatements: report.summary.partitionExecutedStatements,
    reportPath: report.artifacts?.reportPath
  };
}

export async function pruneScaleSnapshotArtifacts(outputDir, checkedAt, options = {}) {
  const resolvedOutputDir = resolve(outputDir);
  const reportRetention = Math.max(1, Math.floor(options.reportRetention ?? defaultScaleSnapshotOptions.reportRetention));
  const reportNames = (await readdir(resolvedOutputDir))
    .filter((name) => /^\d{4}-\d{2}-\d{2}T.+-scale-snapshot\.json$/u.test(name))
    .sort();
  const removedReports = [];
  for (const name of reportNames.slice(0, Math.max(0, reportNames.length - reportRetention))) {
    await rm(join(resolvedOutputDir, name), { force: true });
    removedReports.push(name);
  }

  const indexPath = join(resolvedOutputDir, "index.jsonl");
  const indexSegmentMaxBytes = Math.max(1, Math.floor(options.indexSegmentMaxBytes ?? defaultScaleSnapshotOptions.indexSegmentMaxBytes));
  let rotatedIndex;
  try {
    const indexStat = await stat(indexPath);
    if (indexStat.size > indexSegmentMaxBytes) {
      rotatedIndex = `index-${safeTimestamp(checkedAt)}.jsonl`;
      await rename(indexPath, join(resolvedOutputDir, rotatedIndex));
      try {
        await writeFile(indexPath, "", { encoding: "utf8", flag: "wx" });
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
      }
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const indexSegmentRetention = Math.max(1, Math.floor(options.indexSegmentRetention ?? defaultScaleSnapshotOptions.indexSegmentRetention));
  const segmentNames = (await readdir(resolvedOutputDir))
    .filter((name) => /^index-\d{4}-\d{2}-\d{2}T.+\.jsonl$/u.test(name))
    .sort();
  const removedIndexSegments = [];
  for (const name of segmentNames.slice(0, Math.max(0, segmentNames.length - indexSegmentRetention))) {
    await rm(join(resolvedOutputDir, name), { force: true });
    removedIndexSegments.push(name);
  }
  return { removedReports, rotatedIndex, removedIndexSegments };
}

export async function writeScaleSnapshotArtifacts(report, options = {}) {
  const paths = scaleSnapshotArtifactPaths(options.outputDir ?? defaultScaleSnapshotOptions.outputDir, report.checkedAt);
  await mkdir(paths.outputDir, { recursive: true });
  const reportWithArtifacts = {
    ...report,
    artifacts: paths
  };
  await writeFile(paths.reportPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await writeFile(paths.latestPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await appendFile(paths.indexPath, `${JSON.stringify(indexRowForReport(reportWithArtifacts))}\n`, "utf8");
  await pruneScaleSnapshotArtifacts(paths.outputDir, report.checkedAt, {
    reportRetention: options.reportRetention ?? defaultScaleSnapshotOptions.reportRetention,
    indexSegmentMaxBytes: options.indexSegmentMaxBytes ?? defaultScaleSnapshotOptions.indexSegmentMaxBytes,
    indexSegmentRetention: options.indexSegmentRetention ?? defaultScaleSnapshotOptions.indexSegmentRetention
  });
  return reportWithArtifacts;
}

export async function runScaleSnapshot(options = {}) {
  const resolvedOptions = {
    ...parseScaleSnapshotArgs([]),
    ...options,
    outputDir: options.outputDir ?? defaultScaleSnapshotOptions.outputDir,
    writeArtifacts: options.writeArtifacts !== false
  };
  const checkedAt = resolvedOptions.checkedAt ?? new Date().toISOString();
  const commands = buildScaleSnapshotCommandPlan(resolvedOptions);
  const results = [];
  const commandRunner = resolvedOptions.commandRunner ?? runBoundedSnapshotCommand;
  for (const command of commands) {
    if (command.internal) continue;
    const rawResult = await commandRunner(command.command, command.args, {
      cwd: process.cwd(),
      timeoutMs: resolvedOptions.commandTimeoutMs,
      maxOutputBytes: resolvedOptions.commandMaxOutputBytes
    });
    results.push(compactCommandResult(command, rawResult));
  }
  const storageTrendCommand = commands.find((command) => command.id === "storage-trend");
  if (storageTrendCommand) {
    try {
      const historical = await readStorageTrendSamples({
        snapshotDirs: [resolvedOptions.outputDir]
      });
      const current = storageTrendSampleFromScaleSnapshot({ checkedAt, results });
      const trend = analyzeStorageTrend(
        [...historical.samples, ...(current ? [current] : [])],
        {
          now: checkedAt,
          includeDockerEvidence: !resolvedOptions.skipDocker,
          includeDiskEvidence: !resolvedOptions.skipDocker
        }
      );
      results.push({
        id: storageTrendCommand.id,
        description: storageTrendCommand.description,
        command: storageTrendCommand.command,
        args: storageTrendCommand.args,
        exitCode: 0,
        status: trend.status,
        summary: trend.summary
      });
    } catch (error) {
      results.push({
        id: storageTrendCommand.id,
        description: storageTrendCommand.description,
        command: storageTrendCommand.command,
        args: storageTrendCommand.args,
        exitCode: 1,
        status: "critical",
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  const run = { commands, results };
  const report = {
    checkedAt,
    strict: Boolean(resolvedOptions.strict),
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    commandPlan: commands,
    results,
    summary: summarizeScaleSnapshotRun(run)
  };
  if (!resolvedOptions.writeArtifacts) return report;
  return await writeScaleSnapshotArtifacts(report, {
    outputDir: resolvedOptions.outputDir,
    reportRetention: resolvedOptions.reportRetention,
    indexSegmentMaxBytes: resolvedOptions.indexSegmentMaxBytes,
    indexSegmentRetention: resolvedOptions.indexSegmentRetention
  });
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseScaleSnapshotArgs(args);
  const report = await runScaleSnapshot(options);
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.summary.status !== "ok") {
    process.exitCode = 1;
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
