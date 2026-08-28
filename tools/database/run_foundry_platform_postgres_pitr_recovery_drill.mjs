import { randomBytes } from "node:crypto";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  checkPitrConfiguration,
  loadPitrEnvironment,
  readPitrConfig
} from "./check_foundry_platform_postgres_pitr_config.mjs";
import { readPitrEvidence } from "./check_foundry_platform_postgres_pitr_readiness.mjs";
import { createPitrRecoveryDrillRuntime } from "./platform_postgres_pitr_recovery_drill_runtime.mjs";

const DEFAULT_TIMEOUT_MS = 2 * 60 * 60 * 1000;

function printHelp() {
  console.log([
    "Foundry PostgreSQL isolated pgBackRest point-in-time recovery drill",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:drill",
    "  npm run docker:backup:pitr:drill:apply",
    "",
    "Behavior:",
    "  Defaults to a read-only plan. Apply requires both --apply and --acknowledge-source-probe.",
    "  Writes a uniquely named before/after WAL probe to the source, archives it, and removes the probe.",
    "  Restores the matching pgBackRest base backup to the timestamp between the two probe commits.",
    "  Uses a dedicated temporary container, volume, and network with no published ports.",
    "  Reconciles system identity, recovery promotion, target-boundary markers, and application tables.",
    "  Writes evidence only after the source probe and every isolated Docker resource are removed.",
    "  Never restores into, replaces, stops, restarts, or recreates the source PostgreSQL container or volume.",
    "",
    "Exit codes:",
    "  0  Plan is valid, PITR is not configured, or the isolated drill completed with evidence.",
    "  1  Configuration, archive, restore, reconciliation, RTO evidence, or cleanup failed."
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

export function parsePitrRecoveryDrillArgs(args) {
  return {
    apply: args.includes("--apply"),
    acknowledgeSourceProbe: args.includes("--acknowledge-source-probe"),
    sourceContainer: stringArg(args, "--source-container", "foundry-platform-postgres"),
    evidenceDir: stringArg(args, "--evidence-dir", "artifacts/postgres-pitr"),
    timeoutMs: numberArg(args, "--timeout-minutes", DEFAULT_TIMEOUT_MS / 60_000, 5, 24 * 60) * 60_000,
    readyTimeoutMs: numberArg(args, "--ready-timeout-seconds", 300, 30, 1800) * 1000,
    targetRtoMinutes: numberArg(args, "--target-rto-minutes", 15, 1, 1440)
  };
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

function matchingBaseBackup(evidence, config) {
  const backup = evidence.baseBackups?.find((item) => item.method === "pgbackrest"
    && item.stanza === config.stanza && item.sourceId === config.sourceId);
  if (!backup || backup.status !== "ok" || backup.repositoryType !== "s3"
    || backup.repositoryCipher !== "aes-256-cbc" || backup.repositoryVerified !== true
    || backup.manifestVerified !== true || backup.offHostVerified !== true
    || !backup.backupLabel || !backup.databaseSystemId || !/^[A-F0-9]{64}$/u.test(backup.backupIdentitySha256 ?? "")) {
    throw new Error("no verified encrypted pgBackRest base backup matches the configured stanza and source");
  }
  return backup;
}

export function pitrRecoveryDrillPlan(config, baseBackup, options = {}) {
  return {
    sourceContainer: options.sourceContainer ?? "foundry-platform-postgres",
    stanza: config.stanza,
    sourceId: config.sourceId,
    backupLabel: baseBackup.backupLabel,
    backupIdentitySha256: baseBackup.backupIdentitySha256,
    repositoryType: "s3",
    repositoryEncryption: "aes-256-cbc",
    targetRtoMinutes: options.targetRtoMinutes ?? 15,
    sourceMutation: "unique bounded WAL boundary probe, removed before restore",
    restoreIsolation: "dedicated temporary container, volume, and egress-only network; zero published ports",
    steps: [
      "inspect-source-pitr-identity",
      "write-before-and-after-boundary-probe",
      "force-and-verify-wal-archive",
      "remove-and-verify-source-probe",
      "create-isolated-resources",
      "restore-selected-base-backup-to-target-time",
      "start-with-zero-published-ports",
      "reconcile-target-boundary-and-database-identity",
      "remove-and-verify-all-isolated-resources",
      "write-atomic-recovery-evidence"
    ]
  };
}

export async function writePitrRecoveryDrillEvidence(root, evidenceDir, evidence) {
  const directory = resolve(root, evidenceDir);
  if (!inside(root, directory)) throw new Error("PITR evidence directory must resolve below the repository root");
  await mkdir(directory, { recursive: true });
  const timestamp = evidence.completedAt.replace(/[-:.TZ]/gu, "");
  const path = join(directory, `recovery-drill-${timestamp}.json`);
  const temporary = `${path}.partial-${process.pid}-${Date.now()}`;
  await writeFile(temporary, JSON.stringify(evidence, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    const handle = await open(temporary, "r+");
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) { await rm(temporary, { force: true }); throw error; }
  return path;
}

function failureReport(error, applied, cleanup) {
  return {
    status: "critical",
    summary: {
      applied,
      error: error instanceof Error ? error.message : String(error),
      sourceProbeCleanupVerified: cleanup.sourceProbe,
      isolatedResourceCleanupVerified: cleanup.resources
    }
  };
}

export async function runPitrRecoveryDrill(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const environment = dependencies.environment ?? process.env;
  await (dependencies.loadEnvironment ?? loadPitrEnvironment)(root, environment);
  const config = (dependencies.readConfig ?? readPitrConfig)(environment);
  if (!config.enabled) return { status: "not_configured", summary: { applied: false, pitrEnabled: false } };
  const preflight = await (dependencies.checkConfiguration ?? checkPitrConfiguration)({}, { root, environment, loadEnvironment: async () => undefined });
  if (preflight.status !== "ok") return { status: "critical", summary: { applied: false, pitrEnabled: true, preflight } };
  const availableEvidence = await (dependencies.readEvidence ?? readPitrEvidence)(root, options.evidenceDir ?? "artifacts/postgres-pitr");
  let baseBackup;
  try { baseBackup = matchingBaseBackup(availableEvidence, config); }
  catch (error) { return failureReport(error, false, { sourceProbe: false, resources: false }); }
  const plan = pitrRecoveryDrillPlan(config, baseBackup, options);
  if (!options.apply) return { status: "planned", summary: { applied: false, pitrEnabled: true, ...plan } };
  if (!options.acknowledgeSourceProbe) {
    return failureReport(new Error("--apply requires --acknowledge-source-probe"), false, { sourceProbe: false, resources: false });
  }

  const suffix = (dependencies.createSuffix ?? (() => randomBytes(6).toString("hex")))();
  if (!/^[a-f0-9]{12}$/u.test(suffix)) return failureReport(new Error("PITR drill resource suffix is invalid"), false, { sourceProbe: false, resources: false });
  const runtime = (dependencies.createRuntime ?? createPitrRecoveryDrillRuntime)({
    root,
    config,
    options,
    suffix,
    verifiedImageId: preflight.summary.imageId
  }, dependencies.runtimeDependencies);
  let sourceProbeCreated = false;
  let sourceProbeCleaned = false;
  let isolatedResourcesCreated = false;
  let drillTargetsVerified = false;
  let isolatedResourcesCleaned = false;
  let probe;
  let isolation;
  let recovered;
  let recoveryStartedAt;
  let recoveryCompletedAt;
  let primaryError;

  try {
    const source = await runtime.inspectSource();
    if (String(source.systemId) !== String(baseBackup.databaseSystemId)) throw new Error("live database system identifier does not match the selected base backup");
    await runtime.verifyDrillTargetsAvailable();
    drillTargetsVerified = true;
    sourceProbeCreated = true;
    probe = await runtime.createBoundaryProbe();
    await runtime.archiveBoundaryProbe();
    await runtime.cleanupSourceProbe();
    sourceProbeCleaned = true;
    recoveryStartedAt = Date.now();
    await runtime.createIsolatedResources();
    isolatedResourcesCreated = true;
    await runtime.restoreBaseBackup(baseBackup);
    await runtime.startRecoveryContainer();
    isolation = await runtime.inspectIsolation();
    recovered = await runtime.reconcile(baseBackup, isolation);
    recoveryCompletedAt = Date.now();
  } catch (error) {
    primaryError = error;
  } finally {
    if (sourceProbeCreated && !sourceProbeCleaned) {
      try { await runtime.cleanupSourceProbe(); sourceProbeCleaned = true; }
      catch (error) { primaryError ??= error; }
    }
    if (isolatedResourcesCreated || drillTargetsVerified) {
      try {
        await runtime.cleanupIsolatedResources();
        await runtime.verifyCleanup();
        isolatedResourcesCleaned = true;
      } catch (error) { primaryError ??= error; }
    }
  }

  if (primaryError) return failureReport(primaryError, true, { sourceProbe: sourceProbeCleaned, resources: isolatedResourcesCleaned });
  if (!sourceProbeCleaned || !isolatedResourcesCleaned || !probe || !isolation || !recovered) {
    return failureReport(new Error("PITR drill did not establish complete cleanup and reconciliation evidence"), true, { sourceProbe: sourceProbeCleaned, resources: isolatedResourcesCleaned });
  }
  const durationSeconds = Math.round(((recoveryCompletedAt - recoveryStartedAt) / 1000) * 1000) / 1000;
  const targetRtoSeconds = options.targetRtoMinutes * 60;
  const completedAt = new Date().toISOString();
  const reconciliation = [
    ...recovered.reconciliation,
    { name: "source_probe_cleanup", expected: true, actual: sourceProbeCleaned, matched: sourceProbeCleaned },
    { name: "isolated_resource_cleanup", expected: true, actual: isolatedResourcesCleaned, matched: isolatedResourcesCleaned }
  ];
  const evidence = {
    kind: "platform_postgres_pitr_recovery_drill_evidence",
    version: 1,
    status: "ok",
    method: "pgbackrest",
    completedAt,
    baseBackupIdentitySha256: baseBackup.backupIdentitySha256,
    baseBackupLabel: baseBackup.backupLabel,
    databaseSystemId: baseBackup.databaseSystemId,
    targetTime: probe.targetTime,
    recoveredThrough: probe.targetTime,
    lastReplayedTransactionAt: recovered.lastReplayedTransactionAt,
    recoveredTimeline: recovered.recoveredTimeline,
    durationSeconds,
    targetRtoSeconds,
    rtoMet: durationSeconds <= targetRtoSeconds,
    sourceProbe: { beforeMarkerAt: probe.beforeMarkerAt, targetTime: probe.targetTime, afterMarkerAt: probe.afterMarkerAt, cleaned: true },
    isolation: true,
    networkMode: "dedicated-egress-only",
    publishedPorts: 0,
    storage: "ephemeral-volume",
    cleanupVerified: true,
    applicationTables: recovered.applicationTables,
    reconciliation
  };
  const evidencePath = await (dependencies.writeEvidence ?? writePitrRecoveryDrillEvidence)(root, options.evidenceDir ?? "artifacts/postgres-pitr", evidence);
  return {
    status: "ok",
    summary: {
      applied: true,
      pitrEnabled: true,
      backupLabel: baseBackup.backupLabel,
      backupIdentitySha256: baseBackup.backupIdentitySha256,
      targetTime: probe.targetTime,
      durationSeconds,
      targetRtoSeconds,
      rtoMet: evidence.rtoMet,
      applicationTables: evidence.applicationTables,
      cleanupVerified: true,
      evidencePath
    }
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const report = await runPitrRecoveryDrill(parsePitrRecoveryDrillArgs(args));
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "critical") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
