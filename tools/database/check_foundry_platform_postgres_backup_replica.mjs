import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  createBackupReplicaS3Client,
  loadBackupReplicaEnvironment,
  readBackupReplicaS3Config,
  readLatestVerifiedBackupSet,
  readVerifiedBackupReplicaReceipt
} from "./platform_postgres_backup_replica_s3.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

const HOUR_MS = 60 * 60 * 1000;
const MAX_EVIDENCE_BYTES = 1024 * 1024;
const MAX_DIRECTORY_ENTRIES = 10_000;

function printHelp() {
  console.log([
    "Foundry PostgreSQL off-host backup replica status",
    "",
    "Usage:",
    "  npm run docker:backup:replica:status",
    "  npm run docker:backup:replica:status:strict",
    "  npm run docker:backup:replica:status -- --local-only --max-age-hours 24",
    "",
    "Behavior:",
    "  Reads bounded local evidence for the latest restore-verified encrypted backup.",
    "  By default downloads only the small immutable remote completion receipt and verifies its SHA-256.",
    "  Never uploads, deletes, overwrites, or downloads the backup payload.",
    "  Never reports offHostReady unless the current remote receipt is verified.",
    "",
    "Exit codes:",
    "  0  Check completed; with --strict, the latest off-host replica is ready.",
    "  1  Configuration/evidence/remote verification failed or strict readiness was not met."
  ].join("\n"));
}

function numberArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

export function parseBackupReplicaStatusArgs(args) {
  return {
    strict: args.includes("--strict"),
    remote: !args.includes("--local-only"),
    maxAgeMs: numberArg(args, "--max-age-hours", 24, 1, 720) * HOUR_MS,
    clockSkewToleranceMs: numberArg(args, "--clock-skew-tolerance-minutes", DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS / 60_000, 1, 60) * 60_000,
    allowInsecureEndpoint: args.includes("--allow-insecure-endpoint"),
    allowLoopbackEndpoint: args.includes("--allow-loopback-endpoint")
  };
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function readBoundedJson(path) {
  const metadata = await stat(path);
  if (!metadata.isFile() || metadata.size <= 0 || metadata.size > MAX_EVIDENCE_BYTES) {
    throw new Error(`backup replica evidence must be between 1 and ${MAX_EVIDENCE_BYTES} bytes`);
  }
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/u, ""));
}

function validSha(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/iu.test(value) ? value.toUpperCase() : undefined;
}

function validateEvidence(evidence, config, backupSet) {
  if (evidence?.kind !== "platform_postgres_backup_replica_evidence" || evidence.version !== 1) return undefined;
  const receipt = evidence.receipt;
  if (receipt?.kind !== "platform_postgres_backup_replica_receipt" || receipt.version !== 1) return undefined;
  if (receipt.backend !== "s3" || receipt.bucket !== config.bucket || receipt.sourceId !== config.sourceId) return undefined;
  if (receipt.backupFilename !== backupSet.backup.filename || validSha(receipt.backupSha256) !== backupSet.backup.sha256) return undefined;
  if (!receipt.key || !validSha(receipt.sha256)) return undefined;
  const uploaded = Array.isArray(evidence.uploaded) ? evidence.uploaded : [];
  const ids = uploaded.map((item) => item?.id);
  if (JSON.stringify(ids) !== JSON.stringify(["backup", "manifest", "restore-verification", "receipt"])) return undefined;
  const receiptUpload = uploaded.at(-1);
  if (receiptUpload.key !== receipt.key || validSha(receiptUpload.sha256) !== validSha(receipt.sha256)) return undefined;
  const completedAtMs = Date.parse(evidence.completedAt ?? "");
  if (!Number.isFinite(completedAtMs)) return undefined;
  return { evidence, receipt, completedAtMs };
}

async function latestMatchingEvidence(root, directory, config, backupSet) {
  if (!inside(root, directory)) throw new Error("backup replica evidence directory escapes the repository");
  const entries = await readdir(directory, { withFileTypes: true });
  if (entries.length > MAX_DIRECTORY_ENTRIES) throw new Error(`backup directory exceeds ${MAX_DIRECTORY_ENTRIES} entries`);
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^replica-receipt-\d+\.json$/u.test(entry.name)) continue;
    try {
      const path = join(directory, entry.name);
      const validated = validateEvidence(await readBoundedJson(path), config, backupSet);
      if (validated) candidates.push({ ...validated, path });
    } catch { /* malformed evidence cannot establish readiness */ }
  }
  return candidates.sort((left, right) => right.completedAtMs - left.completedAtMs)[0];
}

function finding(severity, code, message) {
  return { severity, code, message };
}

export async function checkBackupReplicaStatus(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const now = dependencies.now?.() ?? new Date();
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const config = (dependencies.readConfig ?? readBackupReplicaS3Config)(dependencies.environment ?? process.env, options);
  if (!config.configured) {
    return {
      checkedAt: new Date(nowMs).toISOString(),
      status: "attention",
      summary: {
        configured: false,
        configurationStatus: "not_configured",
        offHostReady: false,
        findings: [finding("attention", "backup_replica_not_configured", "dedicated off-host backup replica storage is not configured")]
      }
    };
  }
  const backupSet = await (dependencies.readBackupSet ?? readLatestVerifiedBackupSet)(root);
  const local = await (dependencies.readLocalEvidence ?? latestMatchingEvidence)(root, backupSet.directory, config, backupSet);
  const findings = [];
  if (!local) findings.push(finding("critical", "backup_replica_evidence_missing", "latest restore-verified encrypted backup has no matching replica completion evidence"));
  const age = local ? normalizeEvidenceAge(local.completedAtMs, nowMs, {
    clockSkewToleranceMs: options.clockSkewToleranceMs ?? DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS
  }) : undefined;
  const ageMs = age?.ageMs;
  if (age && !age.clockSkewCompliant) {
    findings.push(finding("critical", "backup_replica_clock_skew_detected", "latest off-host replica completion time is too far in the future"));
  } else if (Number.isFinite(ageMs) && ageMs > (options.maxAgeMs ?? 24 * HOUR_MS)) {
    findings.push(finding("critical", "backup_replica_evidence_stale", "latest off-host backup replica exceeded its maximum age"));
  }
  let remote;
  let remoteError;
  if (local && options.remote !== false) {
    const client = dependencies.client ?? createBackupReplicaS3Client(config);
    try {
      remote = await (dependencies.readRemoteReceipt ?? readVerifiedBackupReplicaReceipt)(client, config, local.receipt);
      if (remote.receipt.backupFilename !== backupSet.backup.filename || validSha(remote.receipt.backupSha256) !== backupSet.backup.sha256) {
        throw new Error("remote receipt does not identify the latest verified backup");
      }
    } catch (error) {
      remoteError = error instanceof Error ? error.message : String(error);
      findings.push(finding("critical", "backup_replica_remote_receipt_invalid", remoteError));
    } finally {
      if (!dependencies.client) client.destroy();
    }
  } else if (local) {
    findings.push(finding("attention", "backup_replica_remote_receipt_not_checked", "local-only mode cannot establish current off-host readiness"));
  }
  const remoteReceiptVerified = Boolean(remote);
  const offHostReady = Boolean(local) && remoteReceiptVerified && !findings.some((item) => item.severity === "critical");
  const status = offHostReady && findings.length === 0 ? "ok" : findings.some((item) => item.severity === "critical") ? "critical" : "attention";
  return {
    checkedAt: new Date(nowMs).toISOString(),
    status,
    summary: {
      configured: true,
      configurationStatus: "configured",
      backend: "s3",
      bucket: config.bucket,
      sourceId: config.sourceId,
      latestBackupFilename: backupSet.backup.filename,
      latestBackupSha256: backupSet.backup.sha256,
      localEvidencePresent: Boolean(local),
      localEvidencePath: local?.path,
      completedAt: local?.evidence.completedAt,
      ageMs,
      futureSkewMs: age?.futureSkewMs,
      clockSkewToleranceMs: age?.clockSkewToleranceMs ?? options.clockSkewToleranceMs ?? DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
      clockSkewCompliant: age?.clockSkewCompliant ?? false,
      remoteChecked: options.remote !== false,
      remoteReceiptVerified,
      remoteReceiptKey: local?.receipt.key,
      remoteReceiptBytes: remote?.bytes,
      offHostReady,
      remoteError,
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
  const options = parseBackupReplicaStatusArgs(args);
  const root = resolve(resolveRepoRoot(process.cwd()));
  await loadBackupReplicaEnvironment(root);
  const report = await checkBackupReplicaStatus(options, { root });
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
