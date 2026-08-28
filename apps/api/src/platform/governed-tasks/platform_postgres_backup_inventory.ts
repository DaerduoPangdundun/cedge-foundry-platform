import { createHash } from "node:crypto";
import type { Stats } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { basename, relative, resolve, sep } from "node:path";
import type {
  PlatformPostgresBackupInventoryResponse,
  PlatformPostgresBackupPolicy,
  PlatformPostgresBackupVerification
} from "#shared";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

const DEFAULT_POLICY_PATH = "config/platform-postgres-backup-policy.json";
export const PLATFORM_POSTGRES_BACKUP_JSON_MAX_BYTES = 1024 * 1024;
export const PLATFORM_POSTGRES_BACKUP_DIRECTORY_MAX_ENTRIES = 10_000;
export const PLATFORM_POSTGRES_BACKUP_CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1_000;
export const PLATFORM_POSTGRES_BACKUP_STAT_CONCURRENCY = 8;

interface PlatformPostgresBackupInventoryDependencies {
  statFile?: (path: string) => Promise<Stats>;
}

interface RestoreEvidence {
  kind?: unknown;
  target?: unknown;
  verifiedAt?: unknown;
  backup?: unknown;
  sha256?: unknown;
  applicationTables?: unknown;
  networkMode?: unknown;
  publishedPorts?: unknown;
  storage?: unknown;
  encrypted?: unknown;
  durationSeconds?: unknown;
  sourceDatabaseBytes?: unknown;
  restoredDatabaseBytes?: unknown;
  reconciliation?: unknown;
  reconciliationScope?: unknown;
  reconciliationReference?: unknown;
  fingerprintAlgorithm?: unknown;
  sourceDatabaseSystemIdentifier?: unknown;
  restoredDatabaseSystemIdentifier?: unknown;
  continuity?: unknown;
}

export async function readPlatformPostgresBackupInventory(
  appRoot: string,
  policyPath = DEFAULT_POLICY_PATH,
  now = new Date(),
  dependencies: PlatformPostgresBackupInventoryDependencies = {}
): Promise<PlatformPostgresBackupInventoryResponse> {
  const root = resolve(appRoot);
  const policyFile = safeChildPath(root, policyPath);
  const policy = parsePlatformPostgresBackupPolicy(parseJson(await readBoundedJsonFile(policyFile)));
  const directory = safeChildPath(root, policy.directory);
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  if (entries.length > PLATFORM_POSTGRES_BACKUP_DIRECTORY_MAX_ENTRIES) {
    throw new Error(
      `PostgreSQL backup directory exceeds ${PLATFORM_POSTGRES_BACKUP_DIRECTORY_MAX_ENTRIES} entries`
    );
  }
  const evidenceFiles = entries.filter((entry) => entry.isFile() && /^restore-verification-.*\.json$/u.test(entry.name));
  const manifestFiles = entries.filter((entry) => entry.isFile() && /^backup-manifest-.*\.json$/u.test(entry.name));
  const manifestHashes = new Map<string, string | null>();
  for (const entry of manifestFiles) {
    try {
      const manifest = parseJson(await readBoundedJsonFile(resolve(directory, entry.name))) as Record<string, unknown>;
      const filename = typeof manifest.filename === "string" ? basename(manifest.filename) : "";
      const sha256 = normalizedSha256(manifest.sha256);
      if (!filename || !sha256 || manifest.kind !== "platform_postgres_backup_manifest"
        || manifest.target !== "platform" || manifest.encrypted !== true
        || manifest.encryptionFormat !== "foundry-platform-backup-v1"
        || manifest.protectionGrade !== true || !validSourceSnapshot(manifest.sourceSnapshot)) continue;
      const existing = manifestHashes.get(filename);
      manifestHashes.set(filename, existing === undefined || existing === sha256 ? sha256 : null);
    } catch {
      continue;
    }
  }
  const evidenceByBackup = new Map<string, PlatformPostgresBackupVerification>();
  for (const entry of evidenceFiles) {
    try {
      const raw = parseJson(await readBoundedJsonFile(resolve(directory, entry.name))) as RestoreEvidence;
      const evidence = restoreEvidence(raw, relativePath(root, resolve(directory, entry.name)));
      const backupName = typeof raw.backup === "string" ? basename(raw.backup) : "";
      if (!backupName || !evidence) continue;
      const previous = evidenceByBackup.get(backupName);
      if (!previous || previous.verifiedAt < evidence.verifiedAt) evidenceByBackup.set(backupName, evidence);
    } catch {
      continue;
    }
  }
  const backupEntries = entries
    .filter((entry) => entry.isFile() && /^foundry_platform-.*\.dump(?:\.enc)?$/u.test(entry.name));
  const statFile = dependencies.statFile ?? stat;
  const backupFiles = await mapWithConcurrency(
    backupEntries,
    PLATFORM_POSTGRES_BACKUP_STAT_CONCURRENCY,
    async (entry) => {
      const path = resolve(directory, entry.name);
      return { entry, path, info: await statFile(path) };
    }
  );
  backupFiles.sort((left, right) => right.info.mtimeMs - left.info.mtimeMs);
  const verifiedHashes = new Map<string, string>();
  for (const { entry, path } of backupFiles) {
    const manifestHash = manifestHashes.get(entry.name) ?? undefined;
    const candidateVerification = evidenceByBackup.get(entry.name);
    if (!manifestHash || !candidateVerification
      || candidateVerification.sha256.toUpperCase() !== manifestHash) continue;
    verifiedHashes.set(entry.name, await sha256File(path));
  }
  const nowMs = now.getTime();
  const backups = backupFiles.map(({ entry, path, info }, index) => {
    const manifestHash = manifestHashes.get(entry.name) ?? undefined;
    const candidateVerification = evidenceByBackup.get(entry.name);
    const actualSha256 = verifiedHashes.get(entry.name);
    const verification = candidateVerification && manifestHash === actualSha256
      && candidateVerification.sha256.toUpperCase() === actualSha256
      ? candidateVerification
      : undefined;
    const sha256 = manifestHash === actualSha256 ? actualSha256 : undefined;
    const ageDays = Math.max(0, (nowMs - info.mtimeMs) / 86_400_000);
    const retentionEligible = index >= policy.retainCount
      && ageDays >= policy.maxAgeDays
      && (!policy.requireVerificationBeforeDelete || Boolean(verification?.allMatched && verification.continuityMatched));
    return {
      filename: entry.name,
      relativePath: relativePath(root, path),
      bytes: info.size,
      createdAt: info.mtime.toISOString(),
      encrypted: entry.name.endsWith(".dump.enc"),
      verified: Boolean(verification?.allMatched),
      ...(sha256 ? { sha256 } : {}),
      retentionEligible,
      ...(verification ? { verification } : {})
    };
  });
  const latestBackup = backups[0];
  const rawBackupAgeMs = latestBackup ? nowMs - Date.parse(latestBackup.createdAt) : null;
  const backupAgeHours = rawBackupAgeMs === null ? null : Math.max(0, rawBackupAgeMs / 3_600_000);
  const backupFutureSkewHours = rawBackupAgeMs === null ? null : Math.max(0, -rawBackupAgeMs / 3_600_000);
  const latestVerification = latestBackup?.verification;
  const latestRestoreDurationSeconds = latestVerification?.durationSeconds ?? null;
  const rawRestoreAgeMs = latestVerification ? nowMs - Date.parse(latestVerification.verifiedAt) : null;
  const restoreEvidenceFutureSkewHours = rawRestoreAgeMs === null ? null : Math.max(0, -rawRestoreAgeMs / 3_600_000);
  const clockSkewCompliant = (rawBackupAgeMs === null || rawBackupAgeMs >= -PLATFORM_POSTGRES_BACKUP_CLOCK_SKEW_TOLERANCE_MS)
    && (rawRestoreAgeMs === null || rawRestoreAgeMs >= -PLATFORM_POSTGRES_BACKUP_CLOCK_SKEW_TOLERANCE_MS);
  const verifiedCount = backups.filter((backup) => backup.verified).length;
  const plaintextCount = backups.filter((backup) => !backup.encrypted).length;
  const rpoCompliant = clockSkewCompliant && latestBackup?.verified === true
    && backupAgeHours !== null && backupAgeHours <= policy.targetRpoHours;
  const rtoCompliant = latestRestoreDurationSeconds === null
    ? null
    : clockSkewCompliant && latestRestoreDurationSeconds <= policy.targetRtoMinutes * 60;
  const minimumVerifiedCopiesMet = verifiedCount >= policy.minimumVerifiedCopies;
  const encryptionCompliant = !policy.requireEncryptedBackups || plaintextCount === 0;
  const latestContinuityStatus = latestVerification?.continuityStatus ?? null;
  const continuityCompliant = latestVerification?.continuityMatched === true;
  return {
    ok: true,
    kind: "platform_postgres_backup_inventory",
    generatedAt: now.toISOString(),
    policy,
    summary: {
      total: backups.length,
      verified: verifiedCount,
      unverified: backups.length - verifiedCount,
      encrypted: backups.filter((backup) => backup.encrypted).length,
      plaintext: plaintextCount,
      retentionEligible: backups.filter((backup) => backup.retentionEligible).length,
      totalBytes: backups.reduce((total, backup) => total + backup.bytes, 0),
      latestBackupAt: latestBackup?.createdAt ?? null,
      backupAgeHours,
      backupFutureSkewHours,
      rpoCompliant,
      latestRestoreVerifiedAt: latestVerification?.verifiedAt ?? null,
      latestRestoreDurationSeconds,
      restoreEvidenceFutureSkewHours,
      clockSkewCompliant,
      rtoCompliant,
      minimumVerifiedCopiesMet,
      encryptionCompliant,
      latestContinuityStatus,
      continuityCompliant,
      protectionReady: clockSkewCompliant && rpoCompliant && rtoCompliant === true
        && minimumVerifiedCopiesMet && encryptionCompliant && continuityCompliant
    },
    backups
  };
}

export function parsePlatformPostgresBackupPolicy(value: unknown): PlatformPostgresBackupPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("PostgreSQL backup policy must be an object");
  const policy = value as Record<string, unknown>;
  if (policy.kind !== "platform_postgres_backup_policy" || ![1, 2].includes(Number(policy.version))) throw new Error("PostgreSQL backup policy kind/version is invalid");
  if (typeof policy.directory !== "string" || !policy.directory.trim()) throw new Error("PostgreSQL backup policy directory is required");
  if (!Number.isInteger(policy.retainCount) || Number(policy.retainCount) < 1 || Number(policy.retainCount) > 365) throw new Error("PostgreSQL backup retainCount must be between 1 and 365");
  if (!Number.isInteger(policy.maxAgeDays) || Number(policy.maxAgeDays) < 1 || Number(policy.maxAgeDays) > 3_650) throw new Error("PostgreSQL backup maxAgeDays must be between 1 and 3650");
  if (typeof policy.requireVerificationBeforeDelete !== "boolean") throw new Error("PostgreSQL backup requireVerificationBeforeDelete must be boolean");
  const requireEncryptedBackups = policy.version === 1 ? true : policy.requireEncryptedBackups;
  const minimumVerifiedCopies = policy.version === 1 ? 1 : policy.minimumVerifiedCopies;
  const targetRpoHours = policy.version === 1 ? 24 : policy.targetRpoHours;
  const targetRtoMinutes = policy.version === 1 ? 15 : policy.targetRtoMinutes;
  if (typeof requireEncryptedBackups !== "boolean") throw new Error("PostgreSQL backup requireEncryptedBackups must be boolean");
  if (!Number.isInteger(minimumVerifiedCopies) || Number(minimumVerifiedCopies) < 1 || Number(minimumVerifiedCopies) > Number(policy.retainCount)) throw new Error("PostgreSQL backup minimumVerifiedCopies must be between 1 and retainCount");
  if (!Number.isInteger(targetRpoHours) || Number(targetRpoHours) < 1 || Number(targetRpoHours) > 168) throw new Error("PostgreSQL backup targetRpoHours must be between 1 and 168");
  if (!Number.isInteger(targetRtoMinutes) || Number(targetRtoMinutes) < 1 || Number(targetRtoMinutes) > 1_440) throw new Error("PostgreSQL backup targetRtoMinutes must be between 1 and 1440");
  return {
    directory: policy.directory.trim(),
    retainCount: Number(policy.retainCount),
    maxAgeDays: Number(policy.maxAgeDays),
    requireVerificationBeforeDelete: policy.requireVerificationBeforeDelete,
    requireEncryptedBackups,
    minimumVerifiedCopies: Number(minimumVerifiedCopies),
    targetRpoHours: Number(targetRpoHours),
    targetRtoMinutes: Number(targetRtoMinutes)
  };
}

function restoreEvidence(value: RestoreEvidence, evidencePath: string): PlatformPostgresBackupVerification | undefined {
  if (
    value.kind !== "foundry_postgres_restore_verification"
    || value.target !== "platform"
    || value.encrypted !== true
    || typeof value.verifiedAt !== "string"
    || !Number.isInteger(value.applicationTables) || Number(value.applicationTables) <= 0 || Number(value.applicationTables) > 2000
    || !Array.isArray(value.reconciliation)
    || value.reconciliationScope !== "all-base-tables"
    || value.reconciliationReference !== "backup-source-snapshot"
    || value.fingerprintAlgorithm !== "row-jsonb-md5-sum-xor-v1"
    || value.networkMode !== "none"
    || value.publishedPorts !== 0
    || value.storage !== "ephemeral-volume"
    || !/^\d{10,30}$/u.test(String(value.sourceDatabaseSystemIdentifier ?? ""))
    || !/^\d{10,30}$/u.test(String(value.restoredDatabaseSystemIdentifier ?? ""))
    || value.sourceDatabaseSystemIdentifier === value.restoredDatabaseSystemIdentifier
  ) return undefined;
  const verifiedAt = isoTimestamp(value.verifiedAt);
  const sha256 = normalizedSha256(value.sha256);
  if (!verifiedAt || !sha256) return undefined;
  const names = new Set<string>();
  const allMatched = value.reconciliation.length === Number(value.applicationTables) && value.reconciliation.every((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const row = entry as Record<string, unknown>;
    const name = String(row.name ?? "");
    const sourceFingerprint = String(row.sourceFingerprint ?? "");
    const restoredFingerprint = String(row.restoredFingerprint ?? "");
    if (!/^[A-Za-z_][A-Za-z0-9_$]*\.[A-Za-z_][A-Za-z0-9_$]*$/u.test(name) || names.has(name)) return false;
    names.add(name);
    return row.matched === true && Number.isSafeInteger(row.source) && Number(row.source) >= 0
      && row.source === row.restored && /^\d+\|-?\d+\|-?\d+\|-?\d+\|-?\d+$/u.test(sourceFingerprint)
      && sourceFingerprint === restoredFingerprint && sourceFingerprint.startsWith(`${row.source}|`);
  });
  if (!allMatched) return undefined;
  const continuity = restoreContinuity(value.continuity);
  return {
    verifiedAt,
    sha256,
    applicationTables: Number(value.applicationTables),
    reconciliationChecks: value.reconciliation.length,
    allMatched,
    networkMode: value.networkMode,
    publishedPorts: Number(value.publishedPorts),
    storage: value.storage,
    ...(typeof value.encrypted === "boolean" ? { encrypted: value.encrypted } : {}),
    ...(typeof value.durationSeconds === "number" && Number.isFinite(value.durationSeconds) && value.durationSeconds >= 0 ? { durationSeconds: value.durationSeconds } : {}),
    ...(typeof value.sourceDatabaseBytes === "number" && Number.isSafeInteger(value.sourceDatabaseBytes) && value.sourceDatabaseBytes >= 0 ? { sourceDatabaseBytes: value.sourceDatabaseBytes } : {}),
    ...(typeof value.restoredDatabaseBytes === "number" && Number.isSafeInteger(value.restoredDatabaseBytes) && value.restoredDatabaseBytes >= 0 ? { restoredDatabaseBytes: value.restoredDatabaseBytes } : {}),
    ...(continuity ? {
      continuityStatus: continuity.status,
      continuityMatched: continuity.matched,
      continuityChecks: continuity.checks
    } : {}),
    evidencePath
  };
}

function validSourceSnapshot(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const snapshot = value as Record<string, unknown>;
  if (snapshot.protocol !== "pg-export-snapshot-v1" || snapshot.fingerprintAlgorithm !== "row-jsonb-md5-sum-xor-v1"
    || !Number.isInteger(snapshot.applicationTables) || Number(snapshot.applicationTables) <= 0 || Number(snapshot.applicationTables) > 2000
    || !Array.isArray(snapshot.tableFingerprints) || snapshot.tableFingerprints.length !== Number(snapshot.applicationTables)
    || !isoTimestamp(String(snapshot.capturedAt ?? ""))) return false;
  const names = new Set<string>();
  return snapshot.tableFingerprints.every((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const row = entry as Record<string, unknown>;
    const name = String(row.name ?? "");
    if (!/^[A-Za-z_][A-Za-z0-9_$]*\.[A-Za-z_][A-Za-z0-9_$]*$/u.test(name) || names.has(name)) return false;
    names.add(name);
    return /^\d+\|-?\d+\|-?\d+\|-?\d+\|-?\d+$/u.test(String(row.fingerprint ?? ""));
  });
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  const handle = await open(path, "r");
  try {
    for await (const chunk of handle.createReadStream()) hash.update(chunk);
  } finally {
    await handle.close().catch(() => undefined);
  }
  return hash.digest("hex").toUpperCase();
}

function restoreContinuity(value: unknown): { status: "baseline_required" | "verified" | "regressed"; matched: boolean; checks: number } | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const continuity = value as { version?: unknown; status?: unknown; matched?: unknown; checks?: unknown };
  if (continuity.version !== 1 || !["baseline_required", "verified", "regressed"].includes(String(continuity.status)) || typeof continuity.matched !== "boolean" || !Array.isArray(continuity.checks)) return undefined;
  const allChecksMatched = continuity.checks.every((entry) => entry && typeof entry === "object" && (entry as { matched?: unknown }).matched === true);
  if ((continuity.status === "verified") !== (continuity.matched && allChecksMatched)) return undefined;
  if (continuity.status === "baseline_required" && (continuity.matched || continuity.checks.length !== 0)) return undefined;
  if (continuity.status === "regressed" && (continuity.matched || allChecksMatched)) return undefined;
  return {
    status: continuity.status as "baseline_required" | "verified" | "regressed",
    matched: continuity.matched,
    checks: continuity.checks.length
  };
}

function isoTimestamp(value: string): string | undefined {
  const normalized = value.replace(/(\.\d{3})\d+(Z)$/u, "$1$2");
  const time = Date.parse(normalized);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

function safeChildPath(root: string, child: string): string {
  const path = resolve(root, child);
  if (path !== root && !path.startsWith(`${root}${sep}`)) throw new Error("PostgreSQL backup path must stay inside the application root");
  return path;
}

function relativePath(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

function parseJson(source: string): unknown {
  return JSON.parse(source.replace(/^\uFEFF/u, "")) as unknown;
}

function normalizedSha256(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/iu.test(value)) return undefined;
  return value.toUpperCase();
}

async function readBoundedJsonFile(path: string): Promise<string> {
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0 || info.size > PLATFORM_POSTGRES_BACKUP_JSON_MAX_BYTES) {
      throw new Error(
        `PostgreSQL backup JSON file must be between 1 and ${PLATFORM_POSTGRES_BACKUP_JSON_MAX_BYTES} bytes`
      );
    }
    const body = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < body.length) {
      const { bytesRead } = await handle.read(body, offset, body.length - offset, offset);
      if (!bytesRead) throw new Error("PostgreSQL backup JSON file ended before its declared size");
      offset += bytesRead;
    }
    return body.toString("utf8");
  } finally {
    await handle.close();
  }
}
