import { spawn } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { summarizeBackupDurationTrend } from "./check_foundry_platform_postgres_backup_scheduler_trend.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

const HOUR_MS = 60 * 60 * 1000;

export const defaultBackupSchedulerHealthOptions = {
  stateDir: "artifacts/db-backup-scheduler",
  taskName: "FoundryPlatform-PostgresBackupCycle",
  expectedIntervalHours: 12,
  warningAgeMs: 18 * HOUR_MS,
  criticalAgeMs: 25 * HOUR_MS,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  staleLockMs: 2 * HOUR_MS,
  recentRunLimit: 8,
  restoreWarningMs: 10 * 60 * 1000,
  restoreCriticalMs: 15 * 60 * 1000,
  scheduleWarningRatio: 0.5,
  scheduleCriticalRatio: 0.8,
  maxStatusBytes: 1024 * 1024,
  requireTask: process.platform === "win32",
  strict: false
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL backup scheduler health",
    "",
    "Usage:",
    "  npm run docker:backup:scheduler:status:strict",
    "  npm run docker:backup:scheduler:health -- --no-task",
    "",
    "Behavior:",
    "  Reads bounded scheduler evidence and never connects to or mutates PostgreSQL.",
    "  Verifies latest cycle steps, evidence paths, freshness, duration budgets, overlap locks, and Windows task drift.",
    "",
    "Exit codes:",
    "  0  Check completed; with --strict, status is ok.",
    "  1  The check failed, or --strict found attention/critical evidence."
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

export function parseBackupSchedulerHealthArgs(args) {
  return {
    stateDir: stringArg(args, "--state-dir", defaultBackupSchedulerHealthOptions.stateDir),
    taskName: stringArg(args, "--task-name", defaultBackupSchedulerHealthOptions.taskName),
    expectedIntervalHours: numberArg(args, "--expected-interval-hours", defaultBackupSchedulerHealthOptions.expectedIntervalHours, 1, 168),
    warningAgeMs: numberArg(args, "--warning-age-hours", defaultBackupSchedulerHealthOptions.warningAgeMs / HOUR_MS, 1, 720) * HOUR_MS,
    criticalAgeMs: numberArg(args, "--critical-age-hours", defaultBackupSchedulerHealthOptions.criticalAgeMs / HOUR_MS, 2, 1440) * HOUR_MS,
    clockSkewToleranceMs: numberArg(args, "--clock-skew-tolerance-minutes", defaultBackupSchedulerHealthOptions.clockSkewToleranceMs / 60_000, 1, 60) * 60_000,
    staleLockMs: numberArg(args, "--stale-lock-hours", defaultBackupSchedulerHealthOptions.staleLockMs / HOUR_MS, 1, 24) * HOUR_MS,
    recentRunLimit: Math.floor(numberArg(args, "--recent-run-limit", defaultBackupSchedulerHealthOptions.recentRunLimit, 1, 100)),
    restoreWarningMs: numberArg(args, "--restore-warning-minutes", defaultBackupSchedulerHealthOptions.restoreWarningMs / 60_000, 1, 120) * 60_000,
    restoreCriticalMs: numberArg(args, "--restore-critical-minutes", defaultBackupSchedulerHealthOptions.restoreCriticalMs / 60_000, 2, 180) * 60_000,
    scheduleWarningRatio: numberArg(args, "--schedule-warning-ratio", defaultBackupSchedulerHealthOptions.scheduleWarningRatio, 0.1, 0.9),
    scheduleCriticalRatio: numberArg(args, "--schedule-critical-ratio", defaultBackupSchedulerHealthOptions.scheduleCriticalRatio, 0.2, 1),
    maxStatusBytes: Math.floor(numberArg(args, "--max-status-bytes", defaultBackupSchedulerHealthOptions.maxStatusBytes, 1024, 16 * 1024 * 1024)),
    requireTask: args.includes("--require-task") || (defaultBackupSchedulerHealthOptions.requireTask && !args.includes("--no-task")),
    strict: args.includes("--strict")
  };
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function readBoundedJson(path, maximumBytes) {
  const metadata = await stat(path);
  if (metadata.size > maximumBytes) throw new Error(`JSON evidence exceeds ${maximumBytes} bytes`);
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/u, ""));
}

function finding(severity, code, message) {
  return { severity, code, message };
}

function parseTaskJson(stdout) {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("backup scheduled task status did not return JSON");
  return JSON.parse(stdout.slice(start, end + 1));
}

export async function readWindowsBackupTaskStatus(root, taskName) {
  if (process.platform !== "win32") return { available: false, reason: "unsupported_platform" };
  const script = join(root, "tools", "database", "manage_foundry_platform_postgres_backup_task.ps1");
  return await new Promise((resolvePromise, reject) => {
    const child = spawn("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", script, "-Action", "Status", "-TaskName", taskName
    ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (exitCode) => {
      if (exitCode !== 0) reject(new Error(stderr.trim() || `backup task status exited ${exitCode}`));
      else resolvePromise({ available: true, ...parseTaskJson(stdout) });
    });
  });
}

async function recentRuns(stateDir, limit, maxBytes) {
  let names;
  try {
    names = (await readdir(join(stateDir, "runs"))).filter((name) => name.endsWith(".json")).sort().reverse().slice(0, limit);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  const runs = [];
  for (const name of names) {
    try {
      runs.push(await readBoundedJson(join(stateDir, "runs", name), maxBytes));
    } catch (error) {
      runs.push({ status: "critical", outcome: "malformed", error: error instanceof Error ? error.message : String(error) });
    }
  }
  return runs;
}

function taskFindings(task, root, options) {
  const findings = [];
  if (!task?.available) return [finding("critical", "backup_scheduler_task_status_unavailable", "Windows backup task status is unavailable")];
  if (!task.installed) return [finding("critical", "backup_scheduler_task_missing", "scheduled backup task is not installed")];
  if (!task.enabled || task.state === "Disabled") findings.push(finding("critical", "backup_scheduler_task_disabled", "scheduled backup task is disabled"));
  if (!["Ready", "Running"].includes(task.state)) findings.push(finding("attention", "backup_scheduler_task_state_unexpected", `scheduled backup task state is ${task.state}`));
  const runningResult = task.state === "Running" && Number(task.lastTaskResult) === 267009;
  if (Number(task.lastTaskResult) !== 0 && !runningResult) findings.push(finding("critical", "backup_scheduler_task_last_run_failed", `scheduled backup task result is ${task.lastTaskResult}`));
  if (task.repetitionInterval !== `PT${options.expectedIntervalHours}H`) findings.push(finding("attention", "backup_scheduler_task_interval_drift", `scheduled backup interval is ${task.repetitionInterval}`));
  if (task.multipleInstances !== "IgnoreNew") findings.push(finding("critical", "backup_scheduler_task_overlap_policy_drift", "scheduled backup task no longer ignores overlapping starts"));
  if (Number(task.restartCount) < 1 || !task.restartInterval) findings.push(finding("attention", "backup_scheduler_task_retry_policy_missing", "scheduled backup task retry policy is missing"));
  if (!task.workingDirectory || resolve(task.workingDirectory) !== root) findings.push(finding("critical", "backup_scheduler_task_working_directory_drift", "scheduled backup task working directory changed"));
  const executable = basename(String(task.executable ?? "")).toLowerCase();
  const argumentsText = String(task.arguments ?? "");
  if (executable !== "powershell.exe"
    || !argumentsText.includes("run_foundry_platform_postgres_backup_task.ps1")
    || !argumentsText.includes("-NoProfile")
    || !argumentsText.includes("-NonInteractive")) {
    findings.push(finding("critical", "backup_scheduler_task_action_drift", "scheduled backup task action changed"));
  }
  return findings;
}

async function evidencePathFindings(latest, root) {
  const findings = [];
  const fields = [
    ["backupPath", "backup_scheduler_backup_evidence"],
    ["restoreEvidencePath", "backup_scheduler_restore_evidence"],
    ["retentionReportPath", "backup_scheduler_retention_evidence"]
  ];
  if (latest?.offHostReplica?.configured) fields.push(["replicaEvidencePath", "backup_scheduler_replica_evidence"]);
  for (const [field, code] of fields) {
    if (!latest?.[field]) {
      findings.push(finding("critical", `${code}_missing`, `${field} is missing from latest backup cycle`));
      continue;
    }
    const path = resolve(latest[field]);
    if (!insideRoot(root, path)) {
      findings.push(finding("critical", `${code}_path_escape`, `${field} escapes the repository`));
      continue;
    }
    try { await stat(path); } catch (error) {
      findings.push(finding("critical", `${code}_file_missing`, `${field} does not exist`));
    }
  }
  return findings;
}

async function retentionIntegrityEvidence(latest, root, maximumBytes) {
  const findings = [];
  const path = latest?.retentionReportPath ? resolve(latest.retentionReportPath) : undefined;
  if (!path || !insideRoot(root, path)) return { findings, evidence: undefined };
  let evidence;
  try {
    evidence = await readBoundedJson(path, maximumBytes);
  } catch (error) {
    findings.push(finding("critical", "backup_scheduler_retention_integrity_invalid", error instanceof Error ? error.message : String(error)));
    return { findings, evidence: undefined };
  }
  const integer = (value) => Number.isSafeInteger(value) && value >= 0;
  const evidenceBacked = evidence?.integrityEvidenceBackedCount;
  const checked = evidence?.integrityCheckedCount;
  const matched = evidence?.integrityMatchedCount;
  const mismatches = evidence?.integrityMismatchCount;
  const unchecked = evidence?.integrityUncheckedCount;
  const checkedBytes = evidence?.integrityCheckedBytes;
  const hashed = evidence?.integrityHashedCount;
  const hashedBytes = evidence?.integrityHashedBytes;
  const cached = evidence?.integrityCachedCount;
  const stale = evidence?.integrityStaleCount;
  const failures = Array.isArray(evidence?.integrityFailures) ? evidence.integrityFailures : undefined;
  const structurallyValid = evidence?.kind === "platform_postgres_backup_retention"
    && evidence?.applied === true
    && ["ok", "critical"].includes(evidence?.status)
    && [evidence?.inventoryCount, evidenceBacked, checked, matched, mismatches, unchecked, checkedBytes, hashed, hashedBytes, cached, stale].every(integer)
    && checked === matched + mismatches
    && checked === hashed + cached
    && evidenceBacked === checked + unchecked
    && evidenceBacked <= evidence.inventoryCount
    && hashedBytes <= checkedBytes
    && failures !== undefined
    && failures.length === mismatches;
  if (!structurallyValid) {
    findings.push(finding("critical", "backup_scheduler_retention_integrity_invalid", "retention evidence has an invalid integrity summary"));
    return { findings, evidence };
  }
  const generatedAtMs = Date.parse(evidence.generatedAt ?? "");
  const startedAtMs = Date.parse(latest.startedAt ?? "");
  const completedAtMs = Date.parse(latest.completedAt ?? "");
  if (!Number.isFinite(generatedAtMs)
    || !Number.isFinite(startedAtMs)
    || !Number.isFinite(completedAtMs)
    || generatedAtMs < startedAtMs - 5 * 60 * 1000
    || generatedAtMs > completedAtMs + 5 * 60 * 1000) {
    findings.push(finding("critical", "backup_scheduler_retention_integrity_unbound", "retention integrity evidence does not belong to the latest backup cycle"));
  }
  if (mismatches > 0) {
    findings.push(finding("critical", "backup_scheduler_backup_integrity_failed", `${mismatches} evidence-backed backup files failed SHA-256 verification`));
  }
  const expectedVerified = Number(latest?.protection?.verified);
  if (!Number.isSafeInteger(expectedVerified) || expectedVerified < 1 || matched < expectedVerified) {
    findings.push(finding("critical", "backup_scheduler_backup_integrity_coverage_insufficient", "retention integrity evidence does not cover every verified backup"));
  }
  return { findings, evidence };
}

export async function checkBackupSchedulerHealth(options = {}, dependencies = {}) {
  const resolvedOptions = { ...defaultBackupSchedulerHealthOptions, ...options };
  if (resolvedOptions.criticalAgeMs <= resolvedOptions.warningAgeMs) resolvedOptions.criticalAgeMs = resolvedOptions.warningAgeMs + HOUR_MS;
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const stateDir = resolve(root, resolvedOptions.stateDir);
  if (!insideRoot(root, stateDir)) throw new Error("stateDir must resolve below the repository root");
  const now = dependencies.now?.() ?? new Date();
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const findings = [];
  let latest;
  let retentionIntegrity;
  try {
    latest = await readBoundedJson(join(stateDir, "latest-status.json"), resolvedOptions.maxStatusBytes);
  } catch (error) {
    findings.push(finding("critical", error?.code === "ENOENT" ? "backup_scheduler_latest_missing" : "backup_scheduler_latest_invalid", error?.code === "ENOENT" ? "latest backup scheduler status is missing" : error.message));
  }

  let latestAgeMs;
  let latestFutureSkewMs;
  let clockSkewCompliant = false;
  if (latest) {
    const age = normalizeEvidenceAge(latest.completedAt, nowMs, resolvedOptions);
    if (!age.valid) findings.push(finding("critical", "backup_scheduler_completed_at_invalid", "latest completion time is invalid"));
    else {
      latestAgeMs = age.ageMs;
      latestFutureSkewMs = age.futureSkewMs;
      clockSkewCompliant = age.clockSkewCompliant;
      if (!clockSkewCompliant) {
        findings.push(finding("critical", "backup_scheduler_clock_skew_detected", "latest backup cycle completion time is too far in the future"));
      } else if (latestAgeMs > resolvedOptions.criticalAgeMs) findings.push(finding("critical", "backup_scheduler_evidence_critical_stale", "latest backup cycle exceeded the critical age"));
      else if (latestAgeMs > resolvedOptions.warningAgeMs) findings.push(finding("attention", "backup_scheduler_evidence_stale", "latest backup cycle exceeded the warning age"));
    }
    if (latest.status !== "ok" || latest.outcome !== "completed") findings.push(finding("critical", "backup_scheduler_latest_not_ok", `latest backup cycle is ${latest.status}/${latest.outcome}`));
    const steps = Array.isArray(latest.steps) ? latest.steps : [];
    const stepIds = steps.map((step) => step.id);
    const expectedSteps = latest.offHostReplica?.configured
      ? ["encrypted-backup", "isolated-restore-verification", "off-host-replica", "off-host-replica-status", "verified-retention", "strict-protection-status"]
      : ["encrypted-backup", "isolated-restore-verification", "verified-retention", "strict-protection-status"];
    if (JSON.stringify(stepIds) !== JSON.stringify(expectedSteps) || steps.some((step) => step.exitCode !== 0 || step.timedOut)) {
      findings.push(finding("critical", "backup_scheduler_step_contract_failed", "latest backup cycle did not complete every required step in order"));
    }
    if (latest.protection?.status !== "ok" || !latest.protection?.protectionReady) findings.push(finding("critical", "backup_scheduler_protection_not_ready", "latest strict backup protection status is not ready"));
    if (latest.offHostReplica?.configured && (latest.offHostReplica.status !== "ok" || !latest.offHostReplica.offHostReady || !latest.offHostReplica.remoteReceiptVerified)) {
      findings.push(finding("critical", "backup_scheduler_replica_not_ready", "configured off-host backup replica is not remotely verified"));
    }
    findings.push(...await evidencePathFindings(latest, root));
    retentionIntegrity = await retentionIntegrityEvidence(latest, root, resolvedOptions.maxStatusBytes);
    findings.push(...retentionIntegrity.findings);
  }

  let lockAgeMs;
  let lockFutureSkewMs;
  let lockClockSkewCompliant = true;
  try {
    const lockPath = join(stateDir, "backup-cycle.lock.json");
    const metadata = await stat(lockPath);
    let lock;
    try { lock = await readBoundedJson(lockPath, resolvedOptions.maxStatusBytes); } catch { lock = undefined; }
    const startedAtMs = Date.parse(lock?.startedAt ?? "");
    const age = normalizeEvidenceAge(
      Number.isFinite(startedAtMs) ? startedAtMs : metadata.mtimeMs,
      nowMs,
      { clockSkewToleranceMs: resolvedOptions.clockSkewToleranceMs }
    );
    lockAgeMs = age.ageMs;
    lockFutureSkewMs = age.futureSkewMs;
    lockClockSkewCompliant = age.clockSkewCompliant;
    if (!lockClockSkewCompliant) findings.push(finding("critical", "backup_scheduler_lock_clock_skew_detected", "backup cycle lock timestamp is beyond the future clock-skew tolerance"));
    if (lockAgeMs > resolvedOptions.staleLockMs) findings.push(finding("critical", "backup_scheduler_lock_stale", "backup cycle lock exceeded its stale threshold"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  clockSkewCompliant = clockSkewCompliant && lockClockSkewCompliant;

  const runs = await recentRuns(stateDir, resolvedOptions.recentRunLimit, resolvedOptions.maxStatusBytes);
  const malformedRuns = runs.filter((run) => run.outcome === "malformed").length;
  const overlapSkips = runs.filter((run) => run.outcome === "skipped_overlap").length;
  const durationTrend = summarizeBackupDurationTrend(runs, {
    restoreWarningMs: resolvedOptions.restoreWarningMs,
    restoreCriticalMs: resolvedOptions.restoreCriticalMs,
    scheduleIntervalMs: resolvedOptions.expectedIntervalHours * HOUR_MS,
    scheduleWarningRatio: resolvedOptions.scheduleWarningRatio,
    scheduleCriticalRatio: resolvedOptions.scheduleCriticalRatio
  });
  if (malformedRuns) findings.push(finding("critical", "backup_scheduler_recent_run_invalid", `${malformedRuns} recent backup cycle records are invalid`));
  if (overlapSkips >= 2) findings.push(finding("attention", "backup_scheduler_overlap_pressure", `${overlapSkips} recent backup cycles were skipped for overlap`));
  findings.push(...durationTrend.findings);

  let task;
  if (resolvedOptions.requireTask) {
    try {
      task = await (dependencies.readTaskStatus ?? readWindowsBackupTaskStatus)(root, resolvedOptions.taskName);
      findings.push(...taskFindings(task, root, resolvedOptions));
    } catch (error) {
      findings.push(finding("critical", "backup_scheduler_task_status_failed", error instanceof Error ? error.message : String(error)));
    }
  }
  const status = findings.some((item) => item.severity === "critical") ? "critical" : findings.length ? "attention" : "ok";
  return {
    checkedAt: new Date(nowMs).toISOString(),
    status,
    summary: {
      stateDir,
      latestPresent: Boolean(latest),
      latestStatus: latest?.status,
      latestOutcome: latest?.outcome,
      latestCompletedAt: latest?.completedAt,
      latestAgeMs,
      latestFutureSkewMs,
      clockSkewToleranceMs: resolvedOptions.clockSkewToleranceMs,
      clockSkewCompliant,
      verifiedBackups: latest?.protection?.verified,
      backupIntegrityStatus: retentionIntegrity?.evidence?.status,
      backupIntegrityEvidenceBacked: retentionIntegrity?.evidence?.integrityEvidenceBackedCount,
      backupIntegrityChecked: retentionIntegrity?.evidence?.integrityCheckedCount,
      backupIntegrityMatched: retentionIntegrity?.evidence?.integrityMatchedCount,
      backupIntegrityMismatches: retentionIntegrity?.evidence?.integrityMismatchCount,
      backupIntegrityUnchecked: retentionIntegrity?.evidence?.integrityUncheckedCount,
      backupIntegrityCheckedBytes: retentionIntegrity?.evidence?.integrityCheckedBytes,
      backupIntegrityHashed: retentionIntegrity?.evidence?.integrityHashedCount,
      backupIntegrityHashedBytes: retentionIntegrity?.evidence?.integrityHashedBytes,
      backupIntegrityCached: retentionIntegrity?.evidence?.integrityCachedCount,
      backupIntegrityStale: retentionIntegrity?.evidence?.integrityStaleCount,
      offHostReplicaConfigured: Boolean(latest?.offHostReplica?.configured),
      offHostReady: Boolean(latest?.offHostReplica?.offHostReady),
      remoteReceiptVerified: Boolean(latest?.offHostReplica?.remoteReceiptVerified),
      lockPresent: Number.isFinite(lockAgeMs),
      lockAgeMs,
      lockFutureSkewMs,
      lockClockSkewCompliant,
      recentRuns: runs.length,
      recentMalformedRuns: malformedRuns,
      recentOverlapSkips: overlapSkips,
      durationTrendStatus: durationTrend.status,
      restoreDurationSamples: durationTrend.restore.samples,
      restoreDurationLatestMs: durationTrend.restore.latestMs,
      restoreDurationP50Ms: durationTrend.restore.medianMs,
      restoreDurationP95Ms: durationTrend.restore.p95Ms,
      restoreDurationMaxMs: durationTrend.restore.maxMs,
      restoreDurationTrendStatus: durationTrend.restore.status,
      restoreDurationTrendRatio: durationTrend.restore.changeRatio,
      restoreDurationBudgetStatus: durationTrend.restore.budgetStatus,
      restoreDurationBudgetUtilization: durationTrend.restore.budgetUtilization,
      cycleDurationSamples: durationTrend.cycle.samples,
      cycleDurationLatestMs: durationTrend.cycle.latestMs,
      cycleDurationP95Ms: durationTrend.cycle.p95Ms,
      cycleDurationTrendStatus: durationTrend.cycle.status,
      cycleScheduleBudgetStatus: durationTrend.cycle.budgetStatus,
      cycleScheduleBudgetUtilization: durationTrend.cycle.budgetUtilization,
      taskRequired: resolvedOptions.requireTask,
      taskInstalled: task?.installed,
      taskState: task?.state,
      taskLastResult: task?.lastTaskResult,
      taskNextRunTime: task?.nextRunTime,
      findings
    }
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const options = parseBackupSchedulerHealthArgs(args);
  const report = await checkBackupSchedulerHealth(options);
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
