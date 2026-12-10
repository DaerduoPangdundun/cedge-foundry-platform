import type { SqlStudioTableReference } from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  SqlStudioServiceError
} from "../support/platform_sql_studio_internal.js";
import {
  SQL_WRITE_IDENTIFIER,
  sqlNormalizedWriteIdentifier
} from "../write/platform_sql_studio_write_support.js";

export interface SqlSetTableReferenceSpec {
  kind: "setReference";
  targetReference: string;
  referenceName: string;
  referenceType: SqlStudioTableReference["type"];
  mode: "create" | "createOrReplace" | "replace";
  ifNotExists: boolean;
  versionReference?: string;
  maxReferenceAgeDays?: number;
  minSnapshotsToKeep?: number;
  maxSnapshotAgeDays?: number;
}

export interface SqlDropTableReferenceSpec {
  kind: "dropReference";
  targetReference: string;
  referenceName: string;
  referenceType: SqlStudioTableReference["type"];
  ifExists: boolean;
}

export type SqlVersionControlSpec =
  | SqlSetTableReferenceSpec
  | SqlDropTableReferenceSpec;

export function sqlVersionControlSpec(sql: string): SqlVersionControlSpec | null {
  if (!/^\s*alter\s+table\b/iu.test(sql)) return null;
  const statement = sql.trim().replace(/;\s*$/u, "");
  const match = new RegExp(
    String.raw`^alter\s+table\s+(${SQL_WRITE_IDENTIFIER})\s+(create(?:\s+or\s+replace)?|replace|drop)\s+(branch|tag)\s+(?:(if\s+not\s+exists|if\s+exists)\s+)?(${SQL_WRITE_IDENTIFIER})([\s\S]*)$`,
    "iu"
  ).exec(statement);
  if (!match) return null;

  const targetReference = sqlNormalizedWriteIdentifier(match[1]!);
  const rawOperation = match[2]!.replace(/\s+/gu, " ").toLowerCase();
  const referenceType = match[3]!.toLowerCase() as SqlStudioTableReference["type"];
  const modifier = match[4]?.replace(/\s+/gu, " ").toLowerCase();
  const referenceName = sqlNormalizedWriteIdentifier(match[5]!);
  const tail = match[6]?.trim() ?? "";

  if (rawOperation === "drop") {
    if (modifier && modifier !== "if exists") {
      throw invalidVersionReference("DROP BRANCH and DROP TAG only accept IF EXISTS.");
    }
    if (tail) {
      throw invalidVersionReference("DROP BRANCH and DROP TAG do not accept version or retention clauses.");
    }
    return {
      kind: "dropReference",
      targetReference,
      referenceName,
      referenceType,
      ifExists: modifier === "if exists"
    };
  }

  if (modifier && (modifier !== "if not exists" || rawOperation !== "create")) {
    throw invalidVersionReference("IF NOT EXISTS is only valid with CREATE BRANCH or CREATE TAG.");
  }
  const retention = parseReferenceRetention(tail, referenceType);
  return {
    kind: "setReference",
    targetReference,
    referenceName,
    referenceType,
    mode: rawOperation === "create or replace"
      ? "createOrReplace"
      : rawOperation as "create" | "replace",
    ifNotExists: modifier === "if not exists",
    ...retention
  };
}

function parseReferenceRetention(
  tail: string,
  referenceType: SqlStudioTableReference["type"]
): Pick<
  SqlSetTableReferenceSpec,
  | "versionReference"
  | "maxReferenceAgeDays"
  | "minSnapshotsToKeep"
  | "maxSnapshotAgeDays"
> {
  if (!tail) return {};
  const match = /^(?:as\s+of\s+version\s+('(?:''|[^'])*'|\d+))?(?:\s*retain\s+(\d+)\s+days)?(?:\s*with\s+snapshot\s+retention\s+(\d+)\s+snapshots(?:\s+(\d+)\s+days)?)?$/iu.exec(tail);
  if (!match) {
    throw invalidVersionReference("The BRANCH or TAG version and retention clauses are malformed or out of order.");
  }
  const versionReference = match[1] ? sqlLiteralValue(match[1]) : undefined;
  const maxReferenceAgeDays = positiveInteger(match[2], "RETAIN");
  const minSnapshotsToKeep = positiveInteger(match[3], "WITH SNAPSHOT RETENTION");
  const maxSnapshotAgeDays = positiveInteger(match[4], "snapshot retention age");
  if (referenceType === "tag" && (minSnapshotsToKeep || maxSnapshotAgeDays)) {
    throw invalidVersionReference("WITH SNAPSHOT RETENTION is only valid for branches.");
  }
  return {
    ...(versionReference ? { versionReference } : {}),
    ...(maxReferenceAgeDays ? { maxReferenceAgeDays } : {}),
    ...(minSnapshotsToKeep ? { minSnapshotsToKeep } : {}),
    ...(maxSnapshotAgeDays ? { maxSnapshotAgeDays } : {})
  };
}

function positiveInteger(value: string | undefined, label: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw invalidVersionReference(`${label} requires a positive whole number.`);
  }
  return parsed;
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
