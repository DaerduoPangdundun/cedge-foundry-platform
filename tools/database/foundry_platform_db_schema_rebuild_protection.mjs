import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";

import { validContinuityAssessment } from "./platform_postgres_backup_continuity.mjs";
import { parseSequenceInteger, validateSequenceResumeReport } from "./postgres_sequence_resume.mjs";

const MAX_EVIDENCE_BYTES = 1024 * 1024;
const MAX_MANIFESTS = 1000;
const DEFAULT_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;
const SYSTEM_IDENTIFIER_PATTERN = /^\d{10,30}$/u;
const DATABASE_OID_PATTERN = /^[1-9][0-9]{0,9}$/u;
const MAX_DATABASE_OID = 4294967295;
const SHA256_PATTERN = /^[a-f0-9]{64}$/iu;
const TABLE_FINGERPRINT_PATTERN = /^\d+\|-?\d+\|-?\d+\|-?\d+\|-?\d+$/u;

function assertInside(candidate, directory, label) {
  const child = resolve(candidate);
  const parent = resolve(directory);
  const relation = relative(parent, child);
  if (relation === "" || (!relation.startsWith("..") && !isAbsolute(relation))) return child;
  throw new Error(`${label} must stay inside ${parent}.`);
}

async function resolveProtectedFile(path, root, backupDirectory, canonicalDirectory, label) {
  const candidate = assertInside(resolve(root, path), backupDirectory, label);
  return assertInside(await realpath(candidate), canonicalDirectory, label);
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

function validSourceDatabaseBinding({ sourceDatabase, sourceDatabaseOid }) {
  return typeof sourceDatabase === "string" && sourceDatabase.trim() !== "" && !sourceDatabase.includes("\0")
    && typeof sourceDatabaseOid === "string" && DATABASE_OID_PATTERN.test(sourceDatabaseOid)
    && Number(sourceDatabaseOid) <= MAX_DATABASE_OID;
}

function isProtectionManifest(manifest, sourceSystemId) {
  return manifest?.kind === "platform_postgres_backup_manifest"
    && manifest.target === "platform"
    && manifest.encrypted === true
    && manifest.encryptionFormat === "foundry-platform-backup-v1"
    && manifest.cipher === "aes-256-gcm"
    && manifest.protectionGrade === true
    && validSourceSnapshot(manifest.sourceSnapshot)
    && String(manifest.sourceDatabaseSystemIdentifier) === sourceSystemId;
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
  const canonicalDirectory = await realpath(backupDirectory);
  const resolvedEvidencePath = await resolveProtectedFile(
    evidencePath, root, backupDirectory, canonicalDirectory,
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
  if (!validSourceDatabaseBinding(evidence)) {
    throw new Error("Schema rebuild protection requires restore evidence with the source database name and OID. Create and verify a new protection-grade backup.");
  }
  const { sourceDatabase, sourceDatabaseOid } = evidence;
  assertFullReconciliation(evidence);
  if (!validContinuityAssessment(evidence.continuity) || evidence.continuity.checks.length === 0) {
    throw new Error("Schema rebuild protection requires verified PostgreSQL business continuity with matching checks.");
  }
  const sequenceResume = validateSequenceResumeReport(evidence.sequenceResume);

  if (!SHA256_PATTERN.test(String(evidence.sha256 ?? ""))) {
    throw new Error("Schema rebuild protection evidence has an invalid backup digest.");
  }
  const backupPath = await resolveProtectedFile(
    evidence.backup, root, backupDirectory, canonicalDirectory,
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

  const bundleDirectory = dirname(backupPath);
  const backupFilename = basename(backupPath);
  const manifests = (await readdir(bundleDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /^backup-manifest-.*\.json$/u.test(entry.name));
  if (manifests.length > MAX_MANIFESTS) throw new Error("Too many PostgreSQL backup manifests to verify safely.");
  let matchingManifest;
  let matchingManifestPath;
  for (const entry of manifests) {
    const manifestPath = resolve(bundleDirectory, entry.name);
    const manifest = await readBoundedJson(manifestPath, "PostgreSQL backup manifest");
    if (manifest?.filename !== backupFilename || String(manifest.sha256).toLowerCase() !== expectedSha) continue;
    if (matchingManifest) {
      throw new Error("Refusing schema rebuild because more than one manifest matches the same PostgreSQL backup.");
    }
    matchingManifest = manifest;
    matchingManifestPath = manifestPath;
  }
  if (!isProtectionManifest(matchingManifest, sourceSystemId)) {
    throw new Error("No matching encrypted PostgreSQL backup manifest was found.");
  }
  if (matchingManifest.sourceDatabase !== sourceDatabase || matchingManifest.sourceDatabaseOid !== sourceDatabaseOid) {
    throw new Error("The backup manifest and restore evidence must agree on the source database name and OID. Create and verify a new protection-grade backup if either binding is missing.");
  }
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
    sourceDatabase,
    sourceDatabaseOid,
    sourceDatabaseSystemIdentifier: sourceSystemId,
    restoredDatabaseSystemIdentifier: restoredSystemId,
    applicationTables: evidence.applicationTables,
    sequenceResume,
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

async function assertCurrentSourceDatabase(client, protection) {
  const { rows } = await client.query(
    `select control.system_identifier::text as system_identifier,
            database.datname::text as database_name,
            database.oid::text as database_oid
       from pg_catalog.pg_control_system() as control
       join pg_catalog.pg_database as database on database.datname = pg_catalog.current_database()`
  );
  const identity = rows[0];
  if (identity?.system_identifier !== protection.sourceDatabaseSystemIdentifier) {
    throw new Error("Current PostgreSQL system identifier changed after backup verification; refusing rebuild.");
  }
  if (identity?.database_name !== protection.sourceDatabase || identity?.database_oid !== protection.sourceDatabaseOid) {
    throw new Error("Current PostgreSQL database name or OID differs from the verified backup source. Refusing rebuild.");
  }
}

async function assertCurrentSequenceResume(client, sequences) {
  for (const { sequence, table, column, nextValue } of sequences) {
    // Sequence evidence has already been validated as a qualified public identifier.
    const name = sequence.slice(sequence.indexOf(".") + 1);
    const relation = `"public".${quoteIdentifier(name.startsWith('"') ? name.slice(1, -1).replaceAll('""', '"') : name.toLowerCase())}`;
    const { rows } = await client.query(
      `select observed.last_value::text as last_value, observed.is_called,
              definition.seqincrement::text as increment, definition.seqmin::text as minimum,
              definition.seqmax::text as maximum, definition.seqcycle as cycles
         from ${relation} as observed
         join pg_catalog.pg_sequence as definition on definition.seqrelid = pg_catalog.to_regclass($1)
         join pg_catalog.pg_depend as ownership
           on ownership.classid = 'pg_catalog.pg_class'::regclass and ownership.objid = definition.seqrelid
          and ownership.refclassid = 'pg_catalog.pg_class'::regclass and ownership.deptype in ('a', 'i')
         join pg_catalog.pg_attribute as attribute
           on attribute.attrelid = ownership.refobjid and attribute.attnum = ownership.refobjsubid
          and attribute.attnum > 0 and not attribute.attisdropped
        where ownership.refobjid = pg_catalog.to_regclass($2) and attribute.attname::text = $3
          and (attribute.attidentity in ('a', 'd') or exists (
            select 1
              from pg_catalog.pg_attrdef as column_default
              join pg_catalog.pg_depend as default_dependency
                on default_dependency.classid = 'pg_catalog.pg_attrdef'::regclass
               and default_dependency.objid = column_default.oid
               and default_dependency.refclassid = 'pg_catalog.pg_class'::regclass
               and default_dependency.refobjid = definition.seqrelid
             where column_default.adrelid = attribute.attrelid and column_default.adnum = attribute.attnum
          ) or exists (
            -- Match the trigger-backed allocator verified by postgres_sequence_resume.sql.
            select 1
              from pg_catalog.pg_trigger as publication_trigger
              join pg_catalog.pg_proc as allocator on allocator.oid = publication_trigger.tgfoid
             where definition.seqrelid = pg_catalog.to_regclass('public.platform_object_index_publication_versions')
               and attribute.attrelid = pg_catalog.to_regclass('public.platform_object_index_snapshots')
               and attribute.attname = 'publication_version'
               and publication_trigger.tgrelid = attribute.attrelid
               and publication_trigger.tgenabled in ('O', 'A')
               and allocator.oid = pg_catalog.to_regprocedure('public.platform_version_object_index_publication()')
               and allocator.prolang = (select oid from pg_catalog.pg_language where lanname = 'plpgsql')
               and allocator.proconfig = array['search_path=pg_catalog, public']
               and replace(pg_catalog.pg_get_triggerdef(publication_trigger.oid), 'public.', '') =
                 'CREATE TRIGGER platform_object_index_publication_version BEFORE INSERT OR UPDATE OF is_latest '
                 || 'ON platform_object_index_snapshots FOR EACH ROW WHEN (new.is_latest) '
                 || 'EXECUTE FUNCTION platform_version_object_index_publication()'
               and btrim(regexp_replace(allocator.prosrc, '[[:space:]]+', ' ', 'g')) =
                 'begin new.publication_version := nextval(''public.platform_object_index_publication_versions''); return new; end;'
          ))`,
      [sequence, table, column]
    );
    if (rows.length !== 1) {
      throw new Error(`Current PostgreSQL sequence ${sequence} is missing its verified owning column or allocator.`);
    }
    const state = rows[0];
    const last = parseSequenceInteger(state.last_value);
    const increment = parseSequenceInteger(state.increment);
    const min = parseSequenceInteger(state.minimum);
    const max = parseSequenceInteger(state.maximum);
    if (last === undefined || min === undefined || max === undefined || min >= max || increment === undefined
      || increment <= 0n || state.cycles !== false || typeof state.is_called !== "boolean") {
      throw new Error(`Current PostgreSQL sequence ${sequence} has invalid allocation settings.`);
    }
    const next = state.is_called ? last + increment : last;
    if (last < min || last > max || next > max) {
      throw new Error(`Current PostgreSQL sequence ${sequence} is outside its allocation bounds.`);
    }
    if (next < BigInt(nextValue)) {
      throw new Error(`Current PostgreSQL sequence ${sequence} precedes the verified backup next value.`);
    }
  }
}

export async function lockAndVerifyCurrentRebuildState(client, protection) {
  if (protection?.verified !== true || !Array.isArray(protection.reconciliation)) {
    throw new Error("Current PostgreSQL rebuild state requires verified full-table reconciliation evidence.");
  }
  if (!validSourceDatabaseBinding(protection)) {
    throw new Error("Current PostgreSQL rebuild state requires evidence with the source database name and OID.");
  }
  const { sequences } = validateSequenceResumeReport(protection.sequenceResume);
  await assertCurrentSourceDatabase(client, protection);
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

  await assertCurrentSourceDatabase(client, protection);
  await assertCurrentSequenceResume(client, sequences);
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
