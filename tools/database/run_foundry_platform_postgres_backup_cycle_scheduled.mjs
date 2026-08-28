import { spawn } from "node:child_process";
import { mkdir, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { loadBackupReplicaEnvironment, readBackupReplicaS3Config } from "./platform_postgres_backup_replica_s3.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";
import { parseJsonOutput } from "./run_foundry_platform_db_scale_snapshot.mjs";

export const defaultBackupCycleOptions = {
  stateDir: "artifacts/db-backup-scheduler",
  lockStaleMs: 2 * 60 * 60 * 1000,
  deadOwnerGraceMs: 5_000,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  logRetention: 64,
  stepTimeoutMs: 45 * 60 * 1000,
  outputTailBytes: 8 * 1024
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL scheduled encrypted backup and restore-verification cycle",
    "",
    "Usage:",
    "  npm run docker:backup:cycle:scheduled",
    "  npm run docker:backup:cycle:scheduled -- --state-dir artifacts/db-backup-scheduler",
    "  npm run docker:backup:cycle:scheduled:help",
    "",
    "Behavior:",
    "  Atomically prevents overlapping cycles and safely recovers stale dead-owner locks.",
    "  Runs encrypted backup and isolated full-table restore verification first.",
    "  When dedicated replica storage is configured, verifies an immutable off-host copy before retention.",
    "  Stops before retention if backup, restore verification, or configured off-host replication fails.",
    "  Keeps bounded output tails and bounded timestamped run evidence.",
    "",
    "Exit codes:",
    "  0  Full cycle passed, or an active overlapping cycle was safely skipped.",
    "  1  A cycle step or final strict protection status failed."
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

export function parseBackupCycleArgs(args) {
  return {
    stateDir: stringArg(args, "--state-dir", defaultBackupCycleOptions.stateDir),
    lockStaleMs: integerArg(args, "--lock-stale-ms", defaultBackupCycleOptions.lockStaleMs, 60_000, 24 * 60 * 60 * 1000),
    clockSkewToleranceMs: integerArg(args, "--clock-skew-tolerance-minutes", defaultBackupCycleOptions.clockSkewToleranceMs / 60_000, 1, 60) * 60_000,
    logRetention: integerArg(args, "--log-retention", defaultBackupCycleOptions.logRetention, 4, 10_000),
    stepTimeoutMs: integerArg(args, "--step-timeout-ms", defaultBackupCycleOptions.stepTimeoutMs, 60_000, 2 * 60 * 60 * 1000),
    outputTailBytes: integerArg(args, "--output-tail-bytes", defaultBackupCycleOptions.outputTailBytes, 1024, 64 * 1024)
  };
}

function ensureInsideRepo(root, path, name) {
  const resolved = resolve(root, path);
  const rel = relative(root, resolved);
  if (!rel || rel.startsWith("..") || resolve(root, rel) !== resolved) {
    throw new Error(`${name} must resolve to a directory below the repository root`);
  }
  return resolved;
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function readExistingLock(lockPath, nowMs, options = {}) {
  try {
    const metadata = await stat(lockPath);
    let owner;
    try {
      owner = JSON.parse(await readFile(lockPath, "utf8"));
    } catch {
      owner = undefined;
    }
    const startedAtMs = Date.parse(owner?.startedAt ?? "");
    const age = normalizeEvidenceAge(
      Number.isFinite(startedAtMs) ? startedAtMs : metadata.mtimeMs,
      nowMs,
      { clockSkewToleranceMs: options.clockSkewToleranceMs }
    );
    return {
      exists: true,
      owner,
      ownerAlive: processAlive(Number(owner?.pid)),
      ageMs: age.ageMs,
      futureSkewMs: age.futureSkewMs,
      clockSkewToleranceMs: age.clockSkewToleranceMs,
      clockSkewCompliant: age.clockSkewCompliant
    };
  } catch (error) {
    if (error?.code === "ENOENT") return { exists: false };
    throw error;
  }
}

export async function acquireBackupCycleLock(stateDir, options = {}) {
  await mkdir(stateDir, { recursive: true });
  const lockPath = resolve(stateDir, "backup-cycle.lock.json");
  const startedAt = options.now ?? new Date().toISOString();
  const nowMs = Date.parse(startedAt);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(lockPath, "wx");
      const owner = { pid: options.pid ?? process.pid, startedAt, command: options.command ?? "docker:backup:cycle:scheduled" };
      await handle.writeFile(JSON.stringify(owner), "utf8");
      await handle.close();
      return { acquired: true, lockPath, owner };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const existing = await readExistingLock(lockPath, nowMs, options);
      if (!existing.exists) continue;
      if (!existing.clockSkewCompliant) {
        return { acquired: false, lockPath, reason: "lock_clock_skew_detected", ...existing };
      }
      if (existing.ownerAlive) {
        return { acquired: false, lockPath, reason: "active_overlap", ...existing };
      }
      const validDeadOwner = Number.isInteger(Number(existing.owner?.pid)) && Number(existing.owner?.pid) > 0
        && Number.isFinite(Date.parse(existing.owner?.startedAt ?? ""));
      const recoveryAgeMs = validDeadOwner ? (options.deadOwnerGraceMs ?? defaultBackupCycleOptions.deadOwnerGraceMs) : options.lockStaleMs;
      if (existing.ageMs < recoveryAgeMs) {
        return { acquired: false, lockPath, reason: validDeadOwner ? "dead_owner_grace" : "unknown_lock_grace", ...existing };
      }
      await rm(lockPath, { force: true });
    }
  }
  return { acquired: false, lockPath, reason: "lock_race" };
}

export async function releaseBackupCycleLock(lock) {
  if (!lock?.acquired) return;
  let owner;
  try {
    owner = JSON.parse(await readFile(lock.lockPath, "utf8"));
  } catch {
    return;
  }
  if (owner?.pid === lock.owner?.pid && owner?.startedAt === lock.owner?.startedAt) {
    await rm(lock.lockPath, { force: true });
  }
}

function appendTail(current, chunk, maximumBytes) {
  const next = current + chunk;
  return Buffer.byteLength(next) <= maximumBytes
    ? next
    : Buffer.from(next).subarray(-maximumBytes).toString("utf8");
}

export function backupCycleCommandPlan(root, environment = process.env) {
  const powershell = process.platform === "win32" ? "powershell.exe" : "pwsh";
  const powerShellArgs = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"];
  const replica = readBackupReplicaS3Config(environment);
  const replicaSteps = replica.configured ? [
    {
      id: "off-host-replica",
      command: process.execPath,
      args: [resolve(root, "tools/database/replicate_foundry_platform_postgres_backup_s3.mjs"), "--apply", "--strict"]
    },
    {
      id: "off-host-replica-status",
      command: process.execPath,
      args: [resolve(root, "tools/database/check_foundry_platform_postgres_backup_replica.mjs"), "--strict"]
    }
  ] : [];
  return [
    { id: "encrypted-backup", command: powershell, args: [...powerShellArgs, resolve(root, "tools/database/backup_compose_postgres.ps1"), "-ProtectionGrade"] },
    { id: "isolated-restore-verification", command: powershell, args: [...powerShellArgs, resolve(root, "tools/database/verify_restore_compose_postgres.ps1"), "-FullReconciliation"] },
    ...replicaSteps,
    { id: "verified-retention", command: powershell, args: [...powerShellArgs, resolve(root, "tools/database/maintain_postgres_backups.ps1"), "-Apply"] },
    {
      id: "strict-protection-status",
      command: process.execPath,
      args: [
        resolve(root, "node_modules/tsx/dist/cli.mjs"),
        resolve(root, "tools/database/check_foundry_platform_postgres_backups.ts"),
        "--strict",
        "--summary-only"
      ]
    }
  ];
}

export async function runBoundedCommand(step, options = {}) {
  return await new Promise((resolveResult) => {
    const startedAtMs = Date.now();
    let child;
    try {
      child = spawn(step.command, step.args, {
        cwd: options.root,
        windowsHide: true,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (error) {
      resolveResult({ exitCode: -1, timedOut: false, durationMs: Date.now() - startedAtMs, stdoutTail: "", stderrTail: "", error: error instanceof Error ? error.message : String(error) });
      return;
    }
    let stdoutTail = "";
    let stderrTail = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdoutTail = appendTail(stdoutTail, chunk, options.outputTailBytes); });
    child.stderr.on("data", (chunk) => { stderrTail = appendTail(stderrTail, chunk, options.outputTailBytes); });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, options.stepTimeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolveResult({ exitCode: -1, timedOut, durationMs: Date.now() - startedAtMs, stdoutTail, stderrTail, error: error.message });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolveResult({ exitCode: exitCode ?? -1, timedOut, durationMs: Date.now() - startedAtMs, stdoutTail, stderrTail });
    });
  });
}

function safeTimestamp(value) {
  return value.replace(/[:.]/g, "-");
}

export async function writeBackupCycleRun(stateDir, record, options = {}) {
  const runsDir = resolve(stateDir, "runs");
  await mkdir(runsDir, { recursive: true });
  const runPath = resolve(runsDir, `${safeTimestamp(record.startedAt)}-${record.outcome}.json`);
  await writeFile(runPath, JSON.stringify({ ...record, runPath }, null, 2), "utf8");
  await writeFile(resolve(stateDir, "latest-status.json"), JSON.stringify({ ...record, runPath }, null, 2), "utf8");
  const names = (await readdir(runsDir)).filter((name) => name.endsWith(".json")).sort();
  for (const name of names.slice(0, Math.max(0, names.length - options.logRetention))) {
    const path = resolve(runsDir, name);
    if (dirname(path) === runsDir && basename(path) === name) await rm(path, { force: true });
  }
  return runPath;
}

function keyValue(output, name) {
  const match = String(output ?? "").match(new RegExp(`(?:^|\\r?\\n)${name}=([^\\r\\n]+)`));
  return match?.[1]?.trim();
}

function compactProtectionSummary(output) {
  try {
    const parsed = parseJsonOutput(output);
    return {
      status: parsed.status,
      protectionReady: Boolean(parsed.summary?.protectionReady),
      total: Number(parsed.summary?.total ?? 0),
      verified: Number(parsed.summary?.verified ?? 0),
      encrypted: Number(parsed.summary?.encrypted ?? 0),
      plaintext: Number(parsed.summary?.plaintext ?? 0),
      backupAgeHours: Number(parsed.summary?.backupAgeHours ?? 0),
      rpoCompliant: Boolean(parsed.summary?.rpoCompliant),
      rtoCompliant: Boolean(parsed.summary?.rtoCompliant)
    };
  } catch {
    return { status: "critical", protectionReady: false, parseError: "strict protection output was not valid JSON" };
  }
}

function compactReplicaSummary(applyOutput, statusOutput) {
  if (!applyOutput) return { configured: false, status: "not_configured", offHostReady: false };
  try {
    const applied = parseJsonOutput(applyOutput);
    const checked = parseJsonOutput(statusOutput);
    return {
      configured: true,
      status: checked.status,
      offHostReady: Boolean(checked.summary?.offHostReady),
      backupFilename: checked.summary?.latestBackupFilename ?? applied.summary?.backupFilename,
      backupSha256: checked.summary?.latestBackupSha256 ?? applied.summary?.backupSha256,
      remoteReceiptKey: checked.summary?.remoteReceiptKey ?? applied.summary?.remoteReceiptKey,
      remoteReceiptVerified: Boolean(checked.summary?.remoteReceiptVerified),
      evidencePath: applied.summary?.evidencePath
    };
  } catch {
    return { configured: true, status: "critical", offHostReady: false, parseError: "off-host replica output was not valid JSON" };
  }
}

export async function runBackupCycle(options = {}, dependencies = {}) {
  const root = dependencies.root ?? resolveRepoRoot(process.cwd());
  const resolvedOptions = { ...defaultBackupCycleOptions, ...options };
  const stateDir = ensureInsideRepo(root, resolvedOptions.stateDir, "stateDir");
  const startedAt = dependencies.now?.() ?? new Date().toISOString();
  const lock = await acquireBackupCycleLock(stateDir, {
    now: startedAt,
    pid: dependencies.pid,
    lockStaleMs: resolvedOptions.lockStaleMs,
    clockSkewToleranceMs: resolvedOptions.clockSkewToleranceMs
  });
  if (!lock.acquired) {
    const clockSkewDetected = lock.reason === "lock_clock_skew_detected";
    const record = {
      startedAt,
      completedAt: startedAt,
      durationMs: 0,
      outcome: clockSkewDetected ? "failed_lock_clock_skew" : "skipped_overlap",
      status: clockSkewDetected ? "critical" : "ok",
      reason: lock.reason,
      lockOwner: lock.owner,
      lockFutureSkewMs: lock.futureSkewMs,
      clockSkewToleranceMs: lock.clockSkewToleranceMs,
      clockSkewCompliant: lock.clockSkewCompliant
    };
    record.runPath = await writeBackupCycleRun(stateDir, record, resolvedOptions);
    return record;
  }
  const steps = [];
  try {
    const environment = dependencies.environment ?? process.env;
    if (!dependencies.commandPlan) await (dependencies.loadReplicaEnvironment ?? loadBackupReplicaEnvironment)(root, environment);
    const commandPlan = dependencies.commandPlan ?? backupCycleCommandPlan(root, environment);
    for (const step of commandPlan) {
      const result = await (dependencies.runCommand ?? runBoundedCommand)(step, { ...resolvedOptions, root });
      steps.push({ id: step.id, ...result });
      if (result.exitCode !== 0 || result.timedOut) break;
    }
    const protectionStep = steps.find((step) => step.id === "strict-protection-status");
    const protection = protectionStep ? compactProtectionSummary(protectionStep.stdoutTail) : { status: "critical", protectionReady: false };
    const replicaApplyStep = steps.find((step) => step.id === "off-host-replica");
    const replicaStatusStep = steps.find((step) => step.id === "off-host-replica-status");
    const offHostReplica = compactReplicaSummary(replicaApplyStep?.stdoutTail, replicaStatusStep?.stdoutTail);
    const expectedStepIds = commandPlan.map((step) => step.id);
    const stepsPassed = steps.length === commandPlan.length
      && JSON.stringify(steps.map((step) => step.id)) === JSON.stringify(expectedStepIds)
      && steps.every((step) => step.exitCode === 0 && !step.timedOut)
      && protection.status === "ok" && protection.protectionReady
      && (!offHostReplica.configured || (offHostReplica.status === "ok" && offHostReplica.offHostReady));
    const completedAt = dependencies.now?.() ?? new Date().toISOString();
    const duration = normalizeEvidenceAge(startedAt, completedAt, {
      clockSkewToleranceMs: resolvedOptions.clockSkewToleranceMs
    });
    const passed = stepsPassed && duration.clockSkewCompliant;
    const record = {
      startedAt,
      completedAt,
      durationMs: duration.ageMs,
      durationFutureSkewMs: duration.futureSkewMs,
      clockSkewCompliant: duration.clockSkewCompliant,
      outcome: passed ? "completed" : duration.clockSkewCompliant ? "failed" : "failed_clock_skew",
      status: passed ? "ok" : "critical",
      backupPath: keyValue(steps.find((step) => step.id === "encrypted-backup")?.stdoutTail, "backup"),
      restoreEvidencePath: keyValue(steps.find((step) => step.id === "isolated-restore-verification")?.stdoutTail, "evidence"),
      replicaEvidencePath: offHostReplica.evidencePath,
      retentionReportPath: keyValue(steps.find((step) => step.id === "verified-retention")?.stdoutTail, "report"),
      protection,
      offHostReplica,
      steps
    };
    record.runPath = await writeBackupCycleRun(stateDir, record, resolvedOptions);
    return record;
  } catch (error) {
    const completedAt = dependencies.now?.() ?? new Date().toISOString();
    const duration = normalizeEvidenceAge(startedAt, completedAt, {
      clockSkewToleranceMs: resolvedOptions.clockSkewToleranceMs
    });
    const record = {
      startedAt,
      completedAt,
      durationMs: duration.ageMs,
      durationFutureSkewMs: duration.futureSkewMs,
      clockSkewCompliant: duration.clockSkewCompliant,
      outcome: "failed",
      status: "critical",
      error: error instanceof Error ? error.message : String(error),
      steps
    };
    record.runPath = await writeBackupCycleRun(stateDir, record, resolvedOptions);
    return record;
  } finally {
    await releaseBackupCycleLock(lock);
  }
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const record = await runBackupCycle(parseBackupCycleArgs(args));
  console.log(JSON.stringify(record, null, 2));
  if (record.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
