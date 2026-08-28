import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  checkPitrConfiguration,
  loadPitrEnvironment,
  readPitrConfig
} from "./check_foundry_platform_postgres_pitr_config.mjs";
import { createPitrActivationRuntime } from "./platform_postgres_pitr_activation_runtime.mjs";
import { runBackupCycle } from "./run_foundry_platform_postgres_backup_cycle_scheduled.mjs";
import { runPitrBaseBackup } from "./run_foundry_platform_postgres_pitr_base_backup.mjs";

const DEFAULT_TIMEOUT_MS = 2 * 60 * 60 * 1000;

function printHelp() {
  console.log([
    "Foundry PostgreSQL controlled pgBackRest PITR activation",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:activate",
    "  npm run docker:backup:pitr:activate:apply",
    "",
    "Behavior:",
    "  Defaults to a read-only plan. A required PostgreSQL recreation needs both --apply and --acknowledge-postgres-restart.",
    "  Requires enable-ready off-host S3 configuration, staged secret files, and the pinned pgBackRest image.",
    "  Runs a fresh encrypted logical backup plus isolated restore verification before recreating PostgreSQL.",
    "  Reuses the existing data volume and proves system identifier, volume identity, and application inventory continuity.",
    "  Creates and checks the pgBackRest stanza, forces a WAL archive, then creates a verified full base backup.",
    "  Never automatically rolls back or replaces the database volume after a failed activation.",
    "",
    "Exit codes:",
    "  0  Plan is valid, PITR is not configured, or activation and the first base backup completed.",
    "  1  Preflight, safety backup, restart, continuity, archive, or base-backup verification failed."
  ].join("\n"));
}

function numberArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, Math.floor(value))) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function parsePitrActivationArgs(args) {
  return {
    apply: args.includes("--apply"),
    acknowledgePostgresRestart: args.includes("--acknowledge-postgres-restart"),
    sourceContainer: stringArg(args, "--source-container", "foundry-platform-postgres"),
    evidenceDir: stringArg(args, "--evidence-dir", "artifacts/postgres-pitr"),
    timeoutMs: numberArg(args, "--timeout-minutes", DEFAULT_TIMEOUT_MS / 60_000, 5, 24 * 60) * 60_000,
    readyTimeoutMs: numberArg(args, "--ready-timeout-seconds", 300, 30, 1800) * 1000
  };
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

export async function writePitrActivationEvidence(root, evidenceDir, evidence) {
  const directory = resolve(root, evidenceDir);
  if (!inside(root, directory)) throw new Error("PITR evidence directory must resolve below the repository root");
  await mkdir(directory, { recursive: true });
  const timestamp = evidence.completedAt.replace(/[-:.TZ]/gu, "");
  const path = join(directory, `activation-${timestamp}.json`);
  const temporary = `${path}.partial-${process.pid}-${Date.now()}`;
  await writeFile(temporary, JSON.stringify(evidence, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    const handle = await open(temporary, "r+");
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) { await rm(temporary, { force: true }); throw error; }
  return path;
}

function activationPlan(config, source, options) {
  return {
    applied: false,
    pitrEnabled: true,
    stanza: config.stanza,
    sourceId: config.sourceId,
    sourceContainer: options.sourceContainer,
    dataVolume: source.dataVolume,
    databaseSystemId: source.systemId,
    restartRequired: !source.pitrActive,
    steps: source.pitrActive
      ? ["verify-live-continuity", "initialize-and-check-wal-archive", "create-and-verify-full-base-backup", "write-atomic-activation-evidence"]
      : ["fresh-encrypted-logical-backup-and-isolated-restore", "validate-compose-overlay", "recreate-postgres-only",
        "verify-volume-system-id-and-application-continuity", "initialize-and-check-wal-archive",
        "create-and-verify-full-base-backup", "write-atomic-activation-evidence"]
  };
}

function continuity(before, after) {
  const checks = [
    { name: "data_volume", expected: before.dataVolume, actual: after.dataVolume, matched: after.dataVolume === before.dataVolume },
    { name: "database_system_identifier", expected: before.systemId, actual: after.systemId, matched: after.systemId === before.systemId },
    { name: "application_tables", expected: `>=${before.applicationTables}`, actual: after.applicationTables, matched: after.applicationTables >= before.applicationTables },
    { name: "database_nonempty", expected: ">0", actual: after.databaseBytes, matched: after.databaseBytes > 0 },
    { name: "pitr_archive_active", expected: true, actual: after.pitrActive, matched: after.pitrActive === true }
  ];
  if (checks.some((item) => !item.matched)) throw new Error("PostgreSQL continuity verification failed after PITR activation");
  return checks;
}

export async function runPitrActivation(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const environment = dependencies.environment ?? process.env;
  await (dependencies.loadEnvironment ?? loadPitrEnvironment)(root, environment);
  const config = (dependencies.readConfig ?? readPitrConfig)(environment);
  if (!config.enabled) return { status: "not_configured", summary: { applied: false, pitrEnabled: false } };
  const preflight = await (dependencies.checkConfiguration ?? checkPitrConfiguration)({}, { root, environment, loadEnvironment: async () => undefined });
  if (preflight.status !== "ok") return { status: "critical", summary: { applied: false, pitrEnabled: true, preflight } };
  const runtime = (dependencies.createRuntime ?? createPitrActivationRuntime)({
    root,
    config,
    options,
    environment,
    verifiedImageId: preflight.summary.imageId
  }, dependencies.runtimeDependencies);
  let before;
  try { before = await runtime.inspectPostgres("activation-source-inspect"); }
  catch (error) { return { status: "critical", summary: { applied: false, error: error.message } }; }
  const plan = activationPlan(config, before, options);
  if (!options.apply) return { status: "planned", summary: plan };
  if (plan.restartRequired && !options.acknowledgePostgresRestart) {
    return { status: "critical", summary: { ...plan, error: "--apply requires --acknowledge-postgres-restart when PostgreSQL recreation is required" } };
  }

  const startedAt = new Date().toISOString();
  let safetyBackup;
  let after = before;
  let restartAttempted = false;
  let restartPerformed = false;
  try {
    if (plan.restartRequired) {
      safetyBackup = await (dependencies.runSafetyBackup ?? runBackupCycle)({}, { root, environment });
      if (safetyBackup.status !== "ok" || safetyBackup.outcome !== "completed" || safetyBackup.protection?.protectionReady !== true
        || !safetyBackup.backupPath || !safetyBackup.restoreEvidencePath) {
        throw new Error("fresh encrypted backup and isolated restore verification did not complete before restart");
      }
      await runtime.validateComposeOverlay();
      restartAttempted = true;
      await runtime.recreatePostgres();
      restartPerformed = true;
      await runtime.waitHealthy();
      after = await runtime.inspectPostgres("activation-post-restart-inspect");
    }
    const reconciliation = continuity(before, after);
    await runtime.initializeArchive(after.user);
    const baseBackup = await (dependencies.runBaseBackup ?? runPitrBaseBackup)({
      apply: true,
      container: options.sourceContainer,
      evidenceDir: options.evidenceDir,
      timeoutMs: options.timeoutMs
    }, dependencies.baseBackupDependencies ?? {});
    if (baseBackup.status !== "ok" || baseBackup.summary?.applied !== true || !baseBackup.summary?.backupIdentitySha256) {
      throw new Error("first verified pgBackRest full base backup did not complete after activation");
    }
    const completedAt = new Date().toISOString();
    const evidence = {
      kind: "platform_postgres_pitr_activation_evidence",
      version: 1,
      status: "ok",
      startedAt,
      completedAt,
      restartPerformed,
      sourceContainer: options.sourceContainer,
      dataVolume: after.dataVolume,
      databaseSystemId: after.systemId,
      previousImage: before.image,
      activeImage: after.image,
      activeImageId: after.imageId,
      verifiedImageContractSha256: preflight.summary.imageContractSha256,
      archiveMode: after.archiveMode,
      walLevel: after.walLevel,
      safetyBackup: safetyBackup ? {
        backupPath: safetyBackup.backupPath,
        restoreEvidencePath: safetyBackup.restoreEvidencePath,
        protectionReady: safetyBackup.protection.protectionReady
      } : undefined,
      baseBackupIdentitySha256: baseBackup.summary.backupIdentitySha256,
      baseBackupLabel: baseBackup.summary.backupLabel,
      baseBackupEvidencePath: baseBackup.summary.evidencePath,
      reconciliation
    };
    const evidencePath = await (dependencies.writeEvidence ?? writePitrActivationEvidence)(root, options.evidenceDir ?? "artifacts/postgres-pitr", evidence);
    return { status: "ok", summary: { applied: true, restartPerformed, archiveMode: after.archiveMode,
      backupIdentitySha256: evidence.baseBackupIdentitySha256, backupLabel: evidence.baseBackupLabel, evidencePath } };
  } catch (error) {
    return {
      status: "critical",
      summary: {
        applied: true,
        restartAttempted,
        restartPerformed,
        automaticRollbackPerformed: false,
        error: error instanceof Error ? error.message : String(error)
      }
    };
  }
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const report = await runPitrActivation(parsePitrActivationArgs(args));
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "critical") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
