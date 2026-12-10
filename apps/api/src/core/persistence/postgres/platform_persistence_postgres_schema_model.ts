import { createHash } from "node:crypto";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import pg from "pg";

const SCHEMA_FILE_PATTERN = /^[a-z0-9][a-z0-9_-]*\.sql$/;
const SCHEMA_CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;
const SCHEMA_RETIREMENT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SCHEMA_MANIFEST_FILENAME = "manifest.json";
export const POSTGRES_SCHEMA_LOCK_KEY = 2051700526;
export const POSTGRES_SCHEMA_ERROR_LIMIT = 4000;
export const POSTGRES_SCHEMA_MANIFEST_MAX_BYTES = 1024 * 1024;
export const POSTGRES_SCHEMA_MODULE_MAX_BYTES = 16 * 1024 * 1024;
export const POSTGRES_SCHEMA_TOTAL_MAX_BYTES = 64 * 1024 * 1024;
export const POSTGRES_SCHEMA_MODULE_MAX_COUNT = 512;
export const POSTGRES_SCHEMA_DIRECTORY_MAX_ENTRIES = 1024;

export interface PostgresSchemaFile {
  filename: string;
  version: string;
  checksum: string;
  sql: string;
}

interface PostgresSchemaBaselineRow {
  version: string;
  filename: string | null;
  checksum: string | null;
  status: string;
}

interface PostgresSchemaBaselineManifest {
  kind: "postgres_schema_baseline_manifest";
  version: number;
  modules: string[];
  retiredModules?: PostgresSchemaRetiredModule[];
}

export interface PostgresSchemaRetiredModule {
  version: string;
  filename: string;
  checksum: string;
  retiredAt: string;
  reason: string;
}

export interface PostgresSchemaBaselineState {
  schemas: PostgresSchemaFile[];
  retiredModules: PostgresSchemaRetiredModule[];
}

export function schemaVersion(filename: string): string {
  return filename.replace(/\.sql$/, "");
}

export function compareSchemaBaselineVersions(left: string, right: string): number {
  const leftPrefix = /^\d+/u.exec(left)?.[0];
  const rightPrefix = /^\d+/u.exec(right)?.[0];
  if (leftPrefix && rightPrefix) {
    const leftNumber = BigInt(leftPrefix);
    const rightNumber = BigInt(rightPrefix);
    if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1;
    const leftSuffix = left.slice(leftPrefix.length);
    const rightSuffix = right.slice(rightPrefix.length);
    if (leftSuffix !== rightSuffix) return leftSuffix < rightSuffix ? -1 : 1;
  }
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function schemaChecksum(sql: string): string {
  return createHash("sha256").update(sql).digest("hex");
}

export function advisoryLockKey(value: string): [number, number] {
  const digest = createHash("sha256").update(value).digest();
  return [digest.readInt32BE(0), digest.readInt32BE(4)];
}

export function schemaErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, POSTGRES_SCHEMA_ERROR_LIMIT);
}

function validatePostgresSchemaBaselineModules(
  manifest: PostgresSchemaBaselineManifest,
  filenames: string[],
  schemaDir: string
): string[] {
  if (manifest.kind !== "postgres_schema_baseline_manifest" || manifest.version !== 1) {
    throw new Error(`Invalid PostgreSQL schema baseline manifest in ${schemaDir}.`);
  }
  const modules = manifest.modules;
  if (
    !Array.isArray(modules)
    || !modules.length
    || modules.length > POSTGRES_SCHEMA_MODULE_MAX_COUNT
    || modules.some((file) => !SCHEMA_FILE_PATTERN.test(file))
  ) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must list ordered SQL modules.`);
  }
  const sortedFilenames = [...filenames].sort(compareSchemaBaselineVersions);
  if (sortedFilenames.join("|") !== modules.join("|")) {
    throw new Error(
      `PostgreSQL schema baseline module mismatch in ${schemaDir}; manifest has ${modules.join(", ")}, directory has ${sortedFilenames.join(", ")}.`
    );
  }
  const retiredModules = manifest.retiredModules ?? [];
  if (!Array.isArray(retiredModules) || retiredModules.length > POSTGRES_SCHEMA_MODULE_MAX_COUNT) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must list retiredModules as an array.`);
  }
  const activeVersions = new Set(modules.map(schemaVersion));
  const retiredVersions = new Set<string>();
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
  return modules;
}

export async function loadPostgresSchemaBaselineState(schemaDir: string): Promise<PostgresSchemaBaselineState> {
  const schemaRoot = await realpath(schemaDir);
  const manifestRaw = (await readConstrainedSchemaFile(
    schemaRoot,
    SCHEMA_MANIFEST_FILENAME,
    POSTGRES_SCHEMA_MANIFEST_MAX_BYTES
  )).body;
  const manifest = JSON.parse(manifestRaw) as PostgresSchemaBaselineManifest;
  const directoryEntries = await readdir(schemaRoot);
  if (directoryEntries.length > POSTGRES_SCHEMA_DIRECTORY_MAX_ENTRIES) {
    throw new Error(
      `PostgreSQL schema baseline directory ${schemaDir} exceeds ${POSTGRES_SCHEMA_DIRECTORY_MAX_ENTRIES} entries.`
    );
  }
  const filenames = directoryEntries.filter((file) => SCHEMA_FILE_PATTERN.test(file));
  const modules = validatePostgresSchemaBaselineModules(manifest, filenames, schemaDir);
  const schemas: PostgresSchemaFile[] = [];
  let totalBytes = 0;
  for (const filename of modules) {
    const loaded = await readConstrainedSchemaFile(schemaRoot, filename, POSTGRES_SCHEMA_MODULE_MAX_BYTES);
    totalBytes += loaded.bytes;
    if (totalBytes > POSTGRES_SCHEMA_TOTAL_MAX_BYTES) {
      throw new Error(
        `PostgreSQL schema baseline SQL exceeds ${POSTGRES_SCHEMA_TOTAL_MAX_BYTES} total bytes in ${schemaDir}.`
      );
    }
    const sql = loaded.body;
    schemas.push({
      filename,
      version: schemaVersion(filename),
      checksum: schemaChecksum(sql),
      sql
    });
  }
  return { schemas, retiredModules: manifest.retiredModules ?? [] };
}

export async function loadPostgresSchemaFiles(schemaDir: string): Promise<PostgresSchemaFile[]> {
  return (await loadPostgresSchemaBaselineState(schemaDir)).schemas;
}

async function readConstrainedSchemaFile(
  schemaRoot: string,
  filename: string,
  maxBytes: number
): Promise<{ body: string; bytes: number }> {
  const path = join(schemaRoot, filename);
  const linkInfo = await lstat(path);
  if (linkInfo.isSymbolicLink()) {
    throw new Error(`PostgreSQL schema baseline file ${filename} must not be a symbolic link.`);
  }
  const resolvedPath = await realpath(path);
  const relativePath = relative(schemaRoot, resolvedPath);
  if (!relativePath || relativePath.startsWith("..") || isAbsolute(relativePath)) {
    throw new Error(`PostgreSQL schema baseline file ${filename} escapes ${schemaRoot}.`);
  }
  const handle = await open(resolvedPath, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0 || info.size > maxBytes) {
      throw new Error(
        `PostgreSQL schema baseline file ${filename} must be between 1 and ${maxBytes} bytes.`
      );
    }
    const bytes = Number(info.size);
    const buffer = Buffer.allocUnsafe(bytes);
    let offset = 0;
    while (offset < bytes) {
      const { bytesRead } = await handle.read(buffer, offset, bytes - offset, offset);
      if (!bytesRead) {
        throw new Error(`PostgreSQL schema baseline file ${filename} ended before its declared size.`);
      }
      offset += bytesRead;
    }
    return { body: buffer.toString("utf8"), bytes };
  } finally {
    await handle.close();
  }
}

export class PostgresSchemaBaselineRunner {
  constructor(private readonly schemaDir: string) {}

  async verify(client: pg.PoolClient): Promise<PostgresSchemaBaselineState> {
    const state = await loadPostgresSchemaBaselineState(this.schemaDir);
    const baseline = await client.query<PostgresSchemaBaselineRow>(
      `select version, filename, checksum, status
       from platform_schema_baseline
       where version = any($1::text[])`,
      [state.schemas.map((schema) => schema.version)]
    );
    const rowsByVersion = new Map(baseline.rows.map((row) => [row.version, row]));

    for (const schema of state.schemas) {
      const row = rowsByVersion.get(schema.version);
      if (!row) {
        throw new Error(
          `Schema baseline module ${schema.filename} is missing from platform_schema_baseline.`
        );
      }
      if (row.status !== "applied") {
        throw new Error(
          `Schema baseline module ${schema.filename} has status ${row.status}; expected applied.`
        );
      }
      if (row.checksum !== schema.checksum) {
        throw new Error(
          `Schema baseline checksum mismatch for ${schema.filename}; database has ${row.checksum ?? "<missing>"}, file has ${schema.checksum}.`
        );
      }
      if (row.filename !== schema.filename) {
        throw new Error(
          `Schema baseline filename mismatch for ${schema.version}; database has ${row.filename ?? "<missing>"}, file has ${schema.filename}.`
        );
      }
    }

    return state;
  }

  async run(client: pg.PoolClient): Promise<PostgresSchemaBaselineState> {
    const state = await loadPostgresSchemaBaselineState(this.schemaDir);
    const existing = await client.query<{ baseline_exists: boolean; has_platform_relations: boolean }>(
      `select to_regclass('public.platform_schema_baseline') is not null as baseline_exists,
        exists(select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relname like 'platform_%'
            and c.relname <> 'platform_schema_baseline' and c.relkind in ('r', 'p', 'v', 'm', 'S')) as has_platform_relations`
    );
    const posture = existing.rows[0];
    if (!posture || typeof posture.baseline_exists !== "boolean" || typeof posture.has_platform_relations !== "boolean") {
      throw new Error("Cannot verify database bootstrap posture; refusing automatic schema SQL.");
    }
    let hasHistory = false;
    if (posture.baseline_exists && !posture.has_platform_relations) {
      const history = await client.query<{ has_history: boolean }>("select exists(select 1 from public.platform_schema_baseline) as has_history");
      const recorded = history.rows[0];
      if (!recorded || typeof recorded.has_history !== "boolean") throw new Error("Cannot verify schema history; refusing automatic schema SQL.");
      hasHistory = recorded.has_history;
    }
    if (posture.has_platform_relations || hasHistory) {
      try { return await this.verify(client); }
      catch (error) {
        throw new Error(`Existing database requires a managed schema upgrade or explicit baseline adoption; automatic SQL replay is forbidden. ${schemaErrorMessage(error)}`);
      }
    }
    await this.ensureSchemaBaselineTable(client);
    for (const schema of state.schemas) {
      await this.applySchemaFile(client, schema);
    }
    return state;
  }

  private async ensureSchemaBaselineTable(client: pg.PoolClient): Promise<void> {
    await client.query(
      `create table if not exists platform_schema_baseline (
         version text primary key,
         filename text not null,
         checksum text not null,
         status text not null default 'applied',
         started_at timestamptz not null default now(),
         applied_at timestamptz,
         completed_at timestamptz,
         error text
       )`
    );
  }

  private async applySchemaFile(client: pg.PoolClient, schema: PostgresSchemaFile): Promise<void> {
    const existing = await client.query<PostgresSchemaBaselineRow>(
      `select version, filename, checksum, status
       from platform_schema_baseline
       where version = $1`,
      [schema.version]
    );
    const row = existing.rows[0];
    if (row?.status === "applied") {
      if (row.checksum && row.checksum !== schema.checksum) {
        throw new Error(
          `Schema baseline checksum mismatch for ${schema.filename}; database has ${row.checksum}, file has ${schema.checksum}.`
        );
      }
      await client.query(
        `update platform_schema_baseline
         set filename = $2,
             checksum = $3,
             status = 'applied',
             started_at = coalesce(started_at, now()),
             applied_at = coalesce(applied_at, now()),
             completed_at = coalesce(completed_at, applied_at, now()),
             error = null
         where version = $1`,
        [schema.version, schema.filename, schema.checksum]
      );
      return;
    }

    await client.query("begin");
    try {
      await client.query(
        `insert into platform_schema_baseline
           (version, filename, checksum, status, started_at, applied_at, completed_at, error)
         values ($1, $2, $3, 'running', now(), null, null, null)
         on conflict (version)
         do update set filename = excluded.filename,
                       checksum = excluded.checksum,
                       status = 'running',
                       started_at = now(),
                       applied_at = null,
                       completed_at = null,
                       error = null`,
        [schema.version, schema.filename, schema.checksum]
      );
      await client.query(schema.sql);
      await client.query(
        `insert into platform_schema_baseline
           (version, filename, checksum, status, started_at, applied_at, completed_at, error)
         values ($1, $2, $3, 'applied', now(), now(), now(), null)
         on conflict (version)
         do update set filename = excluded.filename,
                       checksum = excluded.checksum,
                       status = 'applied',
                       started_at = coalesce(platform_schema_baseline.started_at, excluded.started_at),
                       applied_at = excluded.applied_at,
                       completed_at = excluded.completed_at,
                       error = null`,
        [schema.version, schema.filename, schema.checksum]
      );
      await client.query("commit");
    } catch (error) {
      try {
        await client.query("rollback");
        await this.markSchemaFileFailed(client, schema, error);
      } catch {
        // Preserve the original schema application error for callers.
      }
      throw error;
    }
  }

  private async markSchemaFileFailed(
    client: pg.PoolClient,
    schema: PostgresSchemaFile,
    error: unknown
  ): Promise<void> {
    await client.query(
      `insert into platform_schema_baseline
         (version, filename, checksum, status, started_at, applied_at, completed_at, error)
       values ($1, $2, $3, 'failed', now(), null, now(), $4)
       on conflict (version)
       do update set filename = excluded.filename,
                     checksum = excluded.checksum,
                     status = 'failed',
                     completed_at = now(),
                     error = excluded.error`,
      [schema.version, schema.filename, schema.checksum, schemaErrorMessage(error)]
    );
  }
}
