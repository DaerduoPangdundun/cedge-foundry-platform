import { createHash } from "node:crypto";
import type { RestApiMissingIdentityPolicy } from "./rest_connector_config.js";

export interface RestApiRecordIdentityResult {
  mode: "configured_primary_key" | "content_addressed";
  rowKeys: string[];
  records: Array<Record<string, unknown>>;
  skippedRecords: number;
  skippedRowIndexes: number[];
}

class RestApiMissingPrimaryKeyError extends Error {
  constructor(public readonly path: string, public readonly rowIndex: number) {
    super(`REST API primary key path ${path} is missing for record ${rowIndex + 1}`);
    this.name = "RestApiMissingPrimaryKeyError";
  }
}

export function restApiRecordRowIdentity(
  records: Array<Record<string, unknown>>,
  primaryKeyPaths: string[],
  missingIdentityPolicy: RestApiMissingIdentityPolicy = "error"
): RestApiRecordIdentityResult {
  if (primaryKeyPaths.length) {
    const validRecords: Array<Record<string, unknown>> = [];
    const rowKeys: string[] = [];
    const skippedRowIndexes: number[] = [];
    records.forEach((record, index) => {
      try {
        rowKeys.push(restApiRecordIdentityKey(record, primaryKeyPaths, index));
        validRecords.push(record);
      } catch (error) {
        if (missingIdentityPolicy !== "skip" || !(error instanceof RestApiMissingPrimaryKeyError)) throw error;
        skippedRowIndexes.push(index + 1);
      }
    });
    if (new Set(rowKeys).size !== rowKeys.length) {
      throw new Error(`REST API configured primary key paths are not unique: ${primaryKeyPaths.join(", ")}`);
    }
    return {
      mode: "configured_primary_key",
      rowKeys,
      records: validRecords,
      skippedRecords: skippedRowIndexes.length,
      skippedRowIndexes
    };
  }

  const occurrences = new Map<string, number>();
  return {
    mode: "content_addressed",
    records,
    skippedRecords: 0,
    skippedRowIndexes: [],
    rowKeys: records.map((record) => {
      const contentKey = `rest-record:content:${sha256(canonicalJson(record))}`;
      const occurrence = (occurrences.get(contentKey) ?? 0) + 1;
      occurrences.set(contentKey, occurrence);
      return occurrence === 1 ? contentKey : `${contentKey}:duplicate:${occurrence}`;
    })
  };
}

export function restApiRecordsWithIdentity(
  records: Array<Record<string, unknown>>,
  primaryKeyPaths: string[],
  identityField?: string,
  missingIdentityPolicy: RestApiMissingIdentityPolicy = "error"
): Array<Record<string, unknown>> {
  const identity = restApiRecordRowIdentity(records, primaryKeyPaths, missingIdentityPolicy);
  if (!identityField) return identity.records;
  if (identity.records.some((record) => Object.hasOwn(record, identityField))) {
    throw new Error(`REST API record identity field ${identityField} would overwrite a source field.`);
  }
  return identity.records.map((record, index) => ({
    ...record,
    [identityField]: identity.rowKeys[index]
  }));
}

function restApiRecordIdentityKey(
  record: Record<string, unknown>,
  primaryKeyPaths: string[],
  rowIndex: number
): string {
  const values = primaryKeyPaths.map((path) => restApiRecordIdentityValue(record, path, rowIndex));
  return `rest-record:key:${sha256(canonicalJson([primaryKeyPaths, values]))}`;
}

function restApiRecordIdentityValue(
  record: Record<string, unknown>,
  path: string,
  rowIndex: number
): unknown {
  if (Object.hasOwn(record, path)) {
    const directValue = record[path];
    if (directValue === undefined || directValue === null || (typeof directValue === "string" && !directValue.trim())) {
      throw new RestApiMissingPrimaryKeyError(path, rowIndex);
    }
    return directValue;
  }
  let current: unknown = record;
  const segments = path.split(".").map((item) => item.trim()).filter(Boolean);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]!;
    if (Array.isArray(current) && /^\d+$/u.test(segment)) {
      current = current[Number(segment)];
    } else if (current && typeof current === "object" && !Array.isArray(current)) {
      const object = current as Record<string, unknown>;
      const remainingPath = segments.slice(index).join(".");
      current = Object.hasOwn(object, remainingPath)
        ? object[remainingPath]
        : object[segment];
    } else {
      current = undefined;
    }
  }
  if (current === undefined || current === null || (typeof current === "string" && !current.trim())) {
    throw new RestApiMissingPrimaryKeyError(path, rowIndex);
  }
  return current;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalJsonValue(value));
}

function canonicalJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalJsonValue(item));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonicalJsonValue(item)])
  );
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
