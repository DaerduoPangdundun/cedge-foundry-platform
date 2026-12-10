import type {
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
  sqlWriteTargetMatches
} from "../write/platform_sql_studio_write_support.js";
import {
  sqlEnsureTableSnapshot,
  sqlSnapshotAtVersion
} from "../dialect/platform_sql_studio_version_sql.js";

export interface SqlReferenceQualifiedQuery {
  sql: string;
  snapshotTables: SqlStudioTable[];
}

/**
 * Rewrites the official Iceberg `reference`.`table` relation form into immutable
 * virtual snapshot tables before the regular SELECT and JOIN parsers run.
 */
export function sqlReferenceQualifiedQuery(
  state: SqlStudioServiceState,
  sql: string
): SqlReferenceQualifiedQuery {
  const snapshotTables: SqlStudioTable[] = [];
  let snapshotIndex = 0;
  const pattern = new RegExp(
    String.raw`\b(from|join)\s+(${SQL_WRITE_IDENTIFIER})\s*\.\s*(${SQL_WRITE_IDENTIFIER})`,
    "giu"
  );
  const rewrittenSql = sql.replace(
    pattern,
    (whole, keyword: string, rawLeft: string, rawRight: string) => {
      const relation = qualifiedReferenceRelation(state, rawLeft, rawRight);
      if (!relation) return whole;
      const { target, reference } = relation;
      sqlEnsureTableSnapshot(state, target);
      const snapshot = sqlSnapshotAtVersion(state, target.id, reference);
      const virtualId = [
        "__sql_studio_reference",
        sqlIdentifier(target.id),
        `v${snapshot.version}`,
        snapshotIndex++
      ].join("_");
      snapshotTables.push(referenceSnapshotTable(state, target, snapshot, virtualId, reference));
      return `${keyword} ${virtualId}`;
    }
  );
  return { sql: rewrittenSql, snapshotTables };
}

function qualifiedReferenceRelation(
  state: SqlStudioServiceState,
  rawLeft: string,
  rawRight: string
): { target: SqlStudioTable; reference: string } | null {
  const left = sqlNormalizedWriteIdentifier(rawLeft);
  const right = sqlNormalizedWriteIdentifier(rawRight);
  const rightTarget = managedTable(state, right);
  if (rightTarget) return { target: rightTarget, reference: left };
  const leftTarget = managedTable(state, left);
  const suffix = /^(branch|tag)_(.+)$/iu.exec(right);
  if (!leftTarget || !suffix?.[1] || !suffix[2]) return null;
  const reference = state.tableReferences.find((candidate) => (
    candidate.tableId === leftTarget.id
    && candidate.type === suffix[1].toLowerCase()
    && candidate.name.toLowerCase() === suffix[2]!.toLowerCase()
  ));
  if (!reference) {
    throw new SqlStudioServiceError(
      `${suffix[1]} ${suffix[2]} does not exist for ${leftTarget.name}.`,
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.invalidVersionReference }
    );
  }
  return {
    target: leftTarget,
    reference: reference.name
  };
}

function managedTable(
  state: SqlStudioServiceState,
  reference: string
): SqlStudioTable | undefined {
  return state.savedResultTables.find((table) => (
    sqlWriteTargetMatches(table, sqlIdentifier(reference), reference)
  ));
}

function referenceSnapshotTable(
  state: SqlStudioServiceState,
  target: SqlStudioTable,
  snapshot: SqlStudioTableSnapshot,
  virtualId: string,
  reference: string
): SqlStudioTable {
  const { snapshotSummary: _snapshotSummary, ...source } = snapshot.table;
  return {
    ...structuredClone(source),
    id: virtualId,
    name: target.name,
    path: target.path,
    rid: `${target.rid}.reference.${reference}.snapshot.${snapshot.version}`,
    snapshotSummary: {
      currentVersion: snapshot.version,
      snapshotCount: state.tableSnapshots.filter((item) => item.tableId === target.id).length,
      committedAt: snapshot.committedAt,
      references: []
    },
    updatedVia: `SQL Studio reference ${reference} at version ${snapshot.version}`
  };
}
