import { randomUUID } from "node:crypto";
import type {
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioTableSnapshot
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
  sqlResolveManagedAlterTarget,
  sqlWriteTargetMatches
} from "../write/platform_sql_studio_write_support.js";
import {
  sqlVersionControlSpec,
  type SqlSetTableReferenceSpec,
  type SqlVersionControlSpec
} from "./platform_sql_studio_reference_sql.js";

const MAX_UNREFERENCED_TABLE_SNAPSHOTS = 100;

type SqlStudioSnapshotOperation = SqlStudioTableSnapshot["operation"];

export interface SqlTimeTravelQuery {
  sql: string;
  snapshotTables: SqlStudioTable[];
}

export { sqlVersionControlSpec };

export function executeSqlVersionControl(
  state: SqlStudioServiceState,
  sql: string,
  spec: SqlVersionControlSpec,
  worksheetId: string | undefined,
  mirrorTables: SqlStudioTable[],
  timing: { now?: () => number; startedAtMs: number }
): SqlStudioExecution {
  const target = sqlResolveManagedAlterTarget(
    spec.targetReference,
    state.savedResultTables,
    mirrorTables
  );
  const completedAtMs = Math.max(timing.startedAtMs, (timing.now ?? Date.now)());
  const completedAt = new Date(completedAtMs).toISOString();
  sqlEnsureTableSnapshot(state, target);
  const label = spec.kind === "setReference"
    ? setReference(state, target, spec, completedAt)
    : dropReference(state, target, spec);
  const historyItem: SqlStudioHistoryItem = {
    id: `history-${randomUUID()}`,
    label,
    status: "succeeded",
    durationMs: completedAtMs - timing.startedAtMs,
    startedAt: new Date(timing.startedAtMs).toISOString(),
    completedAt,
    sql,
    ...(worksheetId ? { worksheetId } : {}),
    sourceTableId: target.id,
    resultTableId: target.id
  };
  state.historyItems = [historyItem, ...state.historyItems];
  return {
    id: historyItem.id,
    status: "succeeded",
    sql,
    durationMs: historyItem.durationMs,
    startedAt: historyItem.startedAt,
    completedAt,
    rowLimit: 0,
    cached: false,
    result: sqlTableWithSnapshotSummary(state, target)
  };
}

export function sqlCommitTableSnapshot(
  state: SqlStudioServiceState,
  table: SqlStudioTable,
  operation: SqlStudioSnapshotOperation,
  committedAt: string
): SqlStudioTableSnapshot {
  const currentVersion = state.tableSnapshots
    .filter((snapshot) => snapshot.tableId === table.id)
    .reduce((maximum, snapshot) => Math.max(maximum, snapshot.version), 0);
  const snapshot: SqlStudioTableSnapshot = {
    tableId: table.id,
    version: currentVersion + 1,
    committedAt,
    operation,
    table: snapshotTableCopy(table)
  };
  const allTableSnapshots = [
    snapshot,
    ...state.tableSnapshots
      .filter((candidate) => candidate.tableId === table.id)
      .sort((left, right) => right.version - left.version)
  ];
  const referencedVersions = referenceRetainedSnapshotVersions(
    state,
    table.id,
    allTableSnapshots
  );
  const retainedTableSnapshots = allTableSnapshots.filter((candidate, index) => (
    index < MAX_UNREFERENCED_TABLE_SNAPSHOTS
    || referencedVersions.has(candidate.version)
  ));
  state.tableSnapshots = [
    ...retainedTableSnapshots,
    ...state.tableSnapshots.filter((candidate) => candidate.tableId !== table.id)
  ];
  return snapshot;
}

function referenceRetainedSnapshotVersions(
  state: SqlStudioServiceState,
  tableId: string,
  snapshots: SqlStudioTableSnapshot[]
): Set<number> {
  const retained = new Set<number>();
  const newestTimestamp = snapshots.reduce(
    (maximum, snapshot) => Math.max(maximum, Date.parse(snapshot.committedAt)),
    Number.NEGATIVE_INFINITY
  );
  for (const reference of state.tableReferences.filter((item) => item.tableId === tableId)) {
    retained.add(reference.snapshotVersion);
    if (reference.type !== "branch") continue;
    const branchSnapshots = snapshots
      .filter((snapshot) => snapshot.version <= reference.snapshotVersion)
      .sort((left, right) => right.version - left.version);
    for (const snapshot of branchSnapshots.slice(0, reference.minSnapshotsToKeep ?? 0)) {
      retained.add(snapshot.version);
    }
    if (reference.maxSnapshotAgeDays && Number.isFinite(newestTimestamp)) {
      const cutoff = newestTimestamp - reference.maxSnapshotAgeDays * 86_400_000;
      for (const snapshot of branchSnapshots) {
        if (Date.parse(snapshot.committedAt) >= cutoff) retained.add(snapshot.version);
      }
    }
  }
  return retained;
}

export function sqlEnsureStateTableSnapshots(state: SqlStudioServiceState): void {
  state.savedResultTables.forEach((table) => sqlEnsureTableSnapshot(state, table));
}

export function sqlTableWithSnapshotSummary(
  state: SqlStudioServiceState,
  table: SqlStudioTable
): SqlStudioTable {
  const snapshots = tableSnapshots(state, table.id);
  const current = snapshots.at(-1);
  if (!current) return table;
  return {
    ...table,
    snapshotSummary: {
      currentVersion: current.version,
      snapshotCount: snapshots.length,
      committedAt: current.committedAt,
      references: state.tableReferences
        .filter((reference) => reference.tableId === table.id)
        .map(({ tableId: _tableId, ...reference }) => reference)
        .sort((left, right) => left.name.localeCompare(right.name))
    }
  };
}

export function sqlTimeTravelQuery(
  state: SqlStudioServiceState,
  sql: string
): SqlTimeTravelQuery {
  const snapshotTables: SqlStudioTable[] = [];
  let snapshotIndex = 0;
  const pattern = new RegExp(
    String.raw`\b(from|join)\s+(${SQL_WRITE_IDENTIFIER})\s+(version|timestamp)\s+as\s+of\s+('(?:''|[^'])*'|\d+)`,
    "giu"
  );
  const rewrittenSql = sql.replace(
    pattern,
    (_whole, keyword: string, rawTable: string, mode: string, rawReference: string) => {
      const targetReference = sqlNormalizedWriteIdentifier(rawTable);
      const target = state.savedResultTables.find((table) => (
        sqlWriteTargetMatches(table, targetReference, targetReference)
      ));
      if (!target) {
        throw invalidVersionReference(
          `Time travel requires a SQL Studio-managed Iceberg table; ${targetReference} was not found.`
        );
      }
      sqlEnsureTableSnapshot(state, target);
      const reference = sqlLiteralValue(rawReference);
      const snapshot = mode.toLowerCase() === "timestamp"
        ? snapshotAtTimestamp(state, target.id, reference)
        : sqlSnapshotAtVersion(state, target.id, reference);
      const virtualId = `__sql_studio_snapshot_${sqlIdentifier(target.id)}_v${snapshot.version}_${snapshotIndex++}`;
      snapshotTables.push({
        ...snapshotTableCopy(snapshot.table),
        id: virtualId,
        name: target.name,
        path: target.path,
        rid: `${target.rid}.snapshot.${snapshot.version}`,
        snapshotSummary: {
          currentVersion: snapshot.version,
          snapshotCount: tableSnapshots(state, target.id).length,
          committedAt: snapshot.committedAt,
          references: []
        },
        updatedVia: `SQL Studio VERSION AS OF ${snapshot.version}`
      });
      return `${keyword} ${virtualId}`;
    }
  );
  return { sql: rewrittenSql, snapshotTables };
}

function setReference(
  state: SqlStudioServiceState,
  target: SqlStudioTable,
  spec: SqlSetTableReferenceSpec,
  updatedAt: string
): string {
  const existing = state.tableReferences.find((reference) => (
    reference.tableId === target.id
    && reference.name.toLowerCase() === spec.referenceName.toLowerCase()
  ));
  if (existing && existing.type !== spec.referenceType) {
    throw invalidVersionReference(
      `${existing.type} ${spec.referenceName} already exists for ${target.name}.`
    );
  }
  if (existing && spec.mode === "create" && spec.ifNotExists) {
    return spec.referenceType === "branch" ? "Branch unchanged" : "Tag unchanged";
  }
  if (existing && spec.mode === "create") {
    throw invalidVersionReference(
      `${existing.type} ${spec.referenceName} already exists for ${target.name}.`
    );
  }
  if (!existing && spec.mode === "replace") {
    throw invalidVersionReference(
      `${spec.referenceType} ${spec.referenceName} does not exist for ${target.name}.`
    );
  }
  const snapshot = spec.versionReference
    ? sqlSnapshotAtVersion(state, target.id, spec.versionReference)
    : tableSnapshots(state, target.id).at(-1)!;
  state.tableReferences = [
    {
      tableId: target.id,
      name: spec.referenceName,
      type: spec.referenceType,
      snapshotVersion: snapshot.version,
      createdAt: existing?.createdAt ?? updatedAt,
      ...(existing ? { updatedAt } : {}),
      ...(spec.maxReferenceAgeDays ? { maxReferenceAgeDays: spec.maxReferenceAgeDays } : {}),
      ...(spec.minSnapshotsToKeep ? { minSnapshotsToKeep: spec.minSnapshotsToKeep } : {}),
      ...(spec.maxSnapshotAgeDays ? { maxSnapshotAgeDays: spec.maxSnapshotAgeDays } : {})
    },
    ...state.tableReferences.filter((reference) => reference !== existing)
  ];
  const replaced = Boolean(existing);
  if (spec.referenceType === "branch") return replaced ? "Branch replaced" : "Branch created";
  return replaced ? "Tag replaced" : "Tag created";
}

function dropReference(
  state: SqlStudioServiceState,
  target: SqlStudioTable,
  spec: Extract<SqlVersionControlSpec, { kind: "dropReference" }>
): string {
  const reference = state.tableReferences.find((candidate) => (
    candidate.tableId === target.id
    && candidate.type === spec.referenceType
    && candidate.name.toLowerCase() === spec.referenceName.toLowerCase()
  ));
  if (!reference) {
    if (spec.ifExists) {
      return spec.referenceType === "branch" ? "Branch unchanged" : "Tag unchanged";
    }
    throw invalidVersionReference(
      `${spec.referenceType} ${spec.referenceName} does not exist for ${target.name}.`
    );
  }
  state.tableReferences = state.tableReferences.filter((candidate) => candidate !== reference);
  return spec.referenceType === "branch" ? "Branch dropped" : "Tag dropped";
}

export function sqlSnapshotAtVersion(
  state: SqlStudioServiceState,
  tableId: string,
  reference: string
): SqlStudioTableSnapshot {
  const version = /^\d+$/u.test(reference)
    ? Number(reference)
    : state.tableReferences.find((candidate) => (
        candidate.tableId === tableId
        && candidate.name.toLowerCase() === reference.toLowerCase()
      ))?.snapshotVersion;
  const snapshot = version === undefined
    ? undefined
    : state.tableSnapshots.find((candidate) => (
        candidate.tableId === tableId && candidate.version === version
      ));
  if (!snapshot) {
    throw invalidVersionReference(`Snapshot or reference ${reference} does not exist.`);
  }
  return snapshot;
}

function snapshotAtTimestamp(
  state: SqlStudioServiceState,
  tableId: string,
  reference: string
): SqlStudioTableSnapshot {
  const timestamp = Date.parse(reference);
  if (!Number.isFinite(timestamp)) {
    throw invalidVersionReference(`TIMESTAMP AS OF value ${reference} is not a valid timestamp.`);
  }
  const snapshot = tableSnapshots(state, tableId)
    .filter((candidate) => Date.parse(candidate.committedAt) <= timestamp)
    .at(-1);
  if (!snapshot) {
    throw invalidVersionReference(`No table snapshot exists at or before ${reference}.`);
  }
  return snapshot;
}

export function sqlEnsureTableSnapshot(
  state: SqlStudioServiceState,
  table: SqlStudioTable
): void {
  if (state.tableSnapshots.some((snapshot) => snapshot.tableId === table.id)) return;
  sqlCommitTableSnapshot(state, table, "create", table.createdAt || table.updatedAt);
}

function tableSnapshots(
  state: SqlStudioServiceState,
  tableId: string
): SqlStudioTableSnapshot[] {
  return state.tableSnapshots
    .filter((snapshot) => snapshot.tableId === tableId)
    .sort((left, right) => left.version - right.version);
}

function snapshotTableCopy(table: SqlStudioTable): SqlStudioTable {
  const { snapshotSummary: _snapshotSummary, ...source } = table;
  return structuredClone(source);
}

function sqlLiteralValue(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("'") && trimmed.endsWith("'")
    ? trimmed.slice(1, -1).replace(/''/gu, "'")
    : trimmed;
}

function invalidVersionReference(message: string): SqlStudioServiceError {
  return new SqlStudioServiceError(
    message,
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.invalidVersionReference }
  );
}
