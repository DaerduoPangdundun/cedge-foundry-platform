import type { SqlStudioColumnType, SqlStudioTable } from "#shared/sql-studio";
import type { I18nApi } from "../../../i18n/core";
import type { DatasetPreviewColumnType, DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { sqlStudioDisplayValue } from "./sqlStudioResultData";

export function formatSqlStudioRowCount(table: SqlStudioTable, i18n: Pick<I18nApi, "number">): string {
  const count = i18n.number(table.rowCount);
  return table.rowCountMode === "lower_bound" ? `≥${count}` : count;
}

export function typeGlyph(type: SqlStudioColumnType): string {
  if (type === "long" || type === "double") return "123";
  if (type === "boolean") return "T/F";
  if (type === "date" || type === "timestamp") return "time";
  if (type === "array") return "[]";
  if (type === "map" || type === "struct") return "{}";
  return "99";
}

function datasetPreviewColumnType(type: SqlStudioColumnType): DatasetPreviewColumnType {
  if (type === "long") return "integer";
  if (type === "date") return "date";
  if (type === "timestamp") return "timestamp";
  if (type === "array" || type === "map" || type === "struct") return "string";
  return type;
}

export function sqlStudioTablePreviewTable(table: SqlStudioTable, limit = 108): DatasetPreviewTable {
  return {
    columns: table.columns.map((column) => ({
      id: column.id,
      label: column.label,
      type: datasetPreviewColumnType(column.type)
    })),
    ...(table.columns.some((column) => column.id === "_source_primary_key")
      ? { identityColumnId: "_source_primary_key" }
      : {}),
    rows: table.rows.slice(0, limit).map((row) => (
      Object.fromEntries(table.columns.map((column) => [column.id, sqlStudioDisplayValue(row[column.id])]))
    )),
    totalRows: table.rowCount
  };
}

export function datasetSchemaJson(table: SqlStudioTable): string {
  return JSON.stringify({
    fieldSchemaList: table.columns.map((column) => ({
      type: column.type.toUpperCase(),
      name: column.id,
      nullable: column.nullable ?? true,
      userDefinedTypeClass: null,
      customMetadata: column.comment ? { comment: column.comment } : {},
      arraySubtype: null,
      precision: null,
      scale: null,
      mapKeyType: null,
      mapValueType: null,
      subSchemas: null
    }))
  }, null, 2);
}

export function sqlStudioWriteOrderLabel(order: NonNullable<SqlStudioTable["writeOrder"]>): string {
  const fields = order.fields
    .map((field) => `${field.columnId} ${field.direction.toUpperCase()}`)
    .join(", ");
  if (order.mode === "unordered") return "UNORDERED";
  if (order.mode === "ordered") return `ORDERED BY ${fields}`;
  if (order.mode === "locallyOrdered") return `LOCALLY ORDERED BY ${fields}`;
  return fields
    ? `DISTRIBUTED BY PARTITION · LOCALLY ORDERED BY ${fields}`
    : "DISTRIBUTED BY PARTITION";
}

export function tableToProjectResource(table: SqlStudioTable, projectId: string): PlatformProjectResourceRecord {
  return {
    resourceId: table.id,
    projectId,
    name: table.name,
    kind: "file",
    resourceType: "dataset",
    status: "active",
    icon: "panel-table",
    createdAt: table.createdAt,
    createdBy: "SQL Studio",
    updatedAt: table.updatedAt,
    updatedBy: "SQL Studio",
    tags: ["sql-studio"],
    section: "datasetPreview",
    metadata: {
      datasetRid: table.rid,
      locationDisplay: table.path,
      parentFolderName: table.folder,
      parentFolderPath: table.path.split("/").slice(0, -1).join("/"),
      source: "sql-studio",
      rowCount: table.rowCount,
      columns: table.columns.length,
      typeDisplay: "Dataset",
      sizeDisplay: `${table.columns.length} columns | ${table.rowCountMode === "lower_bound" ? "≥" : ""}${table.rowCount} rows | ${table.sizeLabel}`,
      updatedViaDisplay: table.updatedVia ?? "SQL Studio",
      ...(table.writeOrder ? { sqlStudioWriteOrderDisplay: sqlStudioWriteOrderLabel(table.writeOrder) } : {}),
      ...(table.identifierFields?.length
        ? { sqlStudioIdentifierFieldsDisplay: table.identifierFields.join(", ") }
        : {}),
      ...(table.sourceId ? { dataConnectionSourceId: table.sourceId } : {}),
      ...(table.syncId ? { dataConnectionSyncId: table.syncId } : {}),
      ...(table.targetDatasetId ? { dataConnectionTargetDatasetId: table.targetDatasetId } : {}),
      ...(table.targetObjectTypeId ? { dataConnectionTargetObjectTypeId: table.targetObjectTypeId } : {}),
      ...(table.mirrorId ? { dataConnectionMirrorId: table.mirrorId } : {}),
      ...(table.lastRunId ? { dataConnectionLastRunId: table.lastRunId } : {}),
      ...(table.lastRunAt ? { dataConnectionLastRunAt: table.lastRunAt } : {}),
      ...(table.checkpointId ? { dataConnectionCheckpointId: table.checkpointId } : {}),
      ...(table.checkpointCursor ? { dataConnectionCheckpointCursor: table.checkpointCursor } : {}),
      ...(table.checkpointStatus ? { dataConnectionCheckpointStatus: table.checkpointStatus } : {}),
      ...(table.checkpointUpdatedAt ? { dataConnectionCheckpointUpdatedAt: table.checkpointUpdatedAt } : {}),
      ...(table.updatedVia === "Data Connection mirror" ? { dataConnectionMirrorRows: table.rowCount } : {})
    }
  };
}

export function formatDuration(ms: number): string {
  if (ms >= 1000) {
    const seconds = Math.floor(ms / 1000);
    const remainder = ms % 1000;
    return remainder ? `${seconds}s ${remainder}ms` : `${seconds}s`;
  }
  return `${ms}ms`;
}

export function formatBuildTimestamp(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "medium"
  }).format(date);
}
