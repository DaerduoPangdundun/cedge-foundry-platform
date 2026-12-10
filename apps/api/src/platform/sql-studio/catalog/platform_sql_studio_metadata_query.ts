import type {
  SqlStudioTable,
  SqlStudioTableSnapshot,
  SqlStudioValue
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  sqlIdentifier,
  SqlStudioServiceError,
  type SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";
import {
  SQL_WRITE_IDENTIFIER,
  sqlNormalizedWriteIdentifier,
  sqlWriteTargetMatches
} from "../write/platform_sql_studio_write_support.js";
import { sqlEnsureTableSnapshot } from "../dialect/platform_sql_studio_version_sql.js";

export interface SqlMetadataQuery {
  sql: string;
  metadataTables: SqlStudioTable[];
}

type SqlStudioMetadataKind = "history" | "refs" | "snapshots";

export function sqlMetadataQuery(
  state: SqlStudioServiceState,
  sql: string
): SqlMetadataQuery {
  const metadataTables: SqlStudioTable[] = [];
  let metadataIndex = 0;
  const pattern = new RegExp(
    String.raw`\b(from|join)\s+(${SQL_WRITE_IDENTIFIER})\s*\.\s*(history|refs|snapshots)\b`,
    "giu"
  );
  const rewrittenSql = sql.replace(pattern, (
    _whole,
    keyword: string,
    rawTable: string,
    rawKind: string
  ) => {
    const kind = rawKind.toLowerCase() as SqlStudioMetadataKind;
    const reference = sqlNormalizedWriteIdentifier(rawTable);
    const target = state.savedResultTables.find((table) => (
      sqlWriteTargetMatches(table, sqlIdentifier(reference), reference)
    ));
    if (!target) throw invalidMetadataTable(`Iceberg table ${reference} was not found.`);
    if ((target.tableFormat ?? "iceberg") !== "iceberg") {
      throw invalidMetadataTable(`Metadata table ${kind} is only available for Iceberg tables.`);
    }
    sqlEnsureTableSnapshot(state, target);
    const virtualId = `__sql_studio_metadata_${sqlIdentifier(target.id)}_${kind}_${metadataIndex++}`;
    metadataTables.push(metadataTable(state, target, virtualId, kind));
    return `${keyword} ${virtualId}`;
  });
  return { sql: rewrittenSql, metadataTables };
}

function metadataTable(
  state: SqlStudioServiceState,
  target: SqlStudioTable,
  virtualId: string,
  kind: SqlStudioMetadataKind
): SqlStudioTable {
  if (kind === "history") return historyMetadataTable(state, target, virtualId);
  if (kind === "refs") return refsMetadataTable(state, target, virtualId);
  return snapshotMetadataTable(state, target, virtualId);
}

function snapshotMetadataTable(
  state: SqlStudioServiceState,
  target: SqlStudioTable,
  virtualId: string
): SqlStudioTable {
  const snapshots = state.tableSnapshots
    .filter((snapshot) => snapshot.tableId === target.id)
    .sort((left, right) => left.version - right.version);
  const rows = snapshots.map(snapshotMetadataRow);
  return {
    id: virtualId,
    name: `${target.name}.snapshots`,
    path: `${target.path}.snapshots`,
    folder: target.folder,
    rid: `${target.rid}.metadata.snapshots`,
    columns: [
      { id: "committed_at", label: "committed_at", type: "timestamp", nullable: false },
      { id: "snapshot_id", label: "snapshot_id", type: "long", nullable: false },
      { id: "parent_id", label: "parent_id", type: "long", nullable: true },
      { id: "operation", label: "operation", type: "string", nullable: false },
      { id: "manifest_list", label: "manifest_list", type: "string", nullable: true },
      { id: "summary", label: "summary", type: "map", nullable: false }
    ],
    rows,
    createdAt: snapshots[0]?.committedAt ?? target.createdAt,
    updatedAt: snapshots.at(-1)?.committedAt ?? target.updatedAt,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} rows`,
    inputs: [target.id],
    updatedVia: "SQL Studio Iceberg snapshots metadata"
  };
}

function snapshotMetadataRow(
  snapshot: SqlStudioTableSnapshot
): Record<string, SqlStudioValue> {
  return {
    committed_at: snapshot.committedAt,
    snapshot_id: snapshot.version,
    parent_id: parentSnapshotId(snapshot),
    operation: icebergSnapshotOperation(snapshot.operation),
    manifest_list: null,
    summary: {
      "total-records": String(snapshot.table.rowCount),
      "sql-studio.operation": snapshot.operation
    }
  };
}

function historyMetadataTable(
  state: SqlStudioServiceState,
  target: SqlStudioTable,
  virtualId: string
): SqlStudioTable {
  const snapshots = orderedSnapshots(state, target.id);
  return virtualMetadataTable(target, virtualId, "history", [
    { id: "made_current_at", label: "made_current_at", type: "timestamp", nullable: false },
    { id: "snapshot_id", label: "snapshot_id", type: "long", nullable: false },
    { id: "parent_id", label: "parent_id", type: "long", nullable: true },
    { id: "is_current_ancestor", label: "is_current_ancestor", type: "boolean", nullable: false }
  ], snapshots.map((snapshot) => ({
    made_current_at: snapshot.committedAt,
    snapshot_id: snapshot.version,
    parent_id: parentSnapshotId(snapshot),
    is_current_ancestor: true
  })), snapshots);
}

function refsMetadataTable(
  state: SqlStudioServiceState,
  target: SqlStudioTable,
  virtualId: string
): SqlStudioTable {
  const snapshots = orderedSnapshots(state, target.id);
  const currentSnapshotId = snapshots.at(-1)!.version;
  const rows: Array<Record<string, SqlStudioValue>> = [
    {
      name: "main",
      type: "BRANCH",
      snapshot_id: currentSnapshotId,
      max_reference_age_in_ms: null,
      min_snapshots_to_keep: null,
      max_snapshot_age_in_ms: null
    },
    ...state.tableReferences
      .filter((reference) => reference.tableId === target.id)
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((reference) => ({
        name: reference.name,
        type: reference.type.toUpperCase(),
        snapshot_id: reference.snapshotVersion,
        max_reference_age_in_ms: daysToMilliseconds(reference.maxReferenceAgeDays),
        min_snapshots_to_keep: reference.minSnapshotsToKeep ?? null,
        max_snapshot_age_in_ms: daysToMilliseconds(reference.maxSnapshotAgeDays)
      }))
  ];
  return virtualMetadataTable(target, virtualId, "refs", [
    { id: "name", label: "name", type: "string", nullable: false },
    { id: "type", label: "type", type: "string", nullable: false },
    { id: "snapshot_id", label: "snapshot_id", type: "long", nullable: false },
    {
      id: "max_reference_age_in_ms",
      label: "max_reference_age_in_ms",
      type: "long",
      nullable: true
    },
    {
      id: "min_snapshots_to_keep",
      label: "min_snapshots_to_keep",
      type: "long",
      nullable: true
    },
    {
      id: "max_snapshot_age_in_ms",
      label: "max_snapshot_age_in_ms",
      type: "long",
      nullable: true
    }
  ], rows, snapshots);
}

function virtualMetadataTable(
  target: SqlStudioTable,
  virtualId: string,
  kind: SqlStudioMetadataKind,
  columns: SqlStudioTable["columns"],
  rows: SqlStudioTable["rows"],
  snapshots: SqlStudioTableSnapshot[]
): SqlStudioTable {
  return {
    id: virtualId,
    name: `${target.name}.${kind}`,
    path: `${target.path}.${kind}`,
    folder: target.folder,
    rid: `${target.rid}.metadata.${kind}`,
    columns,
    rows,
    createdAt: snapshots[0]?.committedAt ?? target.createdAt,
    updatedAt: snapshots.at(-1)?.committedAt ?? target.updatedAt,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} rows`,
    inputs: [target.id],
    updatedVia: `SQL Studio Iceberg ${kind} metadata`
  };
}

function orderedSnapshots(
  state: SqlStudioServiceState,
  tableId: string
): SqlStudioTableSnapshot[] {
  return state.tableSnapshots
    .filter((snapshot) => snapshot.tableId === tableId)
    .sort((left, right) => left.version - right.version);
}

function parentSnapshotId(snapshot: SqlStudioTableSnapshot): number | null {
  return snapshot.version > 1 ? snapshot.version - 1 : null;
}

function daysToMilliseconds(days: number | undefined): number | null {
  return days === undefined ? null : days * 86_400_000;
}

function icebergSnapshotOperation(
  operation: SqlStudioTableSnapshot["operation"]
): "append" | "replace" | "overwrite" | "delete" {
  if (operation === "create" || operation === "insert") return "append";
  if (operation === "alter") return "replace";
  if (operation === "delete") return "delete";
  return "overwrite";
}

function invalidMetadataTable(message: string): SqlStudioServiceError {
  return new SqlStudioServiceError(message, 400, {
    code: SQL_STUDIO_QUERY_ERROR_CODES.invalidVersionReference
  });
}
