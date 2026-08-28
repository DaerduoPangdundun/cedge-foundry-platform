import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { acquireBackupCycleLock, releaseBackupCycleLock } from "./run_foundry_platform_postgres_backup_cycle_scheduled.mjs";
import { runPitrBaseBackup } from "./run_foundry_platform_postgres_pitr_base_backup.mjs";

const HOUR_MS = 60 * 60 * 1000;
const MAX_EVIDENCE_BYTES = 1024 * 1024;
const MAX_EVIDENCE_ENTRIES = 2000;

export const defaultPitrBackupScheduleOptions = Object.freeze({
  stateDir: "artifacts/postgres-pitr-scheduler",
  lockDir: "artifacts/db-backup-scheduler",
  evidenceDir: "artifacts/postgres-pitr",
  lockStaleMs: 4 * HOUR_MS,
  timeoutMs: 3 * HOUR_MS,
  fullEveryMs: 7 * 24 * HOUR_MS,
  diffEveryMs: 24 * HOUR_MS,
  runRetention: 128,
  baseEvidenceRetention: 384,
  drillEvidenceRetention: 64
});

function printHelp() {
  console.log([
    "Foundry PostgreSQL scheduled pgBackRest PITR backup policy",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:scheduled",
    "  npm run docker:backup:pitr:scheduled:apply",
    "",
    "Behavior:",
    "  Dry-run by default; --apply acquires the shared PostgreSQL backup lock.",
    "  Selects a weekly full, daily differential, or otherwise incremental encrypted off-host backup.",
    "  Keeps scheduler runs and PITR evidence bounded while preserving recovery-drill references.",
    "  Never starts, restarts, recreates, or restores PostgreSQL."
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

export function parseScheduledPitrBackupArgs(args) {
  const fullEveryHours = integerArg(args, "--full-every-hours", 7 * 24, 24, 31 * 24);
  const diffEveryHours = integerArg(args, "--diff-every-hours", 24, 6, 7 * 24);
  if (diffEveryHours >= fullEveryHours) throw new Error("PITR differential interval must be shorter than the full interval");
  return {
    apply: args.includes("--apply"),
    stateDir: stringArg(args, "--state-dir", defaultPitrBackupScheduleOptions.stateDir),
    lockDir: stringArg(args, "--lock-dir", defaultPitrBackupScheduleOptions.lockDir),
    evidenceDir: stringArg(args, "--evidence-dir", defaultPitrBackupScheduleOptions.evidenceDir),
    lockStaleMs: integerArg(args, "--lock-stale-minutes", defaultPitrBackupScheduleOptions.lockStaleMs / 60_000, 30, 24 * 60) * 60_000,
    timeoutMs: integerArg(args, "--timeout-minutes", defaultPitrBackupScheduleOptions.timeoutMs / 60_000, 10, 24 * 60) * 60_000,
    fullEveryMs: fullEveryHours * HOUR_MS,
    diffEveryMs: diffEveryHours * HOUR_MS,
    runRetention: integerArg(args, "--run-retention", defaultPitrBackupScheduleOptions.runRetention, 8, 1024),
    baseEvidenceRetention: integerArg(args, "--base-evidence-retention", defaultPitrBackupScheduleOptions.baseEvidenceRetention, 32, 768),
    drillEvidenceRetention: integerArg(args, "--drill-evidence-retention", defaultPitrBackupScheduleOptions.drillEvidenceRetention, 4, 128)
  };
}

function insideDirectory(root, value, name) {
  const path = resolve(root, value);
  const rel = relative(root, path);
  if (!rel || rel.startsWith("..") || resolve(root, rel) !== path) throw new Error(`${name} must resolve below the repository root`);
  return path;
}

async function atomicWrite(path, value) {
  const temporary = `${path}.partial-${process.pid}-${Date.now()}`;
  await writeFile(temporary, JSON.stringify(value, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    const handle = await open(temporary, "r+");
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) { await rm(temporary, { force: true }); throw error; }
}

function safeTimestamp(value) {
  return String(value).replace(/[:.]/gu, "-");
}

export async function writeScheduledPitrBackupRun(stateDir, record, options = {}) {
  const runsDir = resolve(stateDir, "runs");
  await mkdir(runsDir, { recursive: true });
  const runPath = resolve(runsDir, `${safeTimestamp(record.startedAt)}-${record.outcome}.json`);
  const persisted = { ...record, runPath };
  await atomicWrite(runPath, persisted);
  await atomicWrite(resolve(stateDir, "latest-status.json"), persisted);
  if (record.outcome === "succeeded") await atomicWrite(resolve(stateDir, "latest-success.json"), persisted);
  const names = (await readdir(runsDir)).filter((name) => name.endsWith(".json")).sort();
  for (const name of names.slice(0, Math.max(0, names.length - options.runRetention))) {
    const path = resolve(runsDir, name);
    if (dirname(path) === runsDir && basename(path) === name) await rm(path, { force: true });
  }
  return runPath;
}

async function boundedJson(path) {
  const metadata = await stat(path);
  if (!metadata.isFile() || metadata.size <= 0 || metadata.size > MAX_EVIDENCE_BYTES) return undefined;
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return undefined; }
}

export async function prunePitrBackupEvidence(evidenceDir, options = {}) {
  let entries;
  try { entries = await readdir(evidenceDir, { withFileTypes: true }); }
  catch (error) { if (error?.code === "ENOENT") return { removedBaseBackups: 0, removedRecoveryDrills: 0 }; throw error; }
  if (entries.length > MAX_EVIDENCE_ENTRIES) throw new Error(`PITR evidence directory exceeds ${MAX_EVIDENCE_ENTRIES} entries`);
  const baseNames = entries.filter((entry) => entry.isFile() && /^base-backup-.*\.json$/u.test(entry.name)).map((entry) => entry.name).sort().reverse();
  const drillNames = entries.filter((entry) => entry.isFile() && /^recovery-drill-.*\.json$/u.test(entry.name)).map((entry) => entry.name).sort().reverse();
  const keptDrills = drillNames.slice(0, options.drillEvidenceRetention);
  const referenced = new Set();
  for (const name of keptDrills) {
    const value = await boundedJson(resolve(evidenceDir, name));
    if (typeof value?.baseBackupIdentitySha256 === "string") referenced.add(value.baseBackupIdentitySha256.toUpperCase());
  }
  let removedRecoveryDrills = 0;
  for (const name of drillNames.slice(options.drillEvidenceRetention)) {
    await rm(resolve(evidenceDir, name), { force: true });
    removedRecoveryDrills += 1;
  }
  let removedBaseBackups = 0;
  for (const name of baseNames.slice(options.baseEvidenceRetention)) {
    const path = resolve(evidenceDir, name);
    const value = await boundedJson(path);
    const identity = typeof value?.backupIdentitySha256 === "string" ? value.backupIdentitySha256.toUpperCase() : undefined;
    if (identity && referenced.has(identity)) continue;
    await rm(path, { force: true });
    removedBaseBackups += 1;
  }
  return { removedBaseBackups, removedRecoveryDrills };
}

export function scheduledPitrBackupPlan(options = {}) {
  return {
    applied: false,
    backupPolicy: "weekly full, daily differential, otherwise incremental",
    overlapLock: "shared with encrypted logical PostgreSQL backup cycles",
    fullEveryHours: options.fullEveryMs / HOUR_MS,
    diffEveryHours: options.diffEveryMs / HOUR_MS,
    evidenceRetention: { baseBackups: options.baseEvidenceRetention, recoveryDrills: options.drillEvidenceRetention }
  };
}

export async function runScheduledPitrBackup(options = {}, dependencies = {}) {
  const resolvedOptions = { ...defaultPitrBackupScheduleOptions, ...options };
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const stateDir = insideDirectory(root, resolvedOptions.stateDir, "PITR scheduler state directory");
  const lockDir = insideDirectory(root, resolvedOptions.lockDir, "PostgreSQL backup lock directory");
  const evidenceDir = insideDirectory(root, resolvedOptions.evidenceDir, "PITR evidence directory");
  const plan = scheduledPitrBackupPlan(resolvedOptions);
  if (!resolvedOptions.apply) return { status: "planned", summary: plan };
  const startedAt = (dependencies.now?.() ?? new Date()).toISOString();
  const lock = await (dependencies.acquireLock ?? acquireBackupCycleLock)(lockDir, {
    lockStaleMs: resolvedOptions.lockStaleMs,
    now: startedAt,
    command: "docker:backup:pitr:scheduled:apply"
  });
  if (!lock.acquired) {
    const record = { kind: "platform_postgres_pitr_scheduled_backup_run", version: 1, startedAt, completedAt: startedAt,
      outcome: "skipped_overlap", lockReason: lock.reason, applied: false };
    const runPath = await (dependencies.writeRun ?? writeScheduledPitrBackupRun)(stateDir, record, resolvedOptions);
    return { status: "ok", summary: { ...record, runPath } };
  }
  let report;
  let pruning;
  let outcome = "failed";
  let error;
  try {
    report = await (dependencies.runBackup ?? runPitrBaseBackup)({
      apply: true,
      backupType: "policy",
      evidenceDir: resolvedOptions.evidenceDir,
      timeoutMs: resolvedOptions.timeoutMs,
      fullEveryMs: resolvedOptions.fullEveryMs,
      diffEveryMs: resolvedOptions.diffEveryMs
    }, dependencies.baseBackupDependencies ?? {});
    if (report.status === "ok") {
      pruning = await (dependencies.pruneEvidence ?? prunePitrBackupEvidence)(evidenceDir, resolvedOptions);
      outcome = "succeeded";
    } else if (report.status === "not_configured") outcome = "skipped_not_configured";
    else error = `PITR backup returned ${report.status}`;
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    await (dependencies.releaseLock ?? releaseBackupCycleLock)(lock);
  }
  const completedAt = (dependencies.now?.() ?? new Date()).toISOString();
  const record = {
    kind: "platform_postgres_pitr_scheduled_backup_run",
    version: 1,
    startedAt,
    completedAt,
    outcome,
    applied: outcome === "succeeded",
    selectedType: report?.summary?.selectedType,
    backupLabel: report?.summary?.backupLabel,
    backupCompletedAt: report?.summary?.completedAt,
    pruning,
    error
  };
  const runPath = await (dependencies.writeRun ?? writeScheduledPitrBackupRun)(stateDir, record, resolvedOptions);
  return { status: outcome === "failed" ? "critical" : "ok", summary: { ...record, runPath } };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const report = await runScheduledPitrBackup(parseScheduledPitrBackupArgs(args));
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "critical") process.exitCode = 1;
}

if (isMainModule()) main().catch((error) => { console.error(error instanceof Error ? error.stack ?? error.message : error); process.exitCode = 1; });
