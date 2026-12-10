import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { planBaselineAdoption } from "./foundry_platform_db_baseline_adoption.mjs";
import { compareSchemaBaselineVersions } from "./foundry_platform_db_schema_order.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;
const SCHEMA_FILE_PATTERN = /^[a-z0-9][a-z0-9_-]*\.sql$/;
const SCHEMA_CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;
const SCHEMA_RETIREMENT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SCHEMA_MANIFEST_FILENAME = "manifest.json";

function printHelp() {
  console.log([
    "Foundry PostgreSQL schema baseline status check",
    "",
    "Usage:",
    "  npm run db:schema:status",
    "  npm run db:schema:repair-plan",
    "  npm run db:schema:status:help",
    "  npm run db:schema:status:test",
    "  npm run db:schema:status -- --help",
    "",
    "Behavior:",
    "  Compares manifest-ordered apps/api/schema/baseline/*.sql checksums with platform_schema_baseline.",
    "  Recognizes checksum-pinned retiredModules as historical applied rows without applying them to clean databases.",
    "  Runs database reads inside a PostgreSQL read-only transaction.",
    "  Prints JSON with active and retired module status plus matched, mismatched, missingInDatabase, and extraInDatabase rows.",
    "  With --repair-plan, also prints review-only rebuild or status-correction options for missing, extra, failed, or checksum-drifted schema baseline rows.",
    "  Does not modify schema and does not repair schema baseline checksum drift.",
    "  Use npm run db:schema:status:test to test comparison behavior without connecting to PostgreSQL.",
    "  Use npm run db:persistence:check for the full no-database persistence guard suite.",
    "",
    "Exit codes:",
    "  0  Local schema baseline files match the database schema baseline table.",
    "  1  Drift is present, such as checksum mismatch, missing rows, or extra rows.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL are development fallbacks."
  ].join("\n"));
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return "null";
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function resolveRepoRoot(start) {
  let current = resolve(start);
  while (true) {
    if (existsSync(join(current, "apps", "api", "schema", "baseline"))) {
      return current;
    }
    if (
      basename(current) === "api" &&
      basename(dirname(current)) === "apps" &&
      existsSync(join(current, "schema", "baseline"))
    ) {
      return dirname(dirname(current));
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`Unable to resolve repository root from ${start}`);
    }
    current = parent;
  }
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function schemaVersion(filename) {
  return filename.replace(/\.sql$/, "");
}

function schemaChecksum(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

async function loadLocalSchemaState(schemaDir) {
  const manifest = await loadSchemaBaselineManifest(schemaDir);
  const schemas = [];
  for (const filename of manifest.modules) {
    const sql = await readFile(join(schemaDir, filename), "utf8");
    schemas.push({
      filename,
      version: schemaVersion(filename),
      checksum: schemaChecksum(sql)
    });
  }
  return { schemas, retiredModules: manifest.retiredModules, ...(manifest.baselineAdoption ? { baselineAdoption: manifest.baselineAdoption } : {}) };
}

export async function loadSchemaBaselineModuleFilenames(schemaDir) {
  return (await loadSchemaBaselineManifest(schemaDir)).modules;
}

export async function loadSchemaBaselinePhaseSql(schemaDir, phase) {
  const prefix = String(phase).padStart(2, "0");
  if (!["00", "10", "20", "30", "40", "50", "60"].includes(prefix)) throw new Error("Unknown baseline phase.");
  const modules = await loadSchemaBaselineModuleFilenames(schemaDir);
  const matches = modules.filter((filename) => filename.startsWith(`${prefix}_`));
  if (matches.length !== 1) throw new Error(`Baseline phase ${prefix} must have exactly one active module.`);
  return readFile(join(schemaDir, matches[0]), "utf8");
}

// Audit/test access to absorbed source bytes, never a second executable entrypoint.
export async function loadAbsorbedBaselineSourceSql(schemaDir, sourceFilename) {
  const manifest = await loadSchemaBaselineManifest(schemaDir);
  return (await findAbsorbedBaselineSourceSql(schemaDir, manifest, sourceFilename)).sql;
}

export async function loadBaselineSourceSql(schemaDir, sourceFilename) {
  const manifest = await loadSchemaBaselineManifest(schemaDir);
  return manifest.modules.includes(sourceFilename)
    ? readFile(join(schemaDir, sourceFilename), "utf8")
    : (await findAbsorbedBaselineSourceSql(schemaDir, manifest, sourceFilename)).sql;
}

export async function isBaselineSourceApplied(client, schemaDir, sourceFilename) {
  const manifest = await loadSchemaBaselineManifest(schemaDir);
  let filenames = [sourceFilename];
  if (!manifest.modules.includes(sourceFilename)) {
    const owner = await findAbsorbedBaselineSourceSql(schemaDir, manifest, sourceFilename);
    filenames = [sourceFilename, owner.filename];
  }
  const pins = filenames.map(filename => ({
    filename,
    version: filename.slice(0, -4),
    checksum: manifest.moduleChecksums[filename] ?? manifest.retiredModules.find(row => row.filename === filename)?.checksum
  }));
  const { rows: [result] } = await client.query(
    `select exists (
       select 1 from public.platform_schema_baseline as ledger
       join jsonb_to_recordset($1::jsonb) as known(version text, filename text, checksum text)
         using (version, filename, checksum)
       where ledger.status = 'applied'
     ) as applied`,
    [JSON.stringify(pins)]
  );
  return result?.applied === true;
}

async function findAbsorbedBaselineSourceSql(schemaDir, manifest, sourceFilename) {
  const pin = manifest.retiredModules.find((row) => row.filename === sourceFilename);
  if (!pin) throw new Error(`Unknown absorbed baseline source ${sourceFilename}.`);
  const marker = `-- Consolidated source module: ${sourceFilename}\n`;
  const absorbedBegin = `-- BEGIN ABSORBED MODULE: ${sourceFilename}`;
  const absorbedEnd = `-- END ABSORBED MODULE: ${sourceFilename}`;
  for (const filename of manifest.modules) {
    const sql = await readFile(join(schemaDir, filename), "utf8");
    const absorbedStart = sql.indexOf(absorbedBegin);
    if (absorbedStart >= 0) {
      const body = sql.indexOf("\n", absorbedStart + absorbedBegin.length) + 1;
      const end = sql.indexOf(absorbedEnd, body);
      if (body > absorbedStart && end >= body) {
        const original = sql.slice(body, end);
        if (schemaChecksum(original) === pin.checksum) return { filename, sql: original };
      }
    }
    const start = sql.indexOf(marker);
    if (start < 0) continue;
    const body = sql.indexOf("\n", start + marker.length) + 1;
    const ends = [...sql.matchAll(/\n-- ={10,}\r?\n-- Consolidated source module: /g)].map((match) => match.index);
    ends.push(sql.length);
    for (const boundary of ends) {
      // An older last source can gain one separator newline per later consolidation.
      for (let end = boundary; end > body; end -= 1) {
        const original = sql.slice(body, end);
        if (schemaChecksum(original) === pin.checksum) return { filename, sql: original };
        if (sql[end - 1] !== "\n" && sql[end - 1] !== "\r") break;
      }
    }
  }
  throw new Error(`Absorbed baseline source checksum could not be verified: ${sourceFilename}.`);
}

export async function loadSchemaBaselineManifest(schemaDir) {
  const manifest = JSON.parse(await readFile(join(schemaDir, SCHEMA_MANIFEST_FILENAME), "utf8"));
  if (manifest.kind !== "postgres_schema_baseline_manifest" || manifest.version !== 1) {
    throw new Error(`Invalid PostgreSQL schema baseline manifest in ${schemaDir}.`);
  }
  if (!Array.isArray(manifest.modules) || !manifest.modules.length || manifest.modules.some((file) => !SCHEMA_FILE_PATTERN.test(file))) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must list ordered SQL modules.`);
  }
  const sqlFiles = (await readdir(schemaDir)).filter((file) => SCHEMA_FILE_PATTERN.test(file)).sort(compareSchemaBaselineVersions);
  if (sqlFiles.join("|") !== manifest.modules.join("|")) {
    throw new Error(
      `PostgreSQL schema baseline module mismatch in ${schemaDir}; manifest has ${manifest.modules.join(", ")}, directory has ${sqlFiles.join(", ")}.`
    );
  }
  await validateActiveModuleChecksums(schemaDir, manifest);
  const retiredModules = manifest.retiredModules ?? [];
  if (!Array.isArray(retiredModules)) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must list retiredModules as an array.`);
  }
  const activeVersions = new Set(manifest.modules.map(schemaVersion));
  const retiredVersions = new Set();
  for (const retirement of retiredModules) {
    const valid = retirement
      && typeof retirement === "object"
      && typeof retirement.version === "string"
      && typeof retirement.filename === "string"
      && schemaVersion(retirement.filename) === retirement.version
      && SCHEMA_FILE_PATTERN.test(retirement.filename)
      && SCHEMA_CHECKSUM_PATTERN.test(retirement.checksum)
      && SCHEMA_RETIREMENT_DATE_PATTERN.test(retirement.retiredAt)
      && typeof retirement.reason === "string"
      && retirement.reason.trim().length > 0;
    if (!valid || activeVersions.has(retirement.version) || retiredVersions.has(retirement.version)) {
      throw new Error(`Invalid retired PostgreSQL schema baseline module in ${schemaDir}.`);
    }
    retiredVersions.add(retirement.version);
  }
  if (retiredModules.map((item) => item.version).join("|") !== [...retiredModules].sort((left, right) => left.version.localeCompare(right.version)).map((item) => item.version).join("|")) {
    throw new Error(`Retired PostgreSQL schema baseline modules in ${schemaDir} must be ordered by version.`);
  }
  return { modules: manifest.modules, moduleChecksums: manifest.moduleChecksums, retiredModules,
    ...(manifest.baselineAdoption ? { baselineAdoption: manifest.baselineAdoption } : {}) };
}

async function validateActiveModuleChecksums(schemaDir, manifest) {
  const checksums = manifest.moduleChecksums;
  if (
    !checksums
    || typeof checksums !== "object"
    || Array.isArray(checksums)
    || Object.keys(checksums).join("|") !== manifest.modules.join("|")
  ) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must pin every active module checksum in module order.`);
  }
  for (const filename of manifest.modules) {
    const expected = checksums[filename];
    const actual = schemaChecksum(await readFile(join(schemaDir, filename), "utf8"));
    if (!SCHEMA_CHECKSUM_PATTERN.test(expected) || expected !== actual) {
      throw new Error(`PostgreSQL schema baseline immutable module checksum mismatch: ${filename}. Add a new convergence module instead of editing an active module.`);
    }
  }
}

async function loadDatabaseSchemaBaseline(client) {
  try {
    const result = await client.query(
      `select version, filename, checksum, status, applied_at, completed_at, error
       from platform_schema_baseline
       order by version asc`
    );
    return result.rows;
  } catch (error) {
    if (error?.code === "42P01") {
      return null;
    }
    throw error;
  }
}

export function compareSchemaBaseline(localSchemas, databaseSchemas, retiredModules = []) {
  if (!databaseSchemas) {
    return {
      status: "missing_table",
      summary: {
        matched: 0,
        mismatched: 0,
        missingInDatabase: localSchemas.length,
        extraInDatabase: 0,
        retiredInDatabase: 0,
        retiredMismatched: 0
      },
      matched: [],
      mismatched: [],
      missingInDatabase: localSchemas,
      extraInDatabase: [],
      retiredInDatabase: [],
      retiredMismatched: [],
      retiredAbsent: retiredModules
    };
  }

  const databaseByVersion = new Map(databaseSchemas.map((row) => [row.version, row]));
  const localByVersion = new Map(localSchemas.map((schema) => [schema.version, schema]));
  const retiredByVersion = new Map(retiredModules.map((retirement) => [retirement.version, retirement]));
  const matched = [];
  const mismatched = [];
  const missingInDatabase = [];
  const extraInDatabase = [];
  const retiredInDatabase = [];
  const retiredMismatched = [];
  const retiredAbsent = [];

  for (const schema of localSchemas) {
    const row = databaseByVersion.get(schema.version);
    if (!row) {
      missingInDatabase.push(schema);
      continue;
    }
    if (row.status !== "applied" || row.checksum !== schema.checksum) {
      mismatched.push({
        version: schema.version,
        filename: schema.filename,
        databaseFilename: row.filename,
        databaseStatus: row.status,
        databaseChecksum: row.checksum,
        fileChecksum: schema.checksum,
        error: row.error
      });
      continue;
    }
    matched.push({
      version: schema.version,
      filename: schema.filename,
      checksum: schema.checksum
    });
  }

  for (const retirement of retiredModules) {
    const row = databaseByVersion.get(retirement.version);
    if (!row) {
      retiredAbsent.push(retirement);
      continue;
    }
    if (row.status !== "applied" || row.filename !== retirement.filename || row.checksum !== retirement.checksum) {
      retiredMismatched.push({
        ...retirement,
        databaseFilename: row.filename,
        databaseStatus: row.status,
        databaseChecksum: row.checksum,
        error: row.error
      });
      continue;
    }
    retiredInDatabase.push({ ...retirement, appliedAt: row.applied_at, completedAt: row.completed_at });
  }

  for (const row of databaseSchemas) {
    if (!localByVersion.has(row.version) && !retiredByVersion.has(row.version)) {
      extraInDatabase.push(row);
    }
  }

  const status = mismatched.length || missingInDatabase.length || extraInDatabase.length || retiredMismatched.length
    ? "drift"
    : "ok";
  return {
    status,
    summary: {
      matched: matched.length,
      mismatched: mismatched.length,
      missingInDatabase: missingInDatabase.length,
      extraInDatabase: extraInDatabase.length,
      retiredInDatabase: retiredInDatabase.length,
      retiredMismatched: retiredMismatched.length
    },
    matched,
    mismatched,
    missingInDatabase,
    extraInDatabase,
    retiredInDatabase,
    retiredMismatched,
    retiredAbsent
  };
}

export function buildSchemaBaselineRepairPlan(comparison) {
  const steps = [];

  if (comparison.status === "ok") {
    return {
      status: "ok",
      readOnly: true,
      steps
    };
  }

  if (comparison.status === "missing_table") {
    steps.push({
      action: "initialize_schema_baseline_table",
      reason: "platform_schema_baseline is missing from the configured database",
      recommendedPath: "Use an empty or disposable database, then run npm run db:schema:apply so the runtime schema path creates the schema and baseline status table together.",
      command: "npm run db:schema:apply",
      safety: "Do not create only the baseline table on a database whose schema contents are unknown."
    });
  }

  for (const schema of comparison.missingInDatabase) {
    steps.push({
      action: "apply_missing_schema_baseline",
      version: schema.version,
      filename: schema.filename,
      reason: "A local schema baseline file has no applied row in platform_schema_baseline.",
      recommendedPath: "Use npm run db:schema:apply only for an empty database. For a non-empty database, review npm run db:schema:upgrade and execute npm run db:schema:upgrade:apply only in an approved maintenance window.",
      command: "npm run db:schema:upgrade",
      applyCommand: "npm run db:schema:upgrade:apply",
      safety: "Do not insert an applied baseline row by hand or bypass the encrypted-backup and isolated full-table restore gate."
    });
  }

  for (const schema of comparison.mismatched) {
    const isChecksumDrift = schema.databaseChecksum !== schema.fileChecksum;
    const isStatusDrift = schema.databaseStatus !== "applied";
    steps.push({
      action: "review_schema_baseline_drift",
      version: schema.version,
      filename: schema.filename,
      databaseFilename: schema.databaseFilename,
      databaseStatus: schema.databaseStatus,
      reason: [
        isChecksumDrift ? "checksum drift" : undefined,
        isStatusDrift ? "non-applied status" : undefined
      ].filter(Boolean).join(" and "),
      recommendedPath: "Prefer recreating a local development database or restoring a reviewed schema snapshot, then rerun npm run db:schema:status.",
      verification: "Before any baseline correction, compare the live schema created by this baseline file with the current schema file and confirm they are semantically identical.",
      statusCorrectionSql: [
        "update platform_schema_baseline",
        `set filename = ${sqlLiteral(schema.filename)},`,
        `    checksum = ${sqlLiteral(schema.fileChecksum)},`,
        "    status = 'applied',",
        "    completed_at = coalesce(completed_at, now()),",
        "    error = null",
        `where version = ${sqlLiteral(schema.version)};`
      ].join("\n"),
      transactionMode: "reviewed_transaction",
      safety: "This SQL is a review artifact only. Prefer a clean base-schema rebuild; run it only after manual schema verification proves the database already matches the current schema baseline file."
    });
  }

  for (const row of comparison.extraInDatabase) {
    steps.push({
      action: "review_extra_schema_baseline_row",
      version: row.version,
      filename: row.filename,
      databaseStatus: row.status,
      reason: "platform_schema_baseline contains a version that has no local schema baseline file.",
      recommendedPath: "Use a clean database created from the current baseline modules.",
      safety: "Do not delete this row in place; recreate the database from the current base schema unless this is a reviewed operator-only status correction."
    });
  }

  for (const retirement of comparison.retiredMismatched ?? []) {
    steps.push({
      action: "review_retired_schema_baseline_drift",
      version: retirement.version,
      filename: retirement.filename,
      databaseFilename: retirement.databaseFilename,
      databaseStatus: retirement.databaseStatus,
      reason: "A retired schema module row no longer matches its checksum-pinned retirement record.",
      recommendedPath: "Restore a reviewed database snapshot or correct the retirement manifest only after verifying the historical module provenance.",
      safety: "Do not apply retired module SQL to a clean database and do not rewrite historical baseline rows without operator review."
    });
  }

  return {
    status: "review_required",
    readOnly: true,
    steps
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const includeRepairPlan = args.includes("--repair-plan");

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);

  const schemaDir = join(root, "apps", "api", "schema", "baseline");
  const localSchemaState = await loadLocalSchemaState(schemaDir);
  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const databaseSchemaBaseline = await loadDatabaseSchemaBaseline(client);
    const comparison = compareSchemaBaseline(
      localSchemaState.schemas,
      databaseSchemaBaseline,
      localSchemaState.retiredModules
    );
    let adoption;
    if (localSchemaState.baselineAdoption && databaseSchemaBaseline) {
      try {
        const plan = planBaselineAdoption({
          modules: localSchemaState.schemas.map((row) => row.filename),
          moduleChecksums: Object.fromEntries(localSchemaState.schemas.map((row) => [row.filename, row.checksum])),
          retiredModules: localSchemaState.retiredModules,
          baselineAdoption: localSchemaState.baselineAdoption
        }, databaseSchemaBaseline);
        adoption = { status: plan.status, sourceModuleCount: plan.sourceModuleCount, metadataRowsToInsert: plan.insert.length, sqlReplayAllowed: false };
      } catch (error) { adoption = { status: "blocked", reason: error.message, sqlReplayAllowed: false }; }
    }
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      databaseUrlSource: databaseTarget.source,
      schemaDir,
      localCount: localSchemaState.schemas.length,
      retiredCount: localSchemaState.retiredModules.length,
      databaseCount: databaseSchemaBaseline?.length ?? 0,
      ...comparison,
      ...(adoption ? { baselineAdoption: adoption } : {}),
      repairPlan: includeRepairPlan ? buildSchemaBaselineRepairPlan(comparison) : undefined
    }, null, 2));
    if (comparison.status !== "ok") {
      process.exitCode = 1;
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original diagnostic error.
      }
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  await main();
}
