import { open, readdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const JSON_MAX_BYTES = 1024 * 1024;
const ANCHOR_IDS = Object.freeze([
  "ontology_published_at",
  "object_index_indexed_at",
  "schema_applied_at"
]);

function normalizedSha256(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/iu.test(value) ? value.toUpperCase() : undefined;
}

function normalizedTimestamp(value) {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function parseContinuityAnchors(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  if (value.version !== 1 || value.capturedFrom !== "restored-backup-snapshot" || !Array.isArray(value.anchors)) return undefined;
  const anchors = new Map();
  for (const entry of value.anchors) {
    if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || anchors.has(entry.id)) return undefined;
    const normalized = normalizedTimestamp(entry.value);
    if (!ANCHOR_IDS.includes(entry.id) || normalized === undefined) return undefined;
    anchors.set(entry.id, normalized);
  }
  if (anchors.size !== ANCHOR_IDS.length || ANCHOR_IDS.some((id) => !anchors.has(id))) return undefined;
  return Object.fromEntries(ANCHOR_IDS.map((id) => [id, anchors.get(id)]));
}

export function compareContinuityAnchors(previous, current) {
  const checks = ANCHOR_IDS.map((id) => {
    const prior = previous[id];
    const next = current[id];
    const matched = prior === null || (next !== null && Date.parse(next) >= Date.parse(prior));
    return { id, previous: prior, current: next, matched };
  });
  return { matched: checks.every((check) => check.matched), checks };
}

function backupTimestamp(name) {
  const match = /^foundry_platform-(\d{8})-(\d{6})\.dump(?:\.enc)?$/u.exec(name);
  if (!match) return undefined;
  const [, day, clock] = match;
  const timestamp = Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}T${clock.slice(0, 2)}:${clock.slice(2, 4)}:${clock.slice(4, 6)}Z`);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

async function readBoundedJson(path) {
  const info = await stat(path);
  if (info.size <= 0 || info.size > JSON_MAX_BYTES) throw new Error(`Backup continuity JSON must be between 1 and ${JSON_MAX_BYTES} bytes`);
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(buffer, 0, info.size, 0);
    if (bytesRead !== info.size) throw new Error("Backup continuity JSON changed while it was read");
    return JSON.parse(buffer.toString("utf8").replace(/^\uFEFF/u, ""));
  } finally {
    await handle.close();
  }
}

export function validContinuityAssessment(value) {
  if (!value || typeof value !== "object" || value.version !== 1 || value.matched !== true) return false;
  if (value.status !== "verified" || !Array.isArray(value.checks)) return false;
  return value.checks.every((item) => item && typeof item === "object" && item.matched === true);
}

function validRestoreEvidence(value, manifestHashes, requireAssessment = false) {
  if (!value || typeof value !== "object" || !Array.isArray(value.reconciliation) || value.reconciliation.length === 0) return undefined;
  if (!value.reconciliation.every((item) => item && typeof item === "object" && item.matched === true)) return undefined;
  const backup = typeof value.backup === "string" ? basename(value.backup) : "";
  const sha256 = normalizedSha256(value.sha256);
  const anchors = parseContinuityAnchors(value.continuityAnchors);
  const manifestHash = manifestHashes.get(backup);
  if (!backup || !sha256 || !anchors || !manifestHash || manifestHash !== sha256) return undefined;
  if (requireAssessment && !validContinuityAssessment(value.continuity)) return undefined;
  return { backup, timestamp: backupTimestamp(backup), anchors };
}

function validBaseline(value, manifestHashes, retainedNames) {
  if (!value || typeof value !== "object" || value.kind !== "platform_postgres_backup_continuity_baseline" || value.version !== 1) return undefined;
  if (typeof value.reason !== "string" || value.reason.trim().length < 8 || !normalizedTimestamp(value.approvedAt)) return undefined;
  const backup = typeof value.backup === "string" ? basename(value.backup) : "";
  const sha256 = normalizedSha256(value.sha256);
  const anchors = parseContinuityAnchors(value.continuityAnchors);
  const timestamp = backupTimestamp(backup);
  if (!backup || !sha256 || !anchors || timestamp === undefined) return undefined;
  if (manifestHashes.has(backup)) {
    if (manifestHashes.get(backup) !== sha256) return undefined;
  } else {
    // An approved baseline carries the anchors established before the backup was retired.
    // A retained backup or manifest still needs its original matching manifest digest.
    const expectedManifest = backup.replace(/^foundry_platform-(\d{8}-\d{6})\.dump(?:\.enc)?$/u, "backup-manifest-$1.json");
    if (retainedNames.has(backup) || retainedNames.has(expectedManifest)) return undefined;
  }
  return { backup, timestamp, anchors };
}

async function trustedManifestHashes(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const hashes = new Map();
  for (const entry of entries.filter((item) => item.isFile() && /^backup-manifest-.*\.json$/u.test(item.name))) {
    try {
      const manifest = await readBoundedJson(resolve(directory, entry.name));
      const filename = typeof manifest.filename === "string" ? basename(manifest.filename) : "";
      const hash = normalizedSha256(manifest.sha256);
      if (!filename || !hash) continue;
      const existing = hashes.get(filename);
      hashes.set(filename, existing === undefined || existing === hash ? hash : null);
    } catch {
      continue;
    }
  }
  return hashes;
}

async function continuityReferences(directory, manifests) {
  const entries = await readdir(directory, { withFileTypes: true });
  const retainedNames = new Set(entries.map((entry) => entry.name));
  const references = [];
  for (const entry of entries.filter((item) => item.isFile() && /^restore-verification-.*\.json$/u.test(item.name))) {
    try {
      const evidence = validRestoreEvidence(await readBoundedJson(resolve(directory, entry.name)), manifests, true);
      if (evidence && evidence.timestamp !== undefined) references.push(evidence);
    } catch {
      continue;
    }
  }
  for (const entry of entries.filter((item) => item.isFile()
    && (item.name === "platform-postgres-continuity-baseline.json"
      || /^platform-postgres-continuity-reset-baseline-\d{8}T\d{6}\.json$/u.test(item.name)))) {
    const baseline = validBaseline(await readBoundedJson(resolve(directory, entry.name)), manifests, retainedNames);
    if (!baseline || baseline.timestamp === undefined) {
      throw new Error(`PostgreSQL continuity baseline ${entry.name} is malformed or is not bound to a trusted manifest`);
    }
    references.push(baseline);
  }
  return references.sort((left, right) => right.timestamp - left.timestamp);
}

export async function checkBackupContinuityReferences(directory) {
  const manifests = await trustedManifestHashes(directory);
  const [latest] = await continuityReferences(directory, manifests);
  if (!latest) throw new Error("PostgreSQL backup continuity requires an approved baseline or a previously verified restore.");
  return { status: "reference_available", backup: latest.backup };
}

export async function assessBackupContinuity(candidatePath) {
  const candidate = await readBoundedJson(candidatePath);
  const directory = dirname(candidatePath);
  const manifests = await trustedManifestHashes(directory);
  const current = validRestoreEvidence(candidate, manifests);
  if (!current || current.timestamp === undefined) throw new Error("Candidate restore evidence is not bound to a trusted manifest and complete continuity anchors");
  const previous = (await continuityReferences(directory, manifests)).find((reference) => reference.timestamp < current.timestamp);
  if (!previous) {
    return { version: 1, status: "baseline_required", matched: false, previousBackup: null, checks: [] };
  }
  const comparison = compareContinuityAnchors(previous.anchors, current.anchors);
  return {
    version: 1,
    status: comparison.matched ? "verified" : "regressed",
    matched: comparison.matched,
    previousBackup: previous.backup,
    checks: comparison.checks
  };
}

export async function approveBackupContinuityBaseline(evidencePath, reason) {
  if (typeof reason !== "string" || reason.trim().length < 8) throw new Error("Baseline approval requires a meaningful reason of at least 8 characters");
  const path = resolve(evidencePath);
  const directory = dirname(path);
  const manifests = await trustedManifestHashes(directory);
  const raw = await readBoundedJson(path);
  const evidence = validRestoreEvidence(raw, manifests);
  if (!evidence || raw.continuity?.status !== "baseline_required") throw new Error("Baseline approval requires trusted baseline-required restore evidence");
  const baseline = {
    kind: "platform_postgres_backup_continuity_baseline",
    version: 1,
    approvedAt: new Date().toISOString(),
    reason: reason.trim(),
    backup: evidence.backup,
    sha256: normalizedSha256(raw.sha256),
    continuityAnchors: raw.continuityAnchors
  };
  const output = resolve(directory, "platform-postgres-continuity-baseline.json");
  await writeFile(output, `${JSON.stringify(baseline, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  return { output, baseline };
}

function validAuthorizedResetEvidence(value, manifests) {
  const evidence = validRestoreEvidence(value, manifests);
  if (!evidence || value.kind !== "foundry_postgres_restore_verification" || value.target !== "platform"
    || value.encrypted !== true || value.reconciliationScope !== "all-base-tables"
    || value.reconciliationReference !== "backup-source-snapshot"
    || value.fingerprintAlgorithm !== "row-jsonb-md5-sum-xor-v1"
    || !Number.isInteger(value.applicationTables) || value.applicationTables <= 0
    || value.reconciliation.length !== value.applicationTables
    || value.continuity?.status !== "regressed" || value.continuity?.matched !== false) return undefined;
  return evidence;
}

export async function approveBackupContinuityResetBaseline(
  evidencePath,
  reason,
  { acknowledgeContinuityRegression = false, now = new Date() } = {}
) {
  if (acknowledgeContinuityRegression !== true) {
    throw new Error("Reset baseline approval requires acknowledgeContinuityRegression=true");
  }
  if (typeof reason !== "string" || reason.trim().length < 8) {
    throw new Error("Reset baseline approval requires a meaningful reason of at least 8 characters");
  }
  const path = resolve(evidencePath);
  const directory = dirname(path);
  const manifests = await trustedManifestHashes(directory);
  const raw = await readBoundedJson(path);
  const evidence = validAuthorizedResetEvidence(raw, manifests);
  if (!evidence) {
    throw new Error("Reset baseline approval requires trusted, fully reconciled regressed restore evidence");
  }
  const approvedAt = now.toISOString();
  const baseline = {
    kind: "platform_postgres_backup_continuity_baseline",
    version: 1,
    approvalKind: "authorized_data_reset",
    approvedAt,
    reason: reason.trim(),
    evidence: basename(path),
    backup: evidence.backup,
    sha256: normalizedSha256(raw.sha256),
    continuityAnchors: raw.continuityAnchors
  };
  const stamp = approvedAt.replace(/[-:]/gu, "").replace(/\.\d{3}Z$/u, "");
  const output = resolve(directory, `platform-postgres-continuity-reset-baseline-${stamp}.json`);
  await writeFile(output, `${JSON.stringify(baseline, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  return { output, baseline };
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--preflight-directory") {
    if (args.length !== 2) throw new Error("Usage: node platform_postgres_backup_continuity.mjs --preflight-directory <backup-directory>");
    console.log(JSON.stringify(await checkBackupContinuityReferences(resolve(args[1]))));
    return;
  }
  if (args[0] === "approve-baseline") {
    const evidenceIndex = args.indexOf("--evidence");
    const reasonIndex = args.indexOf("--reason");
    const evidence = evidenceIndex >= 0 ? args[evidenceIndex + 1] : undefined;
    const reason = reasonIndex >= 0 ? args[reasonIndex + 1] : undefined;
    if (!evidence || !reason) throw new Error("Usage: node platform_postgres_backup_continuity.mjs approve-baseline --evidence <path> --reason <reason>");
    console.log(JSON.stringify(await approveBackupContinuityBaseline(evidence, reason)));
    return;
  }
  if (args[0] === "approve-reset-baseline") {
    const evidenceIndex = args.indexOf("--evidence");
    const reasonIndex = args.indexOf("--reason");
    const evidence = evidenceIndex >= 0 ? args[evidenceIndex + 1] : undefined;
    const reason = reasonIndex >= 0 ? args[reasonIndex + 1] : undefined;
    const acknowledged = args.includes("--acknowledge-continuity-regression");
    if (!evidence || !reason || !acknowledged) {
      throw new Error("Usage: node platform_postgres_backup_continuity.mjs approve-reset-baseline --evidence <path> --reason <reason> --acknowledge-continuity-regression");
    }
    console.log(JSON.stringify(await approveBackupContinuityResetBaseline(evidence, reason, {
      acknowledgeContinuityRegression: true
    })));
    return;
  }
  const candidateIndex = args.indexOf("--candidate");
  const candidate = candidateIndex >= 0 ? args[candidateIndex + 1] : undefined;
  if (!candidate) throw new Error("Usage: node platform_postgres_backup_continuity.mjs --candidate <restore-evidence-candidate.json>");
  const result = await assessBackupContinuity(resolve(candidate));
  console.log(JSON.stringify(result));
  if (!result.matched) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
