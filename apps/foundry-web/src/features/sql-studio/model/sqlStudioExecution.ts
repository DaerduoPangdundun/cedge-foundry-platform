import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import type { SqlStudioTable } from "#shared/sql-studio";
import type { I18nApi } from "../../../i18n/core";
import { ApiError } from "../../../shared/api";
import type { SqlStudioSourceMode } from "./sqlStudioTypes";

export function sqlStudioExecutionErrorMessage(error: unknown, i18n: I18nApi): string {
  const body = error instanceof ApiError && error.body && typeof error.body === "object" && !Array.isArray(error.body)
    ? error.body as Record<string, unknown>
    : null;
  const code = typeof body?.code === "string" ? body.code : null;
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unknownField) {
    const field = typeof body?.field === "string" ? body.field : i18n.t("sqlStudio.error.unknownFieldFallback");
    return i18n.t("sqlStudio.error.unknownField", { field });
  }
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unknownDataSource) return i18n.t("sqlStudio.error.unknownDataSource");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection) return i18n.t("sqlStudio.error.unsupportedProjection");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unsupportedFilter) return i18n.t("sqlStudio.error.unsupportedFilter");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unsupportedOrdering) return i18n.t("sqlStudio.error.unsupportedOrdering");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unsupportedPagination) return i18n.t("sqlStudio.error.unsupportedPagination");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape) return i18n.t("sqlStudio.error.unsupportedQueryShape");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement) return i18n.t("sqlStudio.error.unsupportedStatement");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.writeConflict) return i18n.t("sqlStudio.error.writeConflict");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly) return i18n.t("sqlStudio.error.writeTargetReadOnly");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.writeFormatReadOnly) return i18n.t("sqlStudio.error.writeFormatReadOnly");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.alterFormatReadOnly) return i18n.t("sqlStudio.error.alterFormatReadOnly");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch) return i18n.t("sqlStudio.error.writeSchemaMismatch");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.aiUnavailable) return i18n.t("sqlStudio.error.aiUnavailable");
  if (code === SQL_STUDIO_QUERY_ERROR_CODES.aiInvalidResponse) return i18n.t("sqlStudio.error.aiInvalidResponse");
  return error instanceof Error ? error.message : i18n.t("sqlStudio.error.executionFailed");
}

export function isSqlStudioAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function sqlStudioObjectTypeQuery(table: SqlStudioTable) {
  const selectedColumns = table.columns.slice(0, 4).map((column) => `  ${column.id}`).join(",\n");
  return `SELECT\n${selectedColumns}\nFROM \`${table.rid}\`\nLIMIT 100;`;
}

export function isSqlStudioObjectModeSql(sql: string) {
  const normalized = sql.trim().toLowerCase();
  return normalized.includes("object_type(") || normalized.includes("ri.ontology");
}

export function isSqlStudioObjectModeRunnableSql(sql: string) {
  const normalized = sql.trim().toLowerCase();
  return /^(select|with|declare)\b/u.test(normalized) && isSqlStudioObjectModeSql(normalized);
}

export function sqlStudioModeMismatchNotice(
  sql: string,
  sourceMode: SqlStudioSourceMode,
  i18n: I18nApi
) {
  const normalized = sql.trim();
  if (!normalized) return null;
  if (sourceMode === "objectTypes" && !isSqlStudioObjectModeRunnableSql(normalized)) {
    return i18n.t("sqlStudio.result.objectModeDraftNotice");
  }
  if (sourceMode === "datasources" && isSqlStudioObjectModeSql(normalized)) {
    return i18n.t("sqlStudio.result.dataModeDraftNotice");
  }
  return null;
}
