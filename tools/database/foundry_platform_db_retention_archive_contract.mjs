export const retentionArchiveManifestSchema = "foundry_retention_archive_manifest_v4";

export async function readRetentionArchiveDatabaseIdentity(client) {
  const { rows } = await client.query(
    `select controls.system_identifier::text as system_identifier,
            databases.oid::text as database_oid,
            databases.datname::text as database_name,
            pg_catalog.current_schema()::text as schema_name
       from pg_catalog.pg_control_system() controls
       join pg_catalog.pg_database databases on databases.datname = pg_catalog.current_database()`
  );
  const row = rows[0];
  if (!row?.system_identifier || !row.database_oid || !row.database_name || !row.schema_name) {
    throw new Error("Retention archive could not verify the PostgreSQL database and schema identity.");
  }
  return {
    systemIdentifier: String(row.system_identifier),
    databaseOid: String(row.database_oid),
    databaseName: row.database_name,
    schemaName: row.schema_name
  };
}

export async function loadRetentionArchiveKeyColumns(client, tableNames) {
  const tables = [...new Set(tableNames)];
  if (!tables.length) return new Map();

  // The exporter reads unqualified table names, which can be shadowed by a temporary relation.
  const { rows } = await client.query(
    `select target.relname::text as table_name,
            pg_catalog.array_agg(attr.attname::text order by key_column.ordinality) as key_columns
       from pg_catalog.pg_class target
       join pg_catalog.pg_namespace namespace on namespace.oid = target.relnamespace
       join pg_catalog.pg_index idx on idx.indrelid = target.oid
       join lateral pg_catalog.unnest(idx.indkey) with ordinality as key_column(attnum, ordinality)
         on key_column.ordinality <= idx.indnkeyatts
       join pg_catalog.pg_attribute attr
         on attr.attrelid = target.oid and attr.attnum = key_column.attnum
        and attr.attnum > 0 and not attr.attisdropped
      where namespace.nspname = pg_catalog.current_schema()
        and target.relname = any($1::text[])
        and target.relkind in ('r', 'p')
        and target.relpersistence <> 't'
        and target.oid = pg_catalog.to_regclass(pg_catalog.quote_ident(target.relname::text))
        and idx.indisprimary and idx.indisvalid and idx.indisready and idx.indislive
      group by target.oid, target.relname, idx.indexrelid, idx.indnkeyatts
     having pg_catalog.count(*) = idx.indnkeyatts`,
    [tables]
  );
  const keyColumns = new Map(rows.map((row) => [row.table_name, row.key_columns]));
  const missing = tables.filter((table) => !Array.isArray(keyColumns.get(table)) || !keyColumns.get(table).length);
  if (missing.length) {
    throw new Error(`Retention archive requires a valid PostgreSQL primary key for: ${missing.join(", ")}.`);
  }
  return keyColumns;
}

export async function setRetentionArchiveCanonicalSettings(client) {
  await client.query(`set local time zone 'UTC';
    set local datestyle = 'ISO, YMD';
    set local intervalstyle = 'iso_8601';
    set local bytea_output = 'hex';
    set local extra_float_digits = 3;
    set local lc_numeric = 'C';
    set local lc_monetary = 'C';
    set local row_security = off`);
}
