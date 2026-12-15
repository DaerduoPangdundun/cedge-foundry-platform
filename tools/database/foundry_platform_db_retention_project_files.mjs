import { createHash } from "node:crypto";

const maxSharedContentBytes = 2 * 1024 * 1024;
const inlineContentKey = "inlineContentBase64";
const currentFilesTable = "platform_project_resource_files";
const manifestsTable = "platform_project_resource_file_manifests";
const sharedContentColumn = "shared_content_sha256";
const scopeColumns = ["organization_id", "space_id", "namespace", "project_id", "resource_id"];
const keyColumns = Object.freeze([...scopeColumns, "sha256"]);
const referenceColumns = [...scopeColumns, sharedContentColumn];

export const projectFileManifestRetentionId = "project-file-manifests";
export const projectFileSharedContentArchive = Object.freeze({
  kind: "shared-file-contents",
  table: "platform_project_resource_file_contents",
  keyColumns
});

function sharedContentKey(row) {
  const rowKey = Object.fromEntries(keyColumns.map((column) => {
    const value = row?.[column];
    if (typeof value !== "string" || !Object.hasOwn(row, column)) {
      throw new Error(`Project file shared content has an invalid key column '${column}'.`);
    }
    return [column, value];
  }));
  if (!/^[0-9a-f]{64}$/u.test(rowKey.sha256)) {
    throw new Error("Project file shared content has an invalid lowercase SHA-256.");
  }
  return rowKey;
}

function hasInlineContent(metadata) {
  // Match the top-level PostgreSQL JSONB existence check, including arrays and string scalars.
  if (Array.isArray(metadata)) return metadata.includes(inlineContentKey);
  return metadata === inlineContentKey || (metadata != null && Object.hasOwn(metadata, inlineContentKey));
}

export function projectFileSharedContentReference(manifestRow) {
  if (manifestRow?.shared_content_sha256 == null) return undefined;
  if (manifestRow.storage_kind !== "postgres-bytea" || manifestRow.shared_content_sha256 !== manifestRow.sha256
    || manifestRow.blob_ref != null || manifestRow.content != null || hasInlineContent(manifestRow.blob_metadata)) {
    throw new Error("Project file manifest has an inconsistent shared-content reference.");
  }

  const size = manifestRow.size_bytes;
  const sizeBytes = typeof size === "string" && /^(?:0|[1-9][0-9]{0,6})$/u.test(size) ? Number(size) : size;
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > maxSharedContentBytes) {
    throw new Error("Project file manifest has an invalid shared-content size_bytes.");
  }
  return { rowKey: sharedContentKey(manifestRow), sizeBytes };
}

export function projectFileSharedContentArchiveRow(contentRow) {
  const rowKey = sharedContentKey(contentRow);
  const encoded = contentRow.content;
  if (typeof encoded !== "string" || !encoded.startsWith("\\x") || encoded.length % 2 !== 0
    || encoded.length > 2 + maxSharedContentBytes * 2) {
    throw new Error("Project file archive content must be canonical PostgreSQL hex bytea of at most 2 MiB.");
  }
  const hex = encoded.slice(2);
  if (/[^0-9a-f]/u.test(hex)) {
    throw new Error("Project file archive content must use lowercase PostgreSQL hex bytea.");
  }

  const bytes = Buffer.from(hex, "hex");
  if (createHash("sha256").update(bytes).digest("hex") !== rowKey.sha256) {
    throw new Error("Project file archive content SHA-256 does not match its key.");
  }
  return { rowKey, sizeBytes: bytes.length };
}

export function projectFileSharedContentSignature(rowKey) {
  return JSON.stringify(sharedContentKey(rowKey));
}

function quoteSchema(schemaName) {
  if (typeof schemaName !== "string" || !/^[a-z_][a-z0-9_]*$/i.test(schemaName)) {
    throw new Error("Invalid project file shared-content schema name.");
  }
  return `"${schemaName}"`;
}

const requestedKeysSql = `select distinct ${keyColumns.join(", ")}
      from pg_catalog.jsonb_to_recordset($1::jsonb) as input(${keyColumns.map((column) => `${column} text`).join(", ")})`;
const storedKeySql = keyColumns.map((column) => `stored.${column}`).join(", ");
const referenceKeySql = referenceColumns.map((column) => `ref.${column}`).join(", ");

/** Use the retention archive's canonical session settings, including hex bytea output. */
export function retentionProjectFileSharedContentSelectSql(schemaName) {
  const schema = quoteSchema(schemaName);
  const rowJson = "pg_catalog.to_jsonb(stored)::text";
  return `select ${rowJson} as row_json,
                 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(${rowJson}, 'UTF8')), 'hex') as row_sha256
          from (${requestedKeysSql}) as keys
          join ${schema}."${projectFileSharedContentArchive.table}" as stored using (${keyColumns.join(", ")})
          order by ${storedKeySql}`;
}

function referenceExistsSql(schema, table) {
  return `select 1 from ${schema}."${table}" as ref
              where (${referenceKeySql}) = (${storedKeySql})`;
}

/** Run after deleting archived manifests, in the same transaction under the resource write lock. */
export function retentionProjectFileSharedContentGcSql(schemaName) {
  const schema = quoteSchema(schemaName);
  const requestedKey = keyColumns.map((column) => `keys.${column}`).join(", ");
  return `delete from ${schema}."${projectFileSharedContentArchive.table}" as stored
          using (${requestedKeysSql}) as keys
          where (${storedKeySql}) = (${requestedKey})
            and not exists (${referenceExistsSql(schema, currentFilesTable)})
            and not exists (${referenceExistsSql(schema, manifestsTable)})
          returning ${storedKeySql}`;
}

function foreignKeyColumnsSql(numbers, relation) {
  return `array(
              select attribute.attname::text
              from pg_catalog.unnest(fk.${numbers}) with ordinality as key_column(attnum, position)
              join pg_catalog.pg_attribute attribute on attribute.attrelid = fk.${relation}
                and attribute.attnum = key_column.attnum and not attribute.attisdropped
              order by key_column.position
            )`;
}

export async function projectFileSharedContentArchiveAvailable(client) {
  // The scoped RESTRICT keys also protect the last-reference check against concurrent inserts.
  const { rows } = await client.query(
    `select pg_catalog.count(distinct source.relname) = 2 as available
       from pg_catalog.pg_namespace namespace
       join pg_catalog.pg_class contents on contents.relnamespace = namespace.oid
         and contents.relname = $1 and contents.relkind in ('r', 'p') and contents.relpersistence <> 't'
       join pg_catalog.pg_attribute bytes on bytes.attrelid = contents.oid
         and bytes.attname = 'content' and bytes.atttypid = 'pg_catalog.bytea'::regtype
         and bytes.attnum > 0 and not bytes.attisdropped
       join pg_catalog.pg_constraint fk on fk.confrelid = contents.oid
         and fk.contype = 'f' and fk.convalidated and fk.confdeltype = 'r' and not fk.condeferrable
       join pg_catalog.pg_class source on source.oid = fk.conrelid
         and source.relnamespace = namespace.oid and source.relkind in ('r', 'p') and source.relpersistence <> 't'
      where namespace.nspname = pg_catalog.current_schema()
        and source.relname::text = any($2::text[])
        and ${foreignKeyColumnsSql("conkey", "conrelid")} = $3::text[]
        and ${foreignKeyColumnsSql("confkey", "confrelid")} = $4::text[]`,
    [projectFileSharedContentArchive.table, [currentFilesTable, manifestsTable], referenceColumns, keyColumns]
  );
  return rows[0]?.available === true;
}
