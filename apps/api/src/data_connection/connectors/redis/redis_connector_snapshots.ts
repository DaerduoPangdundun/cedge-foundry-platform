import { createHash } from "node:crypto";
import type {
  DataConnectionSchemaField,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import {
  redisKeyPreviewRow,
  scanRedisKeys,
  withRedisClient,
  type RedisHealthProbe
} from "./redis_connector_client.js";
import {
  REDIS_SOURCE_ID,
  REDIS_SYNC_ID,
  type RedisSourceConfig
} from "./redis_connector_config.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

const REDIS_PREVIEW_READ_CONCURRENCY = 8;

const REDIS_FIELDS: DataConnectionSchemaField[] = [
  { name: "Key", type: "CHAR", origin: "Redis", linked: 3, sourceField: "key" },
  { name: "Type", type: "CHAR", origin: "Redis", linked: 3, sourceField: "type" },
  { name: "TTL Seconds", type: "NUMBER", origin: "Redis", linked: 2, sourceField: "ttl" },
  { name: "Size", type: "NUMBER", origin: "Redis", linked: 2, sourceField: "size" },
  { name: "Sample", type: "TEXT", origin: "Redis", linked: 1, nullable: true, sourceField: "sample" },
  { name: "Database", type: "NUMBER", origin: "Redis", linked: 1, sourceField: "database" }
];

function snapshotId(kind: "schema" | "preview", sampledAt: string): string {
  return `${REDIS_SOURCE_ID}:${kind}:${sampledAt}`;
}

function clip(value: string, limit = 120): string {
  return value.length > limit ? `${value.slice(0, limit - 3)}...` : value;
}

function digestValue(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

function formatUnknown(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value) ?? String(value);
}

function selectFields(
  request: DataConnectionSourcePreviewRequest
): Array<{ field: DataConnectionSchemaField; index: number }> {
  const requested = new Set((request.fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  return REDIS_FIELDS
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => !requested.size || requested.has(field.name))
    .slice(0, 25);
}

function boundedPreviewLimit(config: RedisSourceConfig, request: DataConnectionSourcePreviewRequest): number {
  const requested = typeof request.limit === "number" && Number.isFinite(request.limit)
    ? request.limit
    : config.previewLimit;
  return Math.max(1, Math.min(50, requested));
}

export function redisSourceSchemaSnapshot(
  generatedAt: string,
  health: RedisHealthProbe
): DataConnectionSourceSchemaResponse {
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt,
    sourceId: REDIS_SOURCE_ID,
    sourceName: "Redis",
    sampledAt: generatedAt,
    fields: REDIS_FIELDS,
    rowCount: health.rowCount,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: snapshotId("schema", generatedAt),
      syncIds: [REDIS_SYNC_ID],
      ontologyDataSources: ["local-platform"],
      diagnostics: health.status === "ready" ? undefined : health.diagnostics
    }
  };
}

export async function redisSourcePreviewSnapshot(
  generatedAt: string,
  config: RedisSourceConfig,
  request: DataConnectionSourcePreviewRequest = {}
): Promise<DataConnectionSourcePreviewResponse> {
  const selected = selectFields(request);
  const limit = boundedPreviewLimit(config, request);
  const rows = await withRedisClient(config, async (client) => {
    const keys = await scanRedisKeys(client, config.keyPattern, limit);
    const previewRows = await mapWithConcurrency(
      keys,
      REDIS_PREVIEW_READ_CONCURRENCY,
      (key) => redisKeyPreviewRow(client, key, config.database)
    );
    return previewRows.map((row) => selected.map(({ index }) => clip(formatUnknown(row[index]))));
  });
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt,
    sourceId: REDIS_SOURCE_ID,
    sourceName: "Redis",
    sampledAt: generatedAt,
    fields: selected.map(({ field }) => field),
    rows,
    rowCount: rows.length,
    masked: true,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: `${snapshotId("preview", generatedAt)}:${digestValue(JSON.stringify(request))}`,
      syncIds: [REDIS_SYNC_ID],
      ontologyDataSources: ["local-platform"],
      diagnostics: [`Key pattern scope: ${config.keyPattern}`]
    }
  };
}
