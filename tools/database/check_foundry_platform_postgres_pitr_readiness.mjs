import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { readPostgresWalStorage } from "./check_foundry_platform_db_storage_wal.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

const { Pool } = pg;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_EVIDENCE_BYTES = 1024 * 1024;
const MAX_EVIDENCE_FILES = 1000;

export const defaultPitrReadinessOptions = {
  evidenceDir: "artifacts/postgres-pitr",
  schedulerStateDir: "artifacts/postgres-pitr-scheduler",
  maxBaseBackupAgeMs: 25 * HOUR_MS,
  maxSchedulerSuccessAgeMs: 12 * HOUR_MS,
  maxRecoveryDrillAgeMs: 30 * DAY_MS,
  maxWalArchiveAgeMs: 60 * 60 * 1000,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  targetRtoMinutes: 15,
  strict: false
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL point-in-time recovery readiness",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:status",
    "  npm run docker:backup:pitr:status:strict",
    "  npm run docker:backup:pitr:status -- --evidence-dir artifacts/postgres-pitr",
    "",
    "Behavior:",
    "  Opens one read-only PostgreSQL connection and inspects durability, WAL archiving, and archiver health.",
    "  Requires bounded evidence for an off-host verified base backup and a matching isolated recovery drill.",
    "  Does not enable archive_mode, write PostgreSQL configuration, take a base backup, or restore data.",
    "  A logical pg_dump backup alone never establishes PITR readiness.",
    "",
    "Exit codes:",
    "  0  Check completed; with --strict, PITR readiness is fully proven.",
    "  1  The check failed or strict PITR readiness was not met."
  ].join("\n"));
}

function numberArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function parsePitrReadinessArgs(args) {
  return {
    evidenceDir: stringArg(args, "--evidence-dir", defaultPitrReadinessOptions.evidenceDir),
    schedulerStateDir: stringArg(args, "--scheduler-state-dir", defaultPitrReadinessOptions.schedulerStateDir),
    maxBaseBackupAgeMs: numberArg(args, "--max-base-backup-age-hours", defaultPitrReadinessOptions.maxBaseBackupAgeMs / HOUR_MS, 1, 720) * HOUR_MS,
    maxSchedulerSuccessAgeMs: numberArg(args, "--max-scheduler-success-age-hours", defaultPitrReadinessOptions.maxSchedulerSuccessAgeMs / HOUR_MS, 1, 168) * HOUR_MS,
    maxRecoveryDrillAgeMs: numberArg(args, "--max-recovery-drill-age-days", defaultPitrReadinessOptions.maxRecoveryDrillAgeMs / DAY_MS, 1, 365) * DAY_MS,
    maxWalArchiveAgeMs: numberArg(args, "--max-wal-archive-age-minutes", defaultPitrReadinessOptions.maxWalArchiveAgeMs / 60_000, 5, 1440) * 60_000,
    clockSkewToleranceMs: numberArg(args, "--clock-skew-tolerance-minutes", defaultPitrReadinessOptions.clockSkewToleranceMs / 60_000, 1, 60) * 60_000,
    targetRtoMinutes: numberArg(args, "--target-rto-minutes", defaultPitrReadinessOptions.targetRtoMinutes, 1, 1440),
    strict: args.includes("--strict")
  };
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function readBoundedJson(path) {
  const metadata = await stat(path);
  if (!metadata.isFile() || metadata.size <= 0 || metadata.size > MAX_EVIDENCE_BYTES) {
    throw new Error(`PITR evidence must be between 1 and ${MAX_EVIDENCE_BYTES} bytes`);
  }
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/u, ""));
}

function validSha(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/iu.test(value) ? value.toUpperCase() : undefined;
}

function normalizeBaseBackupEvidence(evidence, path) {
  const completedAtMs = Date.parse(evidence?.completedAt ?? "");
  const backupIdentitySha256 = validSha(evidence?.backupIdentitySha256 ?? evidence?.backupSha256);
  const backupType = evidence?.backupType ?? "full";
  if (evidence?.kind !== "platform_postgres_pitr_base_backup_evidence" || evidence.version !== 1
    || evidence.status !== "ok" || !new Set(["pg_basebackup", "pgbackrest"]).has(evidence.method) || !Number.isFinite(completedAtMs)
    || evidence.manifestVerified !== true || evidence.offHostVerified !== true
    || evidence.repositoryVerified !== true || evidence.repositoryType !== "s3"
    || !new Set(["full", "diff", "incr"]).has(backupType)
    || !backupIdentitySha256
    || typeof evidence.startLsn !== "string" || typeof evidence.endLsn !== "string"
    || !Number.isInteger(Number(evidence.timeline)) || Number(evidence.timeline) < 1) return undefined;
  if (evidence.method === "pgbackrest" && (!evidence.backupLabel || evidence.repositoryCipher !== "aes-256-cbc")) return undefined;
  const chainFullBackupLabel = evidence.chainFullBackupLabel ?? String(evidence.backupLabel ?? "").split("_")[0];
  return { ...evidence, backupType, chainFullBackupLabel, backupIdentitySha256, completedAtMs, path };
}

function normalizeRecoveryDrillEvidence(evidence, path) {
  const completedAtMs = Date.parse(evidence?.completedAt ?? "");
  const targetTimeMs = Date.parse(evidence?.targetTime ?? "");
  const recoveredThroughMs = Date.parse(evidence?.recoveredThrough ?? "");
  const lastReplayedTransactionAtMs = Date.parse(evidence?.lastReplayedTransactionAt ?? "");
  const beforeMarkerAtMs = Date.parse(evidence?.sourceProbe?.beforeMarkerAt ?? "");
  const afterMarkerAtMs = Date.parse(evidence?.sourceProbe?.afterMarkerAt ?? "");
  const reconciliation = Array.isArray(evidence?.reconciliation) ? evidence.reconciliation : [];
  if (evidence?.kind !== "platform_postgres_pitr_recovery_drill_evidence" || evidence.version !== 1
    || evidence.status !== "ok" || evidence.method !== "pgbackrest" || !Number.isFinite(completedAtMs) || !Number.isFinite(targetTimeMs)
    || !Number.isFinite(recoveredThroughMs) || recoveredThroughMs < targetTimeMs
    || !Number.isFinite(lastReplayedTransactionAtMs) || lastReplayedTransactionAtMs > targetTimeMs
    || !Number.isFinite(beforeMarkerAtMs) || !Number.isFinite(afterMarkerAtMs)
    || beforeMarkerAtMs > targetTimeMs || targetTimeMs >= afterMarkerAtMs || evidence.sourceProbe?.cleaned !== true
    || !validSha(evidence.baseBackupIdentitySha256 ?? evidence.baseBackupSha256) || !Number.isFinite(Number(evidence.durationSeconds))
    || typeof evidence.baseBackupLabel !== "string" || !evidence.baseBackupLabel
    || !/^\d{10,30}$/u.test(String(evidence.databaseSystemId ?? ""))
    || evidence.isolation !== true || evidence.networkMode !== "dedicated-egress-only" || Number(evidence.publishedPorts) !== 0
    || evidence.storage !== "ephemeral-volume" || evidence.cleanupVerified !== true
    || reconciliation.length === 0 || reconciliation.some((item) => item?.matched !== true)) return undefined;
  return { ...evidence, baseBackupIdentitySha256: validSha(evidence.baseBackupIdentitySha256 ?? evidence.baseBackupSha256), completedAtMs, targetTimeMs, recoveredThroughMs, lastReplayedTransactionAtMs, path };
}

function normalizeSchedulerSuccess(evidence, path) {
  const completedAtMs = Date.parse(evidence?.completedAt ?? "");
  if (evidence?.kind !== "platform_postgres_pitr_scheduled_backup_run" || evidence.version !== 1 || evidence.outcome !== "succeeded"
    || !Number.isFinite(completedAtMs) || !new Set(["full", "diff", "incr"]).has(evidence.selectedType)
    || typeof evidence.backupLabel !== "string" || !evidence.backupLabel) return undefined;
  return { ...evidence, completedAtMs, path };
}

export async function readPitrEvidence(root, evidenceDir, schedulerStateDir = defaultPitrReadinessOptions.schedulerStateDir) {
  const directory = resolve(root, evidenceDir);
  if (!inside(root, directory)) throw new Error("PITR evidence directory must resolve below the repository root");
  const schedulerDirectory = resolve(root, schedulerStateDir);
  if (!inside(root, schedulerDirectory)) throw new Error("PITR scheduler state directory must resolve below the repository root");
  let scheduler;
  try {
    const path = join(schedulerDirectory, "latest-success.json");
    scheduler = normalizeSchedulerSuccess(await readBoundedJson(path), path);
  } catch (error) { if (error?.code !== "ENOENT") throw error; }
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error?.code === "ENOENT") return { directory, schedulerDirectory, scheduler, baseBackups: [], recoveryDrills: [] }; throw error; }
  if (entries.length > MAX_EVIDENCE_FILES) throw new Error(`PITR evidence directory exceeds ${MAX_EVIDENCE_FILES} entries`);
  const baseBackups = [];
  const recoveryDrills = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^(?:base-backup|recovery-drill)-.*\.json$/u.test(entry.name)) continue;
    try {
      const path = join(directory, entry.name);
      const evidence = await readBoundedJson(path);
      const normalized = entry.name.startsWith("base-backup-")
        ? normalizeBaseBackupEvidence(evidence, path)
        : normalizeRecoveryDrillEvidence(evidence, path);
      if (normalized) (entry.name.startsWith("base-backup-") ? baseBackups : recoveryDrills).push(normalized);
    } catch { /* invalid evidence cannot establish readiness */ }
  }
  baseBackups.sort((left, right) => right.completedAtMs - left.completedAtMs);
  recoveryDrills.sort((left, right) => right.completedAtMs - left.completedAtMs);
  return { directory, schedulerDirectory, scheduler, baseBackups, recoveryDrills };
}

function finding(severity, code, message) {
  return { severity, code, message };
}

export function evaluatePitrReadiness(wal, evidence, options = {}, nowValue = new Date()) {
  const resolvedOptions = { ...defaultPitrReadinessOptions, ...options };
  const nowMs = nowValue instanceof Date ? nowValue.getTime() : Date.parse(nowValue);
  const findings = [];
  const durability = wal?.durability ?? {};
  const archiver = wal?.archiver ?? {};
  if (!wal?.settings?.available) findings.push(finding("critical", "pitr_wal_settings_unavailable", "PostgreSQL WAL settings are unavailable"));
  for (const reason of durability.reasons ?? []) {
    findings.push(finding(reason.startsWith("critical_") ? "critical" : "attention", `pitr_${reason}`, `PostgreSQL durability gate reported ${reason}`));
  }
  if (!durability.archiveEnabled) findings.push(finding("attention", "pitr_archive_mode_disabled", "archive_mode is not enabled"));
  if (!durability.archiveTargetConfigured) findings.push(finding("attention", "pitr_archive_target_missing", "archive_command or archive_library is not configured"));
  if (durability.walLevel === "minimal" || !durability.walLevel) findings.push(finding("critical", "pitr_wal_level_insufficient", "wal_level must support recovery"));
  if (archiver.status === "critical" || archiver.unresolvedFailure) findings.push(finding("critical", "pitr_archiver_failure", "the latest WAL archive attempt has an unresolved failure"));
  if (!archiver.available && durability.archiveEnabled) findings.push(finding("critical", "pitr_archiver_status_unavailable", "WAL archiver status is unavailable"));
  const lastArchivedAtMs = Date.parse(archiver.lastArchivedAt ?? "");
  const walArchiveAge = Number.isFinite(lastArchivedAtMs)
    ? normalizeEvidenceAge(lastArchivedAtMs, nowMs, resolvedOptions)
    : undefined;
  const walArchiveAgeMs = walArchiveAge?.ageMs;
  if (durability.archiveEnabled && (!Number.isFinite(lastArchivedAtMs) || Number(archiver.archivedCount ?? 0) < 1)) {
    findings.push(finding("attention", "pitr_wal_archive_unproven", "no successful WAL archive is currently proven"));
  } else if (Number.isFinite(walArchiveAgeMs) && walArchiveAgeMs > resolvedOptions.maxWalArchiveAgeMs) {
    findings.push(finding("attention", "pitr_wal_archive_stale", "the latest successful WAL archive is stale"));
  }

  const baseBackup = evidence?.baseBackups?.[0];
  const baseBackupAge = baseBackup ? normalizeEvidenceAge(baseBackup.completedAtMs, nowMs, resolvedOptions) : undefined;
  const baseBackupAgeMs = baseBackupAge?.ageMs;
  if (!baseBackup) findings.push(finding("attention", "pitr_base_backup_missing", "no verified off-host pg_basebackup evidence is available"));
  else if (baseBackupAgeMs > resolvedOptions.maxBaseBackupAgeMs) findings.push(finding("attention", "pitr_base_backup_stale", "latest verified off-host base backup is stale"));

  const scheduler = evidence?.scheduler;
  const schedulerSuccessAge = scheduler ? normalizeEvidenceAge(scheduler.completedAtMs, nowMs, resolvedOptions) : undefined;
  const schedulerSuccessAgeMs = schedulerSuccessAge?.ageMs;
  if (!scheduler) findings.push(finding("attention", "pitr_backup_scheduler_unproven", "no successful scheduled physical backup cycle is proven"));
  else if (schedulerSuccessAgeMs > resolvedOptions.maxSchedulerSuccessAgeMs) {
    findings.push(finding("attention", "pitr_backup_scheduler_stale", "latest successful scheduled physical backup cycle is stale"));
  }

  const eligibleDrillBackups = baseBackup
    ? evidence.baseBackups.filter((item) => (!baseBackup.databaseSystemId || String(item.databaseSystemId) === String(baseBackup.databaseSystemId))
      && (!baseBackup.sourceId || item.sourceId === baseBackup.sourceId))
    : [];
  const recoveryDrill = evidence.recoveryDrills?.find((item) => eligibleDrillBackups.some((backup) =>
    item.baseBackupIdentitySha256 === backup.backupIdentitySha256
      && (!backup.backupLabel || item.baseBackupLabel === backup.backupLabel)
      && (!backup.databaseSystemId || String(item.databaseSystemId) === String(backup.databaseSystemId))));
  const recoveryDrillBackup = recoveryDrill
    ? eligibleDrillBackups.find((backup) => backup.backupIdentitySha256 === recoveryDrill.baseBackupIdentitySha256)
    : undefined;
  const recoveryDrillAge = recoveryDrill ? normalizeEvidenceAge(recoveryDrill.completedAtMs, nowMs, resolvedOptions) : undefined;
  const recoveryDrillAgeMs = recoveryDrillAge?.ageMs;
  if (!recoveryDrill) findings.push(finding("attention", "pitr_recovery_drill_missing", "no successful recovery drill matches a retained backup in the current PostgreSQL backup chain"));
  else {
    if (recoveryDrillAgeMs > resolvedOptions.maxRecoveryDrillAgeMs) findings.push(finding("attention", "pitr_recovery_drill_stale", "latest matching recovery drill is stale"));
    if (Number(recoveryDrill.durationSeconds) > resolvedOptions.targetRtoMinutes * 60) findings.push(finding("attention", "pitr_recovery_drill_rto_exceeded", "latest matching recovery drill exceeded the target RTO"));
  }
  const clockEvidence = [
    ["wal_archive", walArchiveAge],
    ["base_backup", baseBackupAge],
    ["scheduler", schedulerSuccessAge],
    ["recovery_drill", recoveryDrillAge]
  ].filter(([, age]) => age?.valid);
  const clockSkewSources = clockEvidence
    .filter(([, age]) => !age.clockSkewCompliant)
    .map(([source]) => source);
  const clockSkewCompliant = clockSkewSources.length === 0;
  if (!clockSkewCompliant) {
    findings.push(finding("critical", "pitr_clock_skew_detected", `PITR evidence is too far in the future: ${clockSkewSources.join(", ")}`));
  }
  const pitrReady = findings.length === 0;
  return {
    status: pitrReady ? "ok" : findings.some((item) => item.severity === "critical") ? "critical" : "attention",
    summary: {
      pitrReady,
      archiveEnabled: Boolean(durability.archiveEnabled),
      archiveTargetConfigured: Boolean(durability.archiveTargetConfigured),
      walLevel: durability.walLevel,
      archivedCount: Number(archiver.archivedCount ?? 0),
      lastArchivedAt: archiver.lastArchivedAt,
      walArchiveAgeMs,
      walArchiveFutureSkewMs: walArchiveAge?.futureSkewMs,
      baseBackupPresent: Boolean(baseBackup),
      baseBackupCompletedAt: baseBackup?.completedAt,
      baseBackupAgeMs,
      baseBackupFutureSkewMs: baseBackupAge?.futureSkewMs,
      baseBackupOffHostVerified: Boolean(baseBackup?.offHostVerified),
      schedulerSuccessPresent: Boolean(scheduler),
      schedulerSuccessCompletedAt: scheduler?.completedAt,
      schedulerSuccessAgeMs,
      schedulerSuccessFutureSkewMs: schedulerSuccessAge?.futureSkewMs,
      recoveryDrillPresent: Boolean(recoveryDrill),
      recoveryDrillBackupLabel: recoveryDrillBackup?.backupLabel,
      recoveryDrillCompletedAt: recoveryDrill?.completedAt,
      recoveryDrillAgeMs,
      recoveryDrillFutureSkewMs: recoveryDrillAge?.futureSkewMs,
      clockSkewToleranceMs: resolvedOptions.clockSkewToleranceMs,
      clockSkewCompliant,
      clockSkewSources,
      recoveryDrillDurationSeconds: recoveryDrill?.durationSeconds,
      targetRtoMinutes: resolvedOptions.targetRtoMinutes,
      findings
    },
    baseBackup,
    recoveryDrill,
    scheduler
  };
}

export async function checkPitrReadiness(client, options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const now = dependencies.now?.() ?? new Date();
  const wal = await (dependencies.readWal ?? readPostgresWalStorage)(client, { requireWalDirectory: true });
  const evidence = await (dependencies.readEvidence ?? readPitrEvidence)(root, options.evidenceDir ?? defaultPitrReadinessOptions.evidenceDir,
    options.schedulerStateDir ?? defaultPitrReadinessOptions.schedulerStateDir);
  return {
    checkedAt: new Date(now instanceof Date ? now.getTime() : Date.parse(now)).toISOString(),
    evidenceDirectory: evidence.directory,
    ...evaluatePitrReadiness(wal, evidence, options, now)
  };
}

async function loadDotEnv(path) {
  try {
    for (const line of (await readFile(path, "utf8")).split(/\r?\n/u)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/u);
      if (!match || process.env[match[1]] !== undefined) continue;
      process.env[match[1]] = match[2].replace(/^['"]|['"]$/gu, "");
    }
  } catch (error) { if (error?.code !== "ENOENT") throw error; }
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const options = parsePitrReadinessArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const target = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!target) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const pool = new Pool({ connectionString: target.connectionString, max: 1, application_name: "foundry-pitr-readiness" });
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const report = await checkPitrReadiness(client, options, { root });
    await client.query("commit");
    transactionStarted = false;
    console.log(JSON.stringify({ databaseSource: target.source, ...report }, null, 2));
    if (options.strict && !report.summary.pitrReady) process.exitCode = 1;
  } finally {
    if (transactionStarted) await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
