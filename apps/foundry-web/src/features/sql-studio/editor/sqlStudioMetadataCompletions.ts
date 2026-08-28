import {
  SQL_STUDIO_ICEBERG_METADATA_RELATIONS,
  sqlStudioMetadataRelationPath
} from "../model/sqlStudioMetadataRelations";

export interface SqlStudioMetadataCompletionTable {
  name: string;
  path: string;
  rid: string;
  tableFormat?: "iceberg" | "parquet" | "avro";
}

export interface SqlStudioMetadataCompletion {
  label: string;
  detail: string;
  filterText: string;
  insertText: string;
}

export function sqlStudioMetadataCompletions(
  tables: SqlStudioMetadataCompletionTable[]
): SqlStudioMetadataCompletion[] {
  return tables
    .filter((table) => table.tableFormat === "iceberg")
    .flatMap((table) => SQL_STUDIO_ICEBERG_METADATA_RELATIONS.map(({ kind, description }) => ({
      label: `${table.name}.${kind}`,
      detail: `Iceberg ${description} metadata table · ${table.path}`,
      filterText: `${table.name} ${table.path} ${table.rid} ${kind} metadata`,
      insertText: sqlStudioMetadataRelationPath(table, kind)
    })));
}
