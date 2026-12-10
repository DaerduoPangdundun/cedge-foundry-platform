export const databasePhysicalStorageMetric = "database_physical_bytes_v1";

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function nullableCount(value) {
  return value == null ? null : numberValue(value, null);
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function normalizeStorageFootprintSummary(row = {}, capturedRelations = []) {
  const databaseBytes = numberValue(row.database_bytes);
  const userRelationBytes = numberValue(row.user_relation_bytes);
  const currentSchemaRelationBytes = numberValue(row.current_schema_relation_bytes);
  const otherSchemaRelationBytes = numberValue(row.other_schema_relation_bytes);
  const capturedRelationBytes = capturedRelations.reduce((sum, relation) => sum + relation.totalBytes, 0);
  return {
    metric: databasePhysicalStorageMetric,
    databaseBytes,
    userRelationBytes,
    currentSchemaRelationBytes,
    otherSchemaRelationBytes,
    databaseOverheadBytes: Math.max(0, databaseBytes - userRelationBytes),
    userRelationCoverageRatio: databaseBytes > 0 ? userRelationBytes / databaseBytes : null,
    userRelations: numberValue(row.user_relations),
    currentSchemaRelations: numberValue(row.current_schema_relations),
    otherSchemaRelations: numberValue(row.other_schema_relations),
    capturedRelations: capturedRelations.length,
    capturedRelationBytes,
    uncapturedUserRelationBytes: Math.max(0, userRelationBytes - capturedRelationBytes),
    tempFiles: numberValue(row.temp_files),
    tempBytes: numberValue(row.temp_bytes),
    statsReset: nullableIso(row.stats_reset)
  };
}

export function normalizeStorageFootprintRelation(row = {}, currentSchema = "public", areaByTable = new Map()) {
  const schema = typeof row.schema_name === "string" ? row.schema_name : currentSchema;
  const relation = typeof row.relation_name === "string" ? row.relation_name : "unknown";
  const current = schema === currentSchema;
  return {
    table: current ? relation : `${schema}.${relation}`,
    schema,
    relation,
    area: current ? areaByTable.get(relation) ?? "unclassified" : "other-schema",
    relationKind: row.relation_kind === "m" ? "materialized-view" : "table",
    rowEstimate: numberValue(row.row_estimate),
    deadTuples: numberValue(row.dead_tuples),
    tupleEstimates: {
      catalogRows: nullableCount(row.catalog_row_estimate),
      statsLiveRows: nullableCount(row.stats_live_rows),
      statsDeadRows: nullableCount(row.stats_dead_rows),
      lastAnalyze: nullableIso(row.last_analyze) ?? null,
      lastAutoanalyze: nullableIso(row.last_autoanalyze) ?? null
    },
    heapBytes: numberValue(row.heap_bytes),
    tableBytes: numberValue(row.table_bytes),
    indexBytes: numberValue(row.index_bytes),
    totalBytes: numberValue(row.total_bytes)
  };
}

async function loadStorageFootprintSummaryRow(client) {
  const result = await client.query(
    `with user_relations as materialized (
       select namespace.nspname as schema_name,
              cls.oid,
              pg_total_relation_size(cls.oid)::bigint as total_bytes
       from pg_class cls
       join pg_namespace namespace on namespace.oid = cls.relnamespace
       where cls.relkind in ('r', 'm')
         and namespace.nspname <> 'information_schema'
         and namespace.nspname !~ '^pg_'
     )
     select pg_database_size(current_database())::bigint as database_bytes,
            count(*)::integer as user_relations,
            count(*) filter (where schema_name = current_schema())::integer as current_schema_relations,
            count(*) filter (where schema_name <> current_schema())::integer as other_schema_relations,
            coalesce(sum(total_bytes), 0)::bigint as user_relation_bytes,
            coalesce(sum(total_bytes) filter (where schema_name = current_schema()), 0)::bigint as current_schema_relation_bytes,
            coalesce(sum(total_bytes) filter (where schema_name <> current_schema()), 0)::bigint as other_schema_relation_bytes,
            coalesce(database_stats.temp_files, 0)::bigint as temp_files,
            coalesce(database_stats.temp_bytes, 0)::bigint as temp_bytes,
            database_stats.stats_reset
     from user_relations
     left join pg_stat_database database_stats on database_stats.datname = current_database()
     group by database_stats.temp_files, database_stats.temp_bytes, database_stats.stats_reset`
  );
  return result.rows[0] ?? {};
}

const storageRelationColumns = `namespace.nspname as schema_name,
            cls.relname as relation_name,
            cls.relkind as relation_kind,
            greatest(coalesce(stats.n_live_tup, 0)::numeric, greatest(coalesce(cls.reltuples, 0), 0))::bigint as row_estimate,
            coalesce(stats.n_dead_tup, 0)::bigint as dead_tuples,
            cls.reltuples as catalog_row_estimate,
            stats.n_live_tup as stats_live_rows,
            stats.n_dead_tup as stats_dead_rows,
            stats.last_analyze,
            stats.last_autoanalyze,
            pg_relation_size(cls.oid)::bigint as heap_bytes,
            pg_table_size(cls.oid)::bigint as table_bytes,
            pg_indexes_size(cls.oid)::bigint as index_bytes,
            pg_total_relation_size(cls.oid)::bigint as total_bytes`;

const storageRelationCatalog = `from pg_class cls
     join pg_namespace namespace on namespace.oid = cls.relnamespace
     left join pg_stat_user_tables stats on stats.relid = cls.oid`;

async function loadLargestStorageFootprintRelations(client, limit) {
  const result = await client.query(
    `select ${storageRelationColumns}, current_schema() as current_schema_name
     ${storageRelationCatalog}
     where cls.relkind in ('r', 'm')
       and namespace.nspname <> 'information_schema'
       and namespace.nspname !~ '^pg_'
     order by total_bytes desc, namespace.nspname asc, cls.relname asc
     limit $1`,
    [limit]
  );
  return result.rows;
}

// Count only the two canonical physical tables in a separate, read-only transaction.
// Size functions report allocated space, including space already available for reuse.
export async function readPostgresMirrorStorageFootprint(pool) {
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query("begin transaction read only");
    await client.query(`set local statement_timeout = '3s';
                        set local lock_timeout = '500ms';
                        set local row_security = off;
                        set local search_path = pg_catalog`);
    const { rows } = await client.query(
      `with mirror_counts(relation_id, exact_visible_rows) as (
         select 'public.platform_data_connection_mirror_generation_events'::regclass, count(*)
         from only public.platform_data_connection_mirror_generation_events
         union all
         select 'public.platform_data_connection_mirror_generation_rows'::regclass, count(*)
         from only public.platform_data_connection_mirror_generation_rows
       )
       select ${storageRelationColumns}, mirror_counts.exact_visible_rows,
              case when cls.reltoastrelid <> 0 then pg_relation_size(cls.reltoastrelid) else 0 end as toast_heap_bytes,
              case when cls.reltoastrelid <> 0 then pg_total_relation_size(cls.reltoastrelid) else 0 end as toast_total_bytes
       ${storageRelationCatalog}
       join mirror_counts on mirror_counts.relation_id = cls.oid
       where cls.relkind = 'r'
       order by cls.relname`
    );
    if (rows.length !== 2) throw new Error("Mirror footprint requires both public mirror relations to be physical tables");
    await client.query("commit");
    return rows.map((row) => ({
      ...normalizeStorageFootprintRelation(row),
      exactVisibleRows: nullableCount(row.exact_visible_rows),
      toastHeapBytes: numberValue(row.toast_heap_bytes),
      toastTotalBytes: numberValue(row.toast_total_bytes)
    }));
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      discardClient = true;
    }
    throw error;
  } finally {
    client.release(discardClient);
  }
}

export async function readPostgresStorageFootprint(client, options = {}) {
  const relationLimit = Math.max(1, Math.min(Number(options.relationLimit ?? 250), 250));
  const summaryRow = await loadStorageFootprintSummaryRow(client);
  const relationRows = await loadLargestStorageFootprintRelations(client, relationLimit);
  const currentSchema = relationRows.find((row) => typeof row.current_schema_name === "string")?.current_schema_name
    ?? options.currentSchema
    ?? "public";
  const areaByTable = options.areaByTable instanceof Map ? options.areaByTable : new Map();
  const relations = relationRows.map((row) => normalizeStorageFootprintRelation(row, currentSchema, areaByTable));
  return {
    ...normalizeStorageFootprintSummary(summaryRow, relations),
    relationLimit,
    relationsTruncated: numberValue(summaryRow.user_relations) > relations.length,
    relations
  };
}
