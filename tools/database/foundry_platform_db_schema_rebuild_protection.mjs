import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";

const MAX_EVIDENCE_BYTES = 1024 * 1024;
const MAX_MANIFESTS = 1000;
const DEFAULT_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;
const SYSTEM_IDENTIFIER_PATTERN = /^\d{10,30}$/u;
const SHA256_PATTERN = /^[a-f0-9]{64}$/iu;
const TABLE_FINGERPRINT_PATTERN = /^\d+\|-?\d+\|-?\d+\|-?\d+\|-?\d+$/u;

function assertInside(candidate, directory, label) {
  const child = resolve(candidate);
  const parent = resolve(directory);
  const relation = relative(parent, child);
  if (relation === "" || (!relation.startsWith("..") && !isAbsolute(relation))) return child;
  throw new Error(`${label} must stay inside ${parent}.`);
}

async function readBoundedJson(path, label) {
  const metadata = await stat(path);
  if (!metadata.isFile() || metadata.size <= 0 || metadata.size > MAX_EVIDENCE_BYTES) {
    throw new Error(`${label} must be a non-empty JSON file no larger than ${MAX_EVIDENCE_BYTES} bytes.`);
  }
  try {
    const contents = await readFile(path, "utf8");
    return JSON.parse(contents.startsWith("\uFEFF") ? contents.slice(1) : contents);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function parseFreshTimestamp(value, nowMs, maxAgeMs, label) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new Error(`${label} must contain a valid timestamp.`);
  if (timestamp > nowMs + FUTURE_SKEW_MS || nowMs - timestamp > maxAgeMs) {
    throw new Error(`${label} is outside the permitted freshness window.`);
  }
  return timestamp;
}

function assertFullReconciliation(evidence) {
  if (evidence.reconciliationScope !== "all-base-tables") {
    throw new Error("Schema rebuild protection requires all-base-tables reconciliation.");
  }
  if (evidence.reconciliationReference !== "backup-source-snapshot") {
    throw new Error("Schema rebuild protection requires backup-source-snapshot to isolated-restore reconciliation.");
  }
  if (evidence.fingerprintAlgorithm !== "row-jsonb-md5-sum-xor-v1") {
    throw new Error("Schema rebuild protection requires bounded table content fingerprints.");
  }
  if (!Number.isInteger(evidence.applicationTables) || evidence.applicationTables <= 0 || evidence.applicationTables > 2000) {
    throw new Error("Schema rebuild protection evidence has an invalid application table count.");
  }
  if (!Array.isArray(evidence.reconciliation) || evidence.reconciliation.length !== evidence.applicationTables) {
    throw new Error("Schema rebuild protection evidence must reconcile every application table.");
  }
  const names = new Set();
  for (const row of evidence.reconciliation) {
    if (!row || typeof row.name !== "string" || !row.name || names.has(row.name)
      || row.matched !== true || !Number.isSafeInteger(row.source) || row.source < 0
      || !Number.isSafeInteger(row.restored) || row.source !== row.restored
      || !TABLE_FINGERPRINT_PATTERN.test(row.sourceFingerprint)
      || row.sourceFingerprint !== row.restoredFingerprint
      || !row.sourceFingerprint.startsWith(`${row.source}|`)) {
      throw new Error("Schema rebuild protection evidence contains an invalid table reconciliation row.");
    }
    names.add(row.name);
  }
}

function manifestMatches(manifest, expected) {
  return manifest?.kind === "platform_postgres_backup_manifest"
    && manifest.target === "platform"
    && manifest.encrypted === true
    && manifest.encryptionFormat === "foundry-platform-backup-v1"
    && manifest.cipher === "aes-256-gcm"
    && manifest.protectionGrade === true
    && validSourceSnapshot(manifest.sourceSnapshot)
    && manifest.filename === expected.filename
    && String(manifest.sha256).toLowerCase() === expected.sha256
    && String(manifest.sourceDatabaseSystemIdentifier) === expected.sourceDatabaseSystemIdentifier;
}

function validSourceSnapshot(value) {
  if (!value || typeof value !== "object" || value.protocol !== "pg-export-snapshot-v1"
    || value.fingerprintAlgorithm !== "row-jsonb-md5-sum-xor-v1"
    || !Number.isInteger(value.applicationTables) || value.applicationTables <= 0 || value.applicationTables > 2000
    || !Array.isArray(value.tableFingerprints) || value.tableFingerprints.length !== value.applicationTables
    || !Number.isFinite(Date.parse(value.capturedAt))) return false;
  const names = new Set();
  return value.tableFingerprints.every((row) => row && typeof row.name === "string"
    && !names.has(row.name) && (names.add(row.name), true)
    && TABLE_FINGERPRINT_PATTERN.test(String(row.fingerprint ?? "")));
}

export async function verifySchemaRebuildProtection({ root, evidencePath, now = Date.now(), maxAgeMs = DEFAULT_MAX_AGE_MS }) {
  if (!root || !evidencePath) throw new Error("Schema rebuild protection requires root and evidencePath.");
  const backupDirectory = resolve(root, "backups", "postgres");
  const resolvedEvidencePath = assertInside(
    isAbsolute(evidencePath) ? evidencePath : resolve(root, evidencePath),
    backupDirectory,
    "Schema rebuild protection evidence"
  );
  const evidence = await readBoundedJson(resolvedEvidencePath, "Schema rebuild protection evidence");
  const verifiedAtMs = parseFreshTimestamp(evidence.verifiedAt, now, maxAgeMs, "Restore verification evidence");

  if (evidence.kind !== "foundry_postgres_restore_verification" || evidence.target !== "platform") {
    throw new Error("Schema rebuild protection requires platform PostgreSQL restore evidence.");
  }
  if (evidence.encrypted !== true || evidence.encryptionFormat !== "foundry-platform-backup-v1") {
    throw new Error("Schema rebuild protection requires an encrypted backup restore.");
  }
  if (evidence.networkMode !== "none" || evidence.publishedPorts !== 0 || evidence.storage !== "ephemeral-volume") {
    throw new Error("Schema rebuild protection requires an isolated, unpublished, ephemeral restore target.");
  }
  const sourceSystemId = String(evidence.sourceDatabaseSystemIdentifier ?? "");
  const restoredSystemId = String(evidence.restoredDatabaseSystemIdentifier ?? "");
  if (!SYSTEM_IDENTIFIER_PATTERN.test(sourceSystemId) || !SYSTEM_IDENTIFIER_PATTERN.test(restoredSystemId)) {
    throw new Error("Schema rebuild protection evidence has invalid PostgreSQL system identifiers.");
  }
  if (sourceSystemId === restoredSystemId) {
    throw new Error("Schema rebuild protection requires a separately initialized restore cluster.");
  }
  assertFullReconciliation(evidence);

  if (!SHA256_PATTERN.test(String(evidence.sha256 ?? ""))) {
    throw new Error("Schema rebuild protection evidence has an invalid backup digest.");
  }
  const backupPath = assertInside(
    isAbsolute(evidence.backup) ? evidence.backup : resolve(root, evidence.backup),
    backupDirectory,
    "Protected PostgreSQL backup"
  );
  if (!backupPath.toLowerCase().endsWith(".dump.enc")) {
    throw new Error("Schema rebuild protection requires an encrypted .dump.enc backup.");
  }
  const backupMetadata = await stat(backupPath);
  if (!backupMetadata.isFile() || backupMetadata.size <= 0) throw new Error("Protected PostgreSQL backup is empty or missing.");
  const expectedSha = String(evidence.sha256).toLowerCase();
  const actualSha = await sha256File(backupPath);
  if (actualSha !== expectedSha) throw new Error("Protected PostgreSQL backup digest does not match restore evidence.");

  const filenames = (await readdir(backupDirectory))
    .filter((name) => /^backup-manifest-.*\.json$/u.test(name))
    .sort()
    .reverse();
  if (filenames.length > MAX_MANIFESTS) throw new Error("Too many PostgreSQL backup manifests to verify safely.");
  let matchingManifest;
  let matchingManifestPath;
  for (const filename of filenames) {
    const manifestPath = resolve(backupDirectory, filename);
    const manifest = await readBoundedJson(manifestPath, "PostgreSQL backup manifest");
    if (manifestMatches(manifest, {
      filename: basename(backupPath),
      sha256: expectedSha,
      sourceDatabaseSystemIdentifier: sourceSystemId
    })) {
      matchingManifest = manifest;
      matchingManifestPath = manifestPath;
      break;
    }
  }
  if (!matchingManifest) throw new Error("No matching encrypted PostgreSQL backup manifest was found.");
  const manifestFingerprints = matchingManifest.sourceSnapshot.tableFingerprints;
  for (let index = 0; index < manifestFingerprints.length; index += 1) {
    const manifestRow = manifestFingerprints[index];
    const evidenceRow = evidence.reconciliation[index];
    if (manifestRow.name !== evidenceRow.name || manifestRow.fingerprint !== evidenceRow.sourceFingerprint) {
      throw new Error("Restore verification evidence does not match its backup-source snapshot manifest.");
    }
  }
  const createdAtMs = parseFreshTimestamp(matchingManifest.createdAt, now, maxAgeMs, "PostgreSQL backup manifest");
  if (createdAtMs > verifiedAtMs + FUTURE_SKEW_MS) {
    throw new Error("PostgreSQL backup manifest is newer than its restore verification evidence.");
  }

  return Object.freeze({
    verified: true,
    evidencePath: resolvedEvidencePath,
    backupPath,
    manifestPath: matchingManifestPath,
    backupSha256: actualSha,
    backupBytes: backupMetadata.size,
    sourceDatabaseSystemIdentifier: sourceSystemId,
    restoredDatabaseSystemIdentifier: restoredSystemId,
    applicationTables: evidence.applicationTables,
    reconciliation: Object.freeze(evidence.reconciliation.map((row) => Object.freeze({
      name: row.name,
      source: row.source,
      restored: row.restored,
      sourceFingerprint: row.sourceFingerprint,
      restoredFingerprint: row.restoredFingerprint,
      matched: row.matched
    }))),
    verifiedAt: new Date(verifiedAtMs).toISOString()
  });
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function tableFingerprintSql(schema, table) {
  const qualified = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
  return `select count(*)::text as row_count,
    coalesce(sum((('x'||substr(md5(to_jsonb(t)::text),1,16))::bit(64)::bigint)::numeric),0)::text as sum_hi,
    coalesce(sum((('x'||substr(md5(to_jsonb(t)::text),17,16))::bit(64)::bigint)::numeric),0)::text as sum_lo,
    coalesce(bit_xor((('x'||substr(md5(to_jsonb(t)::text),1,16))::bit(64)::bigint)),0)::text as xor_hi,
    coalesce(bit_xor((('x'||substr(md5(to_jsonb(t)::text),17,16))::bit(64)::bigint)),0)::text as xor_lo
    from ${qualified} as t`;
}

function fingerprintRow(row) {
  return [row?.row_count, row?.sum_hi, row?.sum_lo, row?.xor_hi, row?.xor_lo].map(String).join("|");
}

export async function lockAndVerifyCurrentRebuildState(client, protection) {
  if (protection?.verified !== true || !Array.isArray(protection.reconciliation)) {
    throw new Error("Current PostgreSQL rebuild state requires verified full-table reconciliation evidence.");
  }
  const inventory = await client.query(
    `select table_schema, table_name
       from information_schema.tables
      where table_type = 'BASE TABLE'
        and table_schema not in ('pg_catalog', 'information_schema')
      order by table_schema, table_name`
  );
  if (!Array.isArray(inventory.rows) || inventory.rows.length <= 0 || inventory.rows.length > 2000) {
    throw new Error("Current PostgreSQL rebuild table inventory is invalid.");
  }
  const names = inventory.rows.map((row) => `${row.table_schema}.${row.table_name}`);
  const expectedNames = protection.reconciliation.map((row) => row.name);
  if (names.length !== expectedNames.length || names.some((name, index) => name !== expectedNames[index])) {
    throw new Error("Current PostgreSQL table inventory changed after backup verification; refusing rebuild.");
  }
  const lockTargets = inventory.rows.map((row) => `${quoteIdentifier(row.table_schema)}.${quoteIdentifier(row.table_name)}`);
  await client.query("set local lock_timeout = '30s'");
  await client.query(`lock table ${lockTargets.join(", ")} in access exclusive mode`);

  const identity = await client.query("select system_identifier::text as system_identifier from pg_control_system()");
  if (String(identity.rows?.[0]?.system_identifier ?? "") !== protection.sourceDatabaseSystemIdentifier) {
    throw new Error("Current PostgreSQL system identifier changed after backup verification; refusing rebuild.");
  }
  for (let index = 0; index < inventory.rows.length; index += 1) {
    const row = inventory.rows[index];
    const result = await client.query(tableFingerprintSql(row.table_schema, row.table_name));
    const fingerprint = fingerprintRow(result.rows?.[0]);
    if (!TABLE_FINGERPRINT_PATTERN.test(fingerprint) || fingerprint !== protection.reconciliation[index].sourceFingerprint) {
      throw new Error(`Current PostgreSQL table content changed after backup verification for ${names[index]}; refusing rebuild.`);
    }
  }
  return { lockedTables: names.length, sourceDatabaseSystemIdentifier: protection.sourceDatabaseSystemIdentifier };
}
