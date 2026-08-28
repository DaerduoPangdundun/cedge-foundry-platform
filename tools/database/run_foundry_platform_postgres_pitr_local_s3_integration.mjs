import { randomBytes } from "node:crypto";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  createPitrLocalS3IntegrationRuntime,
  PITR_INTEGRATION_MC_IMAGE,
  PITR_INTEGRATION_MINIO_IMAGE
} from "./platform_postgres_pitr_local_s3_integration_runtime.mjs";
import { PITR_IMAGE } from "./check_foundry_platform_postgres_pitr_config.mjs";

const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

function printHelp() {
  console.log([
    "Foundry PostgreSQL local S3-compatible pgBackRest integration drill",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:integration",
    "  npm run docker:backup:pitr:integration:apply",
    "",
    "Behavior:",
    "  Defaults to a non-mutating plan and requires --yes to create temporary Docker resources.",
    "  Runs pinned MinIO, PostgreSQL, and mc images on a dedicated network with no published ports.",
    "  Uses a short-lived self-signed TLS certificate trusted only by the temporary pgBackRest configuration.",
    "  Executes real WAL archiving, encrypted full backup, target-time restore, and before/after boundary reconciliation.",
    "  Removes every temporary container, volume, network, certificate, and configuration before writing evidence.",
    "  Local S3-compatible evidence is test-only and never establishes off-host or production PITR readiness.",
    "",
    "Exit codes:",
    "  0  Plan emitted or the complete integration drill passed with cleanup evidence.",
    "  1  Docker, TLS, archive, backup, restore, reconciliation, repository inventory, or cleanup failed."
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

export function parsePitrLocalS3IntegrationArgs(args) {
  return {
    apply: args.includes("--yes"),
    evidenceDir: stringArg(args, "--evidence-dir", "artifacts/postgres-pitr-integration"),
    timeoutMs: numberArg(args, "--timeout-minutes", DEFAULT_TIMEOUT_MS / 60_000, 5, 120) * 60_000,
    readyTimeoutMs: numberArg(args, "--ready-timeout-seconds", 120, 30, 900) * 1000
  };
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

export function pitrLocalS3IntegrationPlan(options = {}) {
  return {
    applied: false,
    localOnly: true,
    establishesProductionReadiness: false,
    evidenceDir: options.evidenceDir ?? "artifacts/postgres-pitr-integration",
    images: {
      postgres: PITR_IMAGE,
      minio: PITR_INTEGRATION_MINIO_IMAGE,
      mc: PITR_INTEGRATION_MC_IMAGE
    },
    isolation: "dedicated network, ephemeral containers and volumes, zero published ports",
    steps: [
      "verify-resource-names-available",
      "generate-short-lived-minio-tls-certificate",
      "start-pinned-minio-and-create-bucket",
      "start-pinned-postgresql-with-real-wal-archive",
      "create-encrypted-full-pgbackrest-backup",
      "archive-before-and-after-target-markers",
      "restore-selected-backup-to-target-time",
      "reconcile-seed-before-marker-after-marker-system-id-and-isolation",
      "verify-encrypted-repository-object-inventory",
      "remove-and-verify-all-temporary-resources",
      "write-local-only-atomic-evidence"
    ]
  };
}

export async function writePitrLocalS3IntegrationEvidence(root, evidenceDir, evidence) {
  const directory = resolve(root, evidenceDir);
  if (!inside(root, directory)) throw new Error("local PITR integration evidence directory must resolve below the repository root");
  await mkdir(directory, { recursive: true });
  const timestamp = evidence.completedAt.replace(/[-:.TZ]/gu, "");
  const path = join(directory, `local-s3-integration-${timestamp}.json`);
  const temporary = `${path}.partial-${process.pid}-${Date.now()}`;
  await writeFile(temporary, JSON.stringify(evidence, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    const handle = await open(temporary, "r+");
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) { await rm(temporary, { force: true }); throw error; }
  return path;
}

export async function runPitrLocalS3Integration(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const plan = pitrLocalS3IntegrationPlan(options);
  if (!options.apply) return { status: "planned", summary: plan };
  const suffix = (dependencies.createSuffix ?? (() => randomBytes(5).toString("hex")))();
  if (!/^[a-f0-9]{10}$/u.test(suffix)) return { status: "critical", summary: { applied: false, localOnly: true, error: "integration resource suffix is invalid" } };
  const runtime = (dependencies.createRuntime ?? createPitrLocalS3IntegrationRuntime)({ root, options, suffix }, dependencies.runtimeDependencies);
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  let cleanupVerified = false;
  let baseBackup;
  let boundary;
  let recovered;
  let repository;
  let primaryError;
  try {
    await runtime.verifyTargetsAvailable();
    await runtime.prepareFiles();
    await runtime.createResources();
    await runtime.startMinio();
    await runtime.startSource();
    baseBackup = await runtime.takeBaseBackup();
    boundary = await runtime.createRecoveryBoundary();
    await runtime.restoreAtTarget(baseBackup, boundary);
    recovered = await runtime.reconcile(baseBackup, boundary);
    repository = await runtime.repositoryInventory();
  } catch (error) {
    primaryError = error;
    if (typeof runtime.diagnostics === "function") {
      try {
        const diagnostics = await runtime.diagnostics();
        if (diagnostics) primaryError = new Error(`${error instanceof Error ? error.message : String(error)}; diagnostics: ${diagnostics}`);
      } catch { /* cleanup remains authoritative even when diagnostics are unavailable */ }
    }
  } finally {
    try {
      await runtime.cleanup();
      await runtime.verifyCleanup();
      cleanupVerified = true;
    } catch (error) { primaryError ??= error; }
  }
  if (primaryError || !cleanupVerified || !baseBackup || !boundary || !recovered || !repository) {
    return {
      status: "critical",
      summary: {
        applied: true,
        localOnly: true,
        establishesProductionReadiness: false,
        cleanupVerified,
        error: primaryError instanceof Error ? primaryError.message : String(primaryError ?? "integration evidence incomplete")
      }
    };
  }
  const completedAt = new Date().toISOString();
  const evidence = {
    kind: "platform_postgres_pitr_local_s3_integration_evidence",
    version: 1,
    status: "ok",
    localOnly: true,
    establishesOffHostReadiness: false,
    establishesProductionReadiness: false,
    startedAt,
    completedAt,
    durationSeconds: Math.round(((Date.now() - startedMs) / 1000) * 1000) / 1000,
    images: plan.images,
    transport: { type: "s3-compatible", tls: true, certificate: "short-lived self-signed test CA", uriStyle: "path" },
    repositoryEncryption: "aes-256-cbc",
    backupLabel: baseBackup.backupLabel,
    backupType: baseBackup.backupType,
    chainFullBackupLabel: baseBackup.chainFullBackupLabel,
    backupChain: baseBackup.backupChain,
    policySelections: baseBackup.policySelections,
    capacity: baseBackup.capacity,
    storageAmplification: {
      actualRepositoryBytesAfterChain: baseBackup.backupChain.at(-1).repositoryTotalBytes,
      threeFullBackupEquivalentBytes: baseBackup.backupChain[0].repositoryTotalBytes * 3,
      savedRatioVersusThreeFull: Math.max(0, 1 - baseBackup.backupChain.at(-1).repositoryTotalBytes
        / (baseBackup.backupChain[0].repositoryTotalBytes * 3))
    },
    databaseSystemId: baseBackup.databaseSystemId,
    archiveStart: baseBackup.archiveStart,
    archiveStop: baseBackup.archiveStop,
    targetTime: boundary.targetTime,
    beforeMarkerAt: boundary.beforeMarkerAt,
    afterMarkerAt: boundary.afterMarkerAt,
    lastReplayedTransactionAt: recovered.lastReplayedTransactionAt,
    recoveredTimeline: recovered.timeline,
    repository,
    reconciliation: recovered.checks,
    isolation: { publishedPorts: 0, dedicatedNetwork: true, ephemeralVolumes: true },
    cleanupVerified: true
  };
  const evidencePath = await (dependencies.writeEvidence ?? writePitrLocalS3IntegrationEvidence)(root, options.evidenceDir ?? plan.evidenceDir, evidence);
  return { status: "ok", summary: { applied: true, localOnly: true, establishesProductionReadiness: false,
    backupLabel: evidence.backupLabel, targetTime: evidence.targetTime, repositoryObjects: repository.objectCount,
    durationSeconds: evidence.durationSeconds, cleanupVerified: true, evidencePath } };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const report = await runPitrLocalS3Integration(parsePitrLocalS3IntegrationArgs(args));
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "critical") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
