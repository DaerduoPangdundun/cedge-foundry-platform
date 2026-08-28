import { spawn } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

const MINUTE_MS = 60 * 1000;

export const defaultSnapshotSchedulerHealthOptions = {
  stateDir: "artifacts/db-scale-scheduler",
  taskName: "FoundryPlatform-DbScaleSnapshot",
  expectedIntervalMinutes: 15,
  warningAgeMs: 30 * MINUTE_MS,
  criticalAgeMs: 60 * MINUTE_MS,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  staleLockMs: 30 * MINUTE_MS,
  recentRunLimit: 8,
  maxStatusBytes: 1024 * 1024,
  requireTask: process.platform === "win32",
  strict: false
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL scale snapshot scheduler health",
    "",
    "Usage:",
    "  npm run db:scale:snapshot:scheduler:status",
    "  npm run db:scale:snapshot:scheduler:status:strict",
    "  npm run db:scale:snapshot:scheduler:status -- --no-task",
    "  npm run db:scale:snapshot:scheduler:status -- --warning-age-minutes 30 --critical-age-minutes 60",
    "",
    "Behavior:",
    "  Reads bounded scheduler artifacts and never connects to or mutates PostgreSQL.",
    "  On Windows, verifies the installed task action, interval, overlap policy, retry policy, and latest result.",
    "  Detects missing, malformed, stale, failed, path-escaped, or stale-lock evidence.",
    "",
    "Exit codes:",
    "  0  Health check completed; with --strict, status is ok.",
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

export function parseSnapshotSchedulerHealthArgs(args) {
  return {
    stateDir: stringArg(args, "--state-dir", defaultSnapshotSchedulerHealthOptions.stateDir),
    taskName: stringArg(args, "--task-name", defaultSnapshotSchedulerHealthOptions.taskName),
    expectedIntervalMinutes: numberArg(args, "--expected-interval-minutes", defaultSnapshotSchedulerHealthOptions.expectedIntervalMinutes, 5, 1440),
    warningAgeMs: numberArg(args, "--warning-age-minutes", defaultSnapshotSchedulerHealthOptions.warningAgeMs / MINUTE_MS, 1, 10_080) * MINUTE_MS,
    criticalAgeMs: numberArg(args, "--critical-age-minutes", defaultSnapshotSchedulerHealthOptions.criticalAgeMs / MINUTE_MS, 2, 20_160) * MINUTE_MS,
    clockSkewToleranceMs: numberArg(args, "--clock-skew-tolerance-minutes", defaultSnapshotSchedulerHealthOptions.clockSkewToleranceMs / MINUTE_MS, 1, 60) * MINUTE_MS,
    staleLockMs: numberArg(args, "--stale-lock-minutes", defaultSnapshotSchedulerHealthOptions.staleLockMs / MINUTE_MS, 1, 1440) * MINUTE_MS,
    recentRunLimit: Math.floor(numberArg(args, "--recent-run-limit", defaultSnapshotSchedulerHealthOptions.recentRunLimit, 1, 100)),
    maxStatusBytes: Math.floor(numberArg(args, "--max-status-bytes", defaultSnapshotSchedulerHealthOptions.maxStatusBytes, 1024, 16 * 1024 * 1024)),
    requireTask: args.includes("--require-task") || (defaultSnapshotSchedulerHealthOptions.requireTask && !args.includes("--no-task")),
    strict: args.includes("--strict")
  };
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function readBoundedJson(path, maxBytes) {
  const metadata = await stat(path);
  if (metadata.size > maxBytes) throw new Error(`JSON evidence exceeds ${maxBytes} bytes`);
  return JSON.parse(await readFile(path, "utf8"));
}

function finding(severity, code, message) {
  return { severity, code, message };
}

function parseTaskJson(stdout) {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("scheduled task status did not return JSON");
  return JSON.parse(stdout.slice(start, end + 1));
}

export async function readWindowsSnapshotTaskStatus(root, taskName) {
  if (process.platform !== "win32") return { available: false, reason: "unsupported_platform" };
  const script = join(root, "tools", "database", "manage_foundry_platform_db_scale_snapshot_task.ps1");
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
      if (exitCode !== 0) reject(new Error(stderr.trim() || `scheduled task status exited ${exitCode}`));
      else resolvePromise({ available: true, ...parseTaskJson(stdout) });
    });
  });
}

async function readRecentRuns(stateDir, limit, maxBytes) {
  const runsDir = join(stateDir, "runs");
  let names;
  try {
    names = (await readdir(runsDir)).filter((name) => name.endsWith(".json")).sort().reverse().slice(0, limit);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  const runs = [];
  for (const name of names) {
    try {
      runs.push(await readBoundedJson(join(runsDir, name), maxBytes));
    } catch (error) {
      runs.push({ outcome: "malformed", status: "critical", error: error instanceof Error ? error.message : String(error) });
    }
  }
  return runs;
}

function taskFindings(task, root, options, latest) {
  const findings = [];
  if (!task?.available) return [finding("critical", "snapshot_scheduler_task_status_unavailable", "Windows scheduled task status is unavailable")];
  if (!task.installed) return [finding("critical", "snapshot_scheduler_task_missing", "scheduled snapshot task is not installed")];
  if (!task.enabled || task.state === "Disabled") findings.push(finding("critical", "snapshot_scheduler_task_disabled", "scheduled snapshot task is disabled"));
  if (!["Ready", "Running"].includes(task.state)) findings.push(finding("attention", "snapshot_scheduler_task_state_unexpected", `scheduled snapshot task state is ${task.state}`));
  if (Number(task.lastTaskResult) !== 0) {
    if (latest?.status === "attention" && latest?.outcome === "attention") {
      findings.push(finding("attention", "snapshot_scheduler_task_attention_exit", "scheduled snapshot strict mode returned attention as expected"));
    } else {
      findings.push(finding("critical", "snapshot_scheduler_task_last_run_failed", `scheduled snapshot task result is ${task.lastTaskResult}`));
    }
  }
  if (task.repetitionInterval !== `PT${options.expectedIntervalMinutes}M`) findings.push(finding("attention", "snapshot_scheduler_task_interval_drift", `scheduled snapshot interval is ${task.repetitionInterval}`));
  if (task.multipleInstances !== "IgnoreNew") findings.push(finding("critical", "snapshot_scheduler_task_overlap_policy_drift", "scheduled snapshot task no longer ignores overlapping starts"));
  if (Number(task.restartCount) < 1 || !task.restartInterval) findings.push(finding("attention", "snapshot_scheduler_task_retry_policy_missing", "scheduled snapshot task retry policy is missing"));
  if (!task.workingDirectory || resolve(task.workingDirectory) !== root) findings.push(finding("critical", "snapshot_scheduler_task_working_directory_drift", "scheduled snapshot task working directory changed"));
  if (!String(task.arguments ?? "").includes("run_foundry_platform_db_scale_snapshot_scheduled.mjs")) findings.push(finding("critical", "snapshot_scheduler_task_action_drift", "scheduled snapshot task action changed"));
  return findings;
}

export async function checkSnapshotSchedulerHealth(options = {}, dependencies = {}) {
  const resolvedOptions = { ...defaultSnapshotSchedulerHealthOptions, ...options };
  if (resolvedOptions.criticalAgeMs <= resolvedOptions.warningAgeMs) resolvedOptions.criticalAgeMs = resolvedOptions.warningAgeMs * 2;
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const stateDir = resolve(root, resolvedOptions.stateDir);
  if (!insideRoot(root, stateDir)) throw new Error("stateDir must resolve below the repository root");
  const now = dependencies.now?.() ?? new Date();
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const findings = [];
  let latest;
  try {
    latest = await readBoundedJson(join(stateDir, "latest-status.json"), resolvedOptions.maxStatusBytes);
  } catch (error) {
    const missing = error?.code === "ENOENT";
    findings.push(finding("critical", missing ? "snapshot_scheduler_latest_missing" : "snapshot_scheduler_latest_invalid", missing ? "latest scheduler status is missing" : error.message));
  }

  let latestAgeMs;
  let latestFutureSkewMs;
  let clockSkewCompliant = false;
  if (latest) {
    const age = normalizeEvidenceAge(latest.completedAt, nowMs, resolvedOptions);
    if (!age.valid) findings.push(finding("critical", "snapshot_scheduler_completed_at_invalid", "latest scheduler completion time is invalid"));
    else {
      latestAgeMs = age.ageMs;
      latestFutureSkewMs = age.futureSkewMs;
      clockSkewCompliant = age.clockSkewCompliant;
      if (!clockSkewCompliant) findings.push(finding("critical", "snapshot_scheduler_clock_skew_detected", "latest scheduler completion time is too far in the future"));
      else if (latestAgeMs > resolvedOptions.criticalAgeMs) findings.push(finding("critical", "snapshot_scheduler_evidence_critical_stale", "latest scheduler evidence exceeded the critical age"));
      else if (latestAgeMs > resolvedOptions.warningAgeMs) findings.push(finding("attention", "snapshot_scheduler_evidence_stale", "latest scheduler evidence exceeded the warning age"));
    }
    if (latest.status === "attention" && latest.outcome === "attention") {
      findings.push(finding("attention", "snapshot_scheduler_latest_attention", "latest scheduled snapshot requires operator attention"));
    } else if (latest.status !== "ok" || latest.outcome !== "completed") {
      findings.push(finding("critical", "snapshot_scheduler_latest_not_ok", `latest scheduler status is ${latest.status}/${latest.outcome}`));
    }
    if (!latest.reportPath) findings.push(finding("critical", "snapshot_scheduler_report_path_missing", "latest scheduler report path is missing"));
    else {
      const reportPath = resolve(latest.reportPath);
      if (!insideRoot(root, reportPath)) findings.push(finding("critical", "snapshot_scheduler_report_path_escape", "latest scheduler report path escapes the repository"));
      else {
        try {
          const snapshot = await readBoundedJson(reportPath, resolvedOptions.maxStatusBytes);
          if (snapshot?.summary?.status !== latest.status) findings.push(finding("critical", "snapshot_scheduler_report_status_mismatch", "latest scheduler status does not match its snapshot report"));
        } catch (error) {
          findings.push(finding("critical", error?.code === "ENOENT" ? "snapshot_scheduler_report_missing" : "snapshot_scheduler_report_invalid", error?.code === "ENOENT" ? "latest scheduler report file is missing" : error.message));
        }
      }
    }
  }

  let lockAgeMs;
  let lockFutureSkewMs;
  let lockClockSkewCompliant = true;
  try {
    const lockPath = join(stateDir, "snapshot.lock.json");
    const lockStat = await stat(lockPath);
    let lock;
    try { lock = await readBoundedJson(lockPath, resolvedOptions.maxStatusBytes); } catch { lock = undefined; }
    const lockStartedMs = Date.parse(lock?.startedAt ?? "");
    const lockAge = normalizeEvidenceAge(Number.isFinite(lockStartedMs) ? lockStartedMs : lockStat.mtimeMs, nowMs, resolvedOptions);
    lockAgeMs = lockAge.ageMs;
    lockFutureSkewMs = lockAge.futureSkewMs;
    lockClockSkewCompliant = lockAge.clockSkewCompliant;
    if (!lockAge.clockSkewCompliant) findings.push(finding("critical", "snapshot_scheduler_lock_clock_skew_detected", "scheduled snapshot lock start time is too far in the future"));
    else if (lockAgeMs > resolvedOptions.staleLockMs) findings.push(finding("critical", "snapshot_scheduler_lock_stale", "scheduled snapshot lock exceeded its stale threshold"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  clockSkewCompliant = clockSkewCompliant && lockClockSkewCompliant;

  const recentRuns = await readRecentRuns(stateDir, resolvedOptions.recentRunLimit, resolvedOptions.maxStatusBytes);
  const malformedRuns = recentRuns.filter((run) => run.outcome === "malformed").length;
  const overlapSkips = recentRuns.filter((run) => run.outcome === "skipped_overlap").length;
  if (malformedRuns) findings.push(finding("critical", "snapshot_scheduler_recent_run_invalid", `${malformedRuns} recent scheduler run records are invalid`));
  if (overlapSkips >= 3) findings.push(finding("attention", "snapshot_scheduler_overlap_pressure", `${overlapSkips} recent scheduler runs were skipped for overlap`));

  let task;
  if (resolvedOptions.requireTask) {
    try {
      task = await (dependencies.readTaskStatus ?? readWindowsSnapshotTaskStatus)(root, resolvedOptions.taskName);
      findings.push(...taskFindings(task, root, resolvedOptions, latest));
    } catch (error) {
      findings.push(finding("critical", "snapshot_scheduler_task_status_failed", error instanceof Error ? error.message : String(error)));
    }
  }

  const status = findings.some((item) => item.severity === "critical")
    ? "critical"
    : findings.length ? "attention" : "ok";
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
      reportPath: latest?.reportPath,
      lockPresent: Number.isFinite(lockAgeMs),
      lockAgeMs,
      lockFutureSkewMs,
      lockClockSkewCompliant,
      recentRuns: recentRuns.length,
      recentMalformedRuns: malformedRuns,
      recentOverlapSkips: overlapSkips,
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
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseSnapshotSchedulerHealthArgs(args);
  const report = await checkSnapshotSchedulerHealth(options);
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
