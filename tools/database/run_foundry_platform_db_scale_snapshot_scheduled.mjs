import { mkdir, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";
import { runScaleSnapshot } from "./run_foundry_platform_db_scale_snapshot.mjs";

export const defaultScheduledSnapshotOptions = {
  outputDir: "artifacts/db-scale-snapshots",
  stateDir: "artifacts/db-scale-scheduler",
  lockStaleMs: 30 * 60 * 1000,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  logRetention: 96,
  strict: true
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL scheduled scale snapshot",
    "",
    "Usage:",
    "  npm run db:scale:snapshot:scheduled",
    "  npm run db:scale:snapshot:scheduled -- --output-dir artifacts/db-scale-snapshots",
    "  npm run db:scale:snapshot:scheduled -- --state-dir artifacts/db-scale-scheduler --log-retention 96",
    "  npm run db:scale:snapshot:scheduled:help",
    "  npm run db:scale:snapshot:scheduled:test",
    "",
    "Behavior:",
    "  Acquires an atomic process lock so scheduled snapshots cannot overlap.",
    "  Recovers a lock only when its owner is dead, or when malformed lock evidence is older than the stale threshold.",
    "  Writes one compact run record per invocation plus latest-status.json and retains a bounded number of records.",
    "  Runs the normal lightweight scale snapshot in strict mode and preserves its timestamped evidence artifact.",
    "",
    "Exit codes:",
    "  0  Snapshot completed successfully, or an active overlapping run was safely skipped.",
    "  1  Snapshot failed or strict child evidence required attention."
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

export function parseScheduledSnapshotArgs(args) {
  return {
    outputDir: stringArg(args, "--output-dir", defaultScheduledSnapshotOptions.outputDir),
    stateDir: stringArg(args, "--state-dir", defaultScheduledSnapshotOptions.stateDir),
    lockStaleMs: integerArg(args, "--lock-stale-ms", defaultScheduledSnapshotOptions.lockStaleMs, 60_000, 24 * 60 * 60 * 1000),
    clockSkewToleranceMs: integerArg(args, "--clock-skew-tolerance-minutes", defaultScheduledSnapshotOptions.clockSkewToleranceMs / 60_000, 1, 60) * 60_000,
    logRetention: integerArg(args, "--log-retention", defaultScheduledSnapshotOptions.logRetention, 4, 10_000),
    strict: !args.includes("--no-strict")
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

async function existingLockState(lockPath, nowMs, options = {}) {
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
      ageMs: age.ageMs,
      futureSkewMs: age.futureSkewMs,
      clockSkewToleranceMs: age.clockSkewToleranceMs,
      clockSkewCompliant: age.clockSkewCompliant,
      ownerAlive: processAlive(Number(owner?.pid))
    };
  } catch (error) {
    if (error?.code === "ENOENT") return { exists: false };
    throw error;
  }
}

export async function acquireScheduledSnapshotLock(stateDir, options = {}) {
  await mkdir(stateDir, { recursive: true });
  const lockPath = resolve(stateDir, "snapshot.lock.json");
  const now = options.now ?? new Date().toISOString();
  const nowMs = Date.parse(now);
  const lockStaleMs = options.lockStaleMs ?? defaultScheduledSnapshotOptions.lockStaleMs;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(lockPath, "wx");
      const owner = { pid: options.pid ?? process.pid, startedAt: now, command: "db:scale:snapshot:scheduled" };
      await handle.writeFile(JSON.stringify(owner), "utf8");
      await handle.close();
      return { acquired: true, lockPath, owner };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const existing = await existingLockState(lockPath, nowMs, options);
      if (!existing.exists) continue;
      if (!existing.clockSkewCompliant) {
        return { acquired: false, lockPath, reason: "lock_clock_skew_detected", ...existing };
      }
      if (existing.ownerAlive || existing.ageMs < lockStaleMs) {
        return { acquired: false, lockPath, reason: "active_overlap", ...existing };
      }
      await rm(lockPath, { force: true });
    }
  }
  return { acquired: false, lockPath, reason: "lock_race" };
}

export async function releaseScheduledSnapshotLock(lock) {
  if (!lock?.acquired || !lock.lockPath) return;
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

function safeTimestamp(value) {
  return value.replace(/[:.]/g, "-");
}

export async function writeScheduledSnapshotRun(stateDir, record, options = {}) {
  const runsDir = resolve(stateDir, "runs");
  await mkdir(runsDir, { recursive: true });
  const runPath = resolve(runsDir, `${safeTimestamp(record.startedAt)}-${record.outcome}.json`);
  await writeFile(runPath, JSON.stringify({ ...record, runPath }, null, 2), "utf8");
  await writeFile(resolve(stateDir, "latest-status.json"), JSON.stringify({ ...record, runPath }, null, 2), "utf8");
  const retention = options.logRetention ?? defaultScheduledSnapshotOptions.logRetention;
  const names = (await readdir(runsDir))
    .filter((name) => name.endsWith(".json"))
    .sort();
  for (const name of names.slice(0, Math.max(0, names.length - retention))) {
    const path = resolve(runsDir, name);
    if (dirname(path) === runsDir && basename(path) === name) await rm(path, { force: true });
  }
  return runPath;
}

export async function runScheduledSnapshot(options = {}, dependencies = {}) {
  const root = dependencies.root ?? resolveRepoRoot(process.cwd());
  const resolvedOptions = { ...defaultScheduledSnapshotOptions, ...options };
  const outputDir = ensureInsideRepo(root, resolvedOptions.outputDir, "outputDir");
  const stateDir = ensureInsideRepo(root, resolvedOptions.stateDir, "stateDir");
  const startedAt = dependencies.now?.() ?? new Date().toISOString();
  const lock = await acquireScheduledSnapshotLock(stateDir, {
    now: startedAt,
    lockStaleMs: resolvedOptions.lockStaleMs,
    clockSkewToleranceMs: resolvedOptions.clockSkewToleranceMs,
    pid: dependencies.pid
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
    record.runPath = await writeScheduledSnapshotRun(stateDir, record, resolvedOptions);
    return record;
  }
  try {
    const report = await (dependencies.runSnapshot ?? runScaleSnapshot)({
      strict: resolvedOptions.strict,
      writeArtifacts: true,
      outputDir
    });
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
      outcome: duration.clockSkewCompliant ? (report.summary.status === "ok" ? "completed" : "attention") : "failed_clock_skew",
      status: duration.clockSkewCompliant ? report.summary.status : "critical",
      reportPath: report.artifacts?.reportPath,
      failedChecks: report.summary.failedChecks,
      attentionChecks: report.summary.attentionChecks,
      criticalChecks: report.summary.criticalChecks
    };
    record.runPath = await writeScheduledSnapshotRun(stateDir, record, resolvedOptions);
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
      error: error instanceof Error ? error.message : String(error)
    };
    record.runPath = await writeScheduledSnapshotRun(stateDir, record, resolvedOptions);
    return record;
  } finally {
    await releaseScheduledSnapshotLock(lock);
  }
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
  const record = await runScheduledSnapshot(parseScheduledSnapshotArgs(args));
  console.log(JSON.stringify(record, null, 2));
  if (record.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
