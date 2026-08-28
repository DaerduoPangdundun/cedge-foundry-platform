import { createHash } from "node:crypto";
import type {
  DataConnectionSchemaField,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import {
  loadBoundedRestApiRecordSample,
  type RestApiRecordSample
} from "./rest_connector_client.js";
import type { RestApiSourceConfig } from "./rest_connector_config.js";
import { restApiRecordsWithIdentity } from "./rest_record_identity.js";

export const REST_API_RECORDS_REF = "rest:records";

export async function restApiSchemaSnapshot(
  generatedAt: string,
  config: RestApiSourceConfig,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}
): Promise<DataConnectionSourceSchemaResponse> {
  const loaded = await loadBoundedRestApiRecordSample(config, {
    limit: Math.max(config.previewLimit, Math.min(config.pageSize, 200)),
    maxPages: 1,
    ...options
  });
  const records = restApiRecordsWithIdentity(
    loaded.records,
    config.primaryKeyPaths,
    config.recordIdentityField,
    config.missingIdentityPolicy
  );
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt,
    sourceId: config.sourceId,
    sourceName: config.sourceName,
    sampledAt: generatedAt,
    fields: inferredFields(records, config.responseFormat),
    rowCount: loaded.total,
    provenance: snapshotProvenance(config, generatedAt, "schema", loaded)
  };
}

export async function restApiPreviewSnapshot(
  generatedAt: string,
  config: RestApiSourceConfig,
  request: DataConnectionSourcePreviewRequest = {},
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}
): Promise<DataConnectionSourcePreviewResponse> {
  const limit = boundedLimit(request.limit ?? config.previewLimit);
  const loaded = await loadBoundedRestApiRecordSample(config, { limit, maxPages: config.maxPages, ...options });
  const records = restApiRecordsWithIdentity(
    loaded.records,
    config.primaryKeyPaths,
    config.recordIdentityField,
    config.missingIdentityPolicy
  );
  const fields = selectedFields(inferredFields(records, config.responseFormat), request.fieldNames);
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt,
    sourceId: config.sourceId,
    sourceName: config.sourceName,
    sampledAt: generatedAt,
    fields,
    rows: restApiRows(records.slice(0, limit), fields, { maxCellCharacters: 500 }),
    rowCount: loaded.total,
    masked: false,
    provenance: snapshotProvenance(config, generatedAt, "preview", loaded, request)
  };
}

export function inferredFields(
  records: Array<Record<string, unknown>>,
  responseFormat: RestApiSourceConfig["responseFormat"] = "json"
): DataConnectionSchemaField[] {
  const names: string[] = [];
  const states = new Map<string, { type: InferredType; nullable: boolean }>();
  records.forEach((record, recordIndex) => {
    for (const name of Object.keys(record)) {
      if (!states.has(name)) {
        names.push(name);
        states.set(name, { type: "UNKNOWN", nullable: recordIndex > 0 });
      }
    }
    for (const name of names) {
      const state = states.get(name)!;
      if (!Object.hasOwn(record, name) || record[name] === null || record[name] === undefined) {
        state.nullable = true;
        continue;
      }
      state.type = mergedType(state.type, valueType(record[name]));
    }
  });
  return names.map((name) => {
    const state = states.get(name)!;
    return {
      name,
      type: state.type === "UNKNOWN" ? "STRING" : state.type,
      origin: `REST API ${responseFormat.toUpperCase()}`,
      linked: 1,
      nullable: state.nullable,
      sourceField: name
    };
  });
}

export interface RestApiInferredFieldAccumulator {
  add(record: Record<string, unknown>): void;
  fields(): DataConnectionSchemaField[];
}

export function createRestApiInferredFieldAccumulator(
  responseFormat: RestApiSourceConfig["responseFormat"] = "json"
): RestApiInferredFieldAccumulator {
  const names: string[] = [];
  const states = new Map<string, { type: InferredType; nullable: boolean }>();
  let recordCount = 0;
  return {
    add(record) {
      for (const name of Object.keys(record)) {
        if (!states.has(name)) {
          names.push(name);
          states.set(name, { type: "UNKNOWN", nullable: recordCount > 0 });
        }
      }
      for (const name of names) {
        const state = states.get(name)!;
        if (!Object.hasOwn(record, name) || record[name] === null || record[name] === undefined) {
          state.nullable = true;
        } else {
          state.type = mergedType(state.type, valueType(record[name]));
        }
      }
      recordCount += 1;
    },
    fields() {
      return names.map((name) => {
        const state = states.get(name)!;
        return {
          name,
          type: state.type === "UNKNOWN" ? "STRING" : state.type,
          origin: `REST API ${responseFormat.toUpperCase()}`,
          linked: 1,
          nullable: state.nullable,
          sourceField: name
        };
      });
    }
  };
}

type InferredType = "UNKNOWN" | "BOOLEAN" | "INTEGER" | "DOUBLE" | "DATE" | "TIMESTAMP" | "STRING" | "JSON";

function valueType(value: unknown): InferredType {
  if (typeof value === "boolean") return "BOOLEAN";
  if (typeof value === "number") return Number.isInteger(value) ? "INTEGER" : "DOUBLE";
  if (typeof value === "string") {
    if (/^-?(?:0|[1-9]\d*)$/.test(value)) {
      const parsed = Number(value);
      if (Number.isSafeInteger(parsed)) return "INTEGER";
    }
    if (/^-?(?:0|[1-9]\d*)\.\d+(?:[eE][+-]?\d+)?$/.test(value)) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return "DOUBLE";
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))) return "DATE";
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !Number.isNaN(Date.parse(value))) return "TIMESTAMP";
    return "STRING";
  }
  return value && typeof value === "object" ? "JSON" : "UNKNOWN";
}

function mergedType(current: InferredType, incoming: InferredType): InferredType {
  if (current === "UNKNOWN") return incoming;
  if (incoming === "UNKNOWN" || current === incoming) return current;
  if ((current === "INTEGER" && incoming === "DOUBLE") || (current === "DOUBLE" && incoming === "INTEGER")) return "DOUBLE";
  if ((current === "DATE" && incoming === "TIMESTAMP") || (current === "TIMESTAMP" && incoming === "DATE")) return "TIMESTAMP";
  if (current === "JSON" || incoming === "JSON") return "JSON";
  return "STRING";
}

function selectedFields(fields: DataConnectionSchemaField[], requested: string[] | undefined): DataConnectionSchemaField[] {
  const names = new Set((requested ?? []).map((name) => name.trim()).filter(Boolean));
  return fields.filter((field) => !names.size || names.has(field.name)).slice(0, 100);
}

export function restApiRows(
  records: Array<Record<string, unknown>>,
  fields: DataConnectionSchemaField[],
  options: { maxCellCharacters?: number } = {}
): string[][] {
  return records.map((record) => fields.map((field) =>
    cellValue(record[field.sourceField ?? field.name], options.maxCellCharacters)));
}

function cellValue(value: unknown, maxCellCharacters?: number): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string"
    ? value
    : typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : JSON.stringify(value) ?? String(value);
  if (maxCellCharacters === undefined || text.length <= maxCellCharacters) return text;
  const prefixLength = Math.max(0, maxCellCharacters - 3);
  return `${text.slice(0, prefixLength)}...`;
}

function snapshotProvenance(
  config: RestApiSourceConfig,
  generatedAt: string,
  kind: "schema" | "preview",
  loaded: RestApiRecordSample,
  request?: DataConnectionSourcePreviewRequest
): DataConnectionSourceSchemaResponse["provenance"] {
  const freshness = restApiObservationFreshness(loaded.records, config.maxObservationAgeMinutes, generatedAt);
  return {
    provider: "connector_snapshot",
    actionable: true,
    actionability: "actionable_snapshot",
    snapshotId: `${config.sourceId}:${kind}:${generatedAt}:${digest(JSON.stringify(request ?? {}))}`,
    syncIds: [restApiSyncId(config.sourceId)],
    ontologyDataSources: [],
    diagnostics: [
      `Read-only REST API snapshot fetched from ${new URL(config.requestUrl!).origin}.`,
      `Fetched ${loaded.records.length} record(s) across ${loaded.pages} page(s).`,
      ...(freshness.latestObservedAt ? [`Latest source observation is ${freshness.latestObservedAt}.`] : []),
      ...(freshness.stale ? [`Source observation is stale: age exceeds the configured ${config.maxObservationAgeMinutes}-minute threshold.`] : []),
      ...loaded.diagnostics
    ]
  };
}

export function restApiObservationFreshness(
  records: Array<Record<string, unknown>>,
  maxAgeMinutes: number | undefined,
  checkedAt: string
): { latestObservedAt?: string; ageMinutes?: number; stale: boolean } {
  const timestamps = records
    .map((record) => typeof record.observedAt === "string" ? record.observedAt : undefined)
    .filter((value): value is string => Boolean(value))
    .map((value) => ({ value, time: Date.parse(value) }))
    .filter((entry) => Number.isFinite(entry.time))
    .sort((left, right) => right.time - left.time);
  const latest = timestamps[0];
  if (!latest) return { stale: false };
  const checkedAtMs = Date.parse(checkedAt);
  const ageMinutes = Number.isFinite(checkedAtMs)
    ? Math.max(0, (checkedAtMs - latest.time) / 60_000)
    : undefined;
  return {
    latestObservedAt: latest.value,
    ...(ageMinutes !== undefined ? { ageMinutes } : {}),
    stale: maxAgeMinutes !== undefined && ageMinutes !== undefined && ageMinutes > maxAgeMinutes
  };
}

export function restApiSyncId(sourceId: string): string {
  return `${sourceId}:sync-rest-records`;
}

function boundedLimit(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.min(Math.floor(value), 200)) : 25;
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}
