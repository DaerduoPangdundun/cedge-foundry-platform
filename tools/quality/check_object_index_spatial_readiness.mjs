import { readFileSync } from "node:fs";
import pg from "pg";

const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL || dotenvDatabaseUrl();
if (!connectionString) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");

const pool = new pg.Pool({ connectionString, max: 1, statement_timeout: 5_000 });
try {
  const [server, extension, columns, spatialProjectionColumns, spatialProjectionIndexes, counts] = await Promise.all([
    pool.query("select current_setting('server_version') as version"),
    pool.query("select name, default_version, installed_version from pg_available_extensions where name = 'postgis'"),
    pool.query(
      `select column_name, data_type, udt_name
       from information_schema.columns
       where table_schema = current_schema() and table_name = 'platform_indexed_objects'
       order by ordinal_position`
    ),
    pool.query(
      `select column_name, data_type, udt_name
       from information_schema.columns
       where table_schema = current_schema() and table_name = 'platform_indexed_object_spatial_points'
       order by ordinal_position`
    ),
    pool.query(
      `select indexname, indexdef
       from pg_indexes
       where schemaname = current_schema() and tablename = 'platform_indexed_object_spatial_points'
       order by indexname`
    ),
    pool.query(
      `select
         (select count(*)::integer from platform_object_index_snapshots) as snapshots,
         (select count(*)::integer from platform_indexed_objects) as indexed_objects,
         (select count(*)::integer from platform_object_set_members) as object_set_members`
    )
  ]);
  const postgis = extension.rows[0] ?? null;
  const inlineGeometryColumns = columns.rows.filter((column) => column.udt_name === "geometry" || column.udt_name === "geography");
  const geometryColumns = spatialProjectionColumns.rows.filter((column) => column.udt_name === "geometry" || column.udt_name === "geography");
  const spatialIndexes = spatialProjectionIndexes.rows.filter((index) => /\busing\s+gist\b|\busing\s+spgist\b/i.test(index.indexdef));
  const spatialProjectionCount = spatialProjectionColumns.rows.length
    ? Number((await pool.query("select count(*)::integer as count from platform_indexed_object_spatial_points")).rows[0]?.count ?? 0)
    : 0;
  const blockers = [
    ...(!postgis ? ["postgis_extension_package_unavailable"] : []),
    ...(postgis && !postgis.installed_version ? ["postgis_extension_not_installed"] : []),
    ...(!geometryColumns.length ? ["object_index_spatial_projection_missing"] : []),
    ...(!spatialIndexes.length ? ["object_index_spatial_projection_index_missing"] : []),
    ...(Number(counts.rows[0]?.indexed_objects ?? 0) > 0 && spatialProjectionCount === 0
      ? ["object_index_spatial_projection_not_populated"] : [])
  ];
  const ready = blockers.length === 0;
  process.stdout.write(`${JSON.stringify({
    ok: ready,
    kind: "object_index_spatial_readiness",
    checkedAt: new Date().toISOString(),
    postgres: { version: server.rows[0]?.version },
    postgis: postgis ? {
      available: true,
      defaultVersion: postgis.default_version,
      installedVersion: postgis.installed_version
    } : { available: false, defaultVersion: null, installedVersion: null },
    objectIndex: {
      counts: counts.rows[0],
      inlineGeometryColumns,
      spatialProjectionTable: spatialProjectionColumns.rows.length ? "platform_indexed_object_spatial_points" : null,
      spatialProjectionCount,
      geometryColumns,
      spatialIndexes,
      currentCoordinateStorage: "payload.properties JSONB"
    },
    migrationGate: {
      ready,
      blockers,
      requiredValidation: [
        "isolated backup and restore",
        "generated geometry backfill parity",
        "GiST query-plan evidence",
        "historical frame and grid aggregation regression",
        "rollback rehearsal"
      ]
    }
  }, null, 2)}\n`);
  if (!ready) process.exitCode = 1;
} finally {
  await pool.end();
}

function dotenvDatabaseUrl() {
  try {
    const dotenv = readFileSync(new URL("../../.env", import.meta.url), "utf8");
    const entry = dotenv.split(/\r?\n/).find((line) => /^(FOUNDRY_DATABASE_URL|DATABASE_URL)=/.test(line));
    return entry?.slice(entry.indexOf("=") + 1).trim();
  } catch {
    return undefined;
  }
}
