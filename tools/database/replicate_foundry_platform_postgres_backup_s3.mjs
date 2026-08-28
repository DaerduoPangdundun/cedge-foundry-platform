import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  backupReplicaLimits,
  loadBackupReplicaEnvironment,
  readBackupReplicaS3Config,
  readLatestVerifiedBackupSet,
  replicateVerifiedBackupSet,
  writeBackupReplicaEvidence
} from "./platform_postgres_backup_replica_s3.mjs";

function printHelp() {
  console.log([
    "Foundry PostgreSQL encrypted off-host S3 backup replication",
    "",
    "Usage:",
    "  npm run docker:backup:replica:s3",
    "  npm run docker:backup:replica:s3:apply",
    "  npm run docker:backup:replica:s3 -- --strict",
    "",
    "Behavior:",
    "  Defaults to a read-only plan and never uploads without --apply.",
    "  Requires dedicated PLATFORM_POSTGRES_BACKUP_REPLICA_* credentials and source identity.",
    "  Rejects loopback or insecure endpoints unless explicitly allowed for a test environment.",
    "  Uploads only the latest encrypted backup with matching manifest and successful restore evidence.",
    "  Uses immutable conditional writes, bounded multipart uploads, and full SHA-256 download verification.",
    "  Writes the remote completion receipt last, then records local evidence atomically.",
    "",
    "Exit codes:",
    "  0  Plan is valid, or --apply completed and verified the off-host replica.",
    "  1  Configuration/evidence/upload verification failed; --strict also rejects not-configured state."
  ].join("\n"));
}

function numberArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

export function parseBackupReplicaArgs(args) {
  return {
    apply: args.includes("--apply"),
    strict: args.includes("--strict"),
    allowInsecureEndpoint: args.includes("--allow-insecure-endpoint"),
    allowLoopbackEndpoint: args.includes("--allow-loopback-endpoint"),
    multipartThresholdBytes: Math.floor(numberArg(args, "--multipart-threshold-mib", backupReplicaLimits.defaultMultipartThresholdBytes / 1024 ** 2, 5, 5120) * 1024 ** 2),
    partBytes: Math.floor(numberArg(args, "--part-mib", backupReplicaLimits.defaultPartBytes / 1024 ** 2, 5, 5120) * 1024 ** 2)
  };
}

export async function runBackupReplicaCommand(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const config = (dependencies.readConfig ?? readBackupReplicaS3Config)(dependencies.environment ?? process.env, options);
  if (!config.configured) {
    return {
      checkedAt: dependencies.now?.() ?? new Date().toISOString(),
      status: "not_configured",
      summary: { configured: false, offHostReady: false, applied: false }
    };
  }
  const backupSet = await (dependencies.readBackupSet ?? readLatestVerifiedBackupSet)(root);
  if (!options.apply) {
    return {
      checkedAt: dependencies.now?.() ?? new Date().toISOString(),
      status: "planned",
      summary: {
        configured: true,
        offHostReady: false,
        applied: false,
        backend: "s3",
        bucket: config.bucket,
        sourceId: config.sourceId,
        backupFilename: backupSet.backup.filename,
        backupBytes: backupSet.backup.bytes,
        restoreVerifiedAt: backupSet.verification.verifiedAt,
        multipart: backupSet.backup.bytes >= options.multipartThresholdBytes
      }
    };
  }
  const report = await (dependencies.replicate ?? replicateVerifiedBackupSet)(root, config, options, {
    ...(dependencies.client ? { client: dependencies.client } : {}),
    ...(dependencies.now ? { now: dependencies.now } : {}),
    readBackupSet: async () => backupSet
  });
  const evidencePath = await (dependencies.writeEvidence ?? writeBackupReplicaEvidence)(report);
  return {
    checkedAt: report.completedAt,
    status: "ok",
    summary: {
      configured: true,
      offHostReady: true,
      applied: true,
      backend: "s3",
      bucket: config.bucket,
      sourceId: config.sourceId,
      backupFilename: report.receipt.backupFilename,
      backupSha256: report.receipt.backupSha256,
      restoreVerifiedAt: report.receipt.restoreVerifiedAt,
      remoteReceiptKey: report.receipt.key,
      uploadedObjects: report.uploaded.length,
      uploadedBytes: report.uploaded.reduce((sum, item) => sum + Number(item.bytes ?? 0), 0),
      reusedObjects: report.uploaded.filter((item) => item.reused).length,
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
  const options = parseBackupReplicaArgs(args);
  const root = resolve(resolveRepoRoot(process.cwd()));
  await loadBackupReplicaEnvironment(root);
  const report = await runBackupReplicaCommand(options, { root });
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
