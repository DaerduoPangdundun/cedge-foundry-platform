import { randomUUID } from "node:crypto";
import type {
  SqlStudioColumn,
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioValue
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import type {
  LocalizedText,
  OntologyObjectTypeDefinition,
  OntologyPropertyType
} from "#shared/ontology";
import type { PlatformObjectQueryResponse } from "#shared/objects";
import {
  bindOntologySqlFunctionQuery,
  parseOntologySqlFunctionSource
} from "#shared";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  SqlStudioServiceError,
  type SqlStudioProjectContext,
  type SqlStudioRequestContext,
  type SqlStudioServiceOptions,
  type SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";
import {
  sqlTableForPrimaryFrom,
  sqlWithoutComments,
  validateSqlStatement
} from "./platform_sql_studio_data_sql.js";

export function sqlStudioObjectTypeTables(
  ontology: SqlStudioServiceOptions["ontology"],
  project: SqlStudioProjectContext
): SqlStudioTable[] {
  if (!ontology) return [];
  const registry = ontology.registry({ projectId: project.id, scope: "project" });
  return registry.objectTypes.map((objectType) => sqlStudioObjectTypeTable(objectType, project, registry.generatedAt));
}

export async function executeObjectSql(
  project: SqlStudioProjectContext,
  state: SqlStudioServiceState,
  sql: string,
  worksheetId: string | undefined,
  rowLimit: number,
  objectTypes: SqlStudioTable[],
  options: SqlStudioServiceOptions,
  filters: SqlStudioRequestContext | undefined,
  timing: { now?: () => number; startedAtMs: number }
): Promise<SqlStudioExecution> {
  if (!options.objects || !options.ontology) {
    throw new SqlStudioServiceError(
      "SQL Studio Object mode requires an authoritative ontology object-instance query service.",
      501,
      { code: "sql_studio.object_query_unavailable" }
    );
  }
  if (!filters?.principal?.id || (filters.actor && filters.principal.id !== filters.actor)) {
    throw new SqlStudioServiceError(
      "SQL Studio Object mode requires the current authoritative principal.",
      403,
      { code: "sql_studio.object_principal_unavailable" }
    );
  }
  const sourceSql = sqlWithoutComments(sql);
  let executableSql: string;
  if (/^DECLARE\b/iu.test(sourceSql.trim())) {
    try {
      const functionSource = parseOntologySqlFunctionSource(sourceSql);
      executableSql = bindOntologySqlFunctionQuery(
        functionSource,
        Object.fromEntries(functionSource.parameters.map((parameter) => [
          parameter.inputId,
          parameter.defaultValue
        ]))
      );
    } catch (error) {
      throw new SqlStudioServiceError(
        error instanceof Error ? error.message : "Ontology SQL parameter declarations are invalid.",
        400,
        {
          code: error && typeof error === "object" && "code" in error
            ? String((error as { code: unknown }).code)
            : "ontology_sql_source_invalid"
        }
      );
    }
  } else {
    executableSql = normalizeLegacyObjectTypeSql(sourceSql);
  }
  validateSqlStatement(executableSql, false);
  const table = sqlTableForPrimaryFrom(executableSql, objectTypes);
  if (!table?.targetObjectTypeId) {
    throw new SqlStudioServiceError(
      "SQL Studio cannot resolve the Object Type referenced by this query.",
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownDataSource }
    );
  }
  const tenant = platformTenantScope(filters);
  const response = await options.objects.query({
    objectTypeId: table.targetObjectTypeId,
    query: executableSql,
    limit: rowLimit,
    projectId: project.id,
    scope: "project"
  }, {
    ...tenant,
    mode: "read",
    projectId: project.id,
    scope: "project",
    principal: filters.principal
  }, {
    maximumResponseRecords: rowLimit
  });
  if (response.queryMode !== "sql" || !response.rows || !response.columns) {
    throw new SqlStudioServiceError(
      "The authoritative Object query service rejected this SQL shape.",
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
    );
  }
  return sqlStudioObjectExecution(state, sql, worksheetId, rowLimit, table, response, timing);
}

function sqlStudioObjectTypeTable(
  objectType: OntologyObjectTypeDefinition,
  project: SqlStudioProjectContext,
  generatedAt: string
): SqlStudioTable {
  const name = localizedTextValue(objectType.label) || objectType.apiName || objectType.id;
  const rowCount = objectType.objectCount ?? objectType.sampleCount ?? 0;
  return {
    id: `object-type:${objectType.id}`,
    name,
    path: `${project.path}/ontology/${objectType.id}`,
    folder: "object_types",
    rid: objectType.rid ?? `ri.ontology.main.object-type.${objectType.id}`,
    columns: objectType.properties.map((property) => ({
      id: property.apiName ?? property.id,
      label: localizedTextValue(property.label) || property.apiName || property.id,
      type: sqlStudioColumnTypeForOntology(property.type)
    })),
    rows: [],
    createdAt: generatedAt,
    updatedAt: generatedAt,
    rowCount,
    sizeLabel: `${rowCount.toLocaleString()} objects`,
    targetObjectTypeId: objectType.id,
    updatedVia: "Ontology object index"
  };
}

function sqlStudioObjectExecution(
  state: SqlStudioServiceState,
  sql: string,
  worksheetId: string | undefined,
  rowLimit: number,
  sourceTable: SqlStudioTable,
  response: PlatformObjectQueryResponse,
  timing: { now?: () => number; startedAtMs: number }
): SqlStudioExecution {
  const completedAtMs = Math.max(timing.startedAtMs, (timing.now ?? Date.now)());
  const completedAt = new Date(completedAtMs).toISOString();
  const rows = (response.rows ?? []).map(sqlStudioObjectRow);
  const propertiesById = new Map(sourceTable.columns.map((column) => [column.id.toLowerCase(), column]));
  const columns = (response.columns ?? []).map((id) => propertiesById.get(id.toLowerCase()) ?? ({
    id,
    label: id,
    type: sqlStudioColumnTypeForValues(rows.map((row) => row[id]))
  }));
  const result: SqlStudioTable = {
    ...sourceTable,
    id: `object-query:${sourceTable.targetObjectTypeId ?? sourceTable.id}`,
    name: `${sourceTable.name} query`,
    columns,
    rows,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} objects`,
    updatedAt: completedAt
  };
  const historyItem: SqlStudioHistoryItem = {
    id: `history-${randomUUID()}`,
    label: "Object query executed",
    status: "succeeded",
    durationMs: completedAtMs - timing.startedAtMs,
    startedAt: new Date(timing.startedAtMs).toISOString(),
    completedAt,
    sql,
    ...(worksheetId ? { worksheetId } : {}),
    sourceTableId: sourceTable.id
  };
  state.historyItems = [historyItem, ...state.historyItems];
  return {
    id: historyItem.id,
    status: "succeeded",
    sql,
    durationMs: historyItem.durationMs,
    startedAt: historyItem.startedAt,
    completedAt,
    rowLimit,
    cached: false,
    result
  };
}

function normalizeLegacyObjectTypeSql(sql: string): string {
  return sql.replace(/\bfrom\s+object_type\s*\(\s*(`[^`]+`|"[^"]+"|\[[^\]]+\]|[^)\s]+)\s*\)/iu, "FROM $1");
}

function localizedTextValue(value: LocalizedText): string {
  return typeof value === "string" ? value.trim() : value.default.trim();
}

function sqlStudioColumnTypeForOntology(type: OntologyPropertyType): SqlStudioColumn["type"] {
  if (type === "boolean") return "boolean";
  if (["integer", "short", "byte", "long"].includes(type)) return "long";
  if (["float", "double", "decimal", "number"].includes(type)) return "double";
  if (type === "date") return "date";
  if (["timestamp", "datetime"].includes(type)) return "timestamp";
  return "string";
}

function sqlStudioColumnTypeForValues(values: SqlStudioValue[]): SqlStudioColumn["type"] {
  const present = values.find((value) => value !== null);
  if (typeof present === "boolean") return "boolean";
  if (typeof present === "number") return Number.isInteger(present) ? "long" : "double";
  if (Array.isArray(present)) return "array";
  if (present && typeof present === "object") return "map";
  return "string";
}

function sqlStudioObjectRow(row: Record<string, unknown>): Record<string, SqlStudioValue> {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, sqlStudioObjectCell(value)]));
}

function sqlStudioObjectCell(value: unknown): SqlStudioValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map(sqlStudioObjectCell);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      sqlStudioObjectCell(item)
    ]));
  }
  return String(value);
}
