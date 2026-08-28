import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL } from "./platform_core_runtime_seed.js";
import type {
  PlatformCoreToolRunOptions,
  PlatformCoreToolServiceDependencies
} from "./platform_core_runtime_tool_types.js";
import {
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  queryFromAgentInput,
  recordValue,
  stringArrayValue,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

export async function createQueryDataConnectionRecordsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const dataConnection = dependencies.dataConnection?.();
  const record = recordValue(input);
  const config = recordValue(record.toolConfig);
  const projectId = projectIdFromAgentInput(input);
  const selectedBinding = configuredConnectionBinding(config, stringValue(record.connectionId));
  if (!selectedBinding.ok) return failed(input, selectedBinding.error);
  const binding = selectedBinding.config;
  const sourceId = firstStringValue(binding.sourceId, binding.dataConnectionSourceId);
  const targetDatasetId = firstStringValue(binding.targetDatasetId, binding.datasetId);
  const resourceId = firstStringValue(binding.datasetResourceId, binding.dataResourceId, binding.resourceId);
  const resourceType = firstStringValue(binding.datasetResourceType, binding.dataResourceType) ?? "dataset";
  const mode = stringValue(record.mode) === "search" ? "search" : "recent";
  const query = mode === "search" ? queryFromAgentInput(input) : "";
  const previewFields = stringArrayValue(binding.previewFields).slice(0, 24);
  const timestampFields = stringArrayValue(binding.timestampFields).slice(0, 8);
  const limit = numberLimit(record.limit, numberLimit(binding.maxRows, 12, 50), 50);
  const freshnessSeconds = numberLimit(binding.freshnessSeconds, 300, 30 * 24 * 60 * 60);

  const missing = [
    !projectId ? "projectId" : undefined,
    !sourceId ? "toolConfig.sourceId" : undefined,
    !targetDatasetId ? "toolConfig.targetDatasetId" : undefined,
    !resourceId ? "toolConfig.datasetResourceId" : undefined
  ].filter((value): value is string => Boolean(value));
  if (!dataConnection?.queryGovernedDataset || missing.length) {
    const error = missing.length
      ? `Governed Data Connection binding is incomplete: ${missing.join(", ")}.`
      : "Governed Data Connection query service is unavailable.";
    return failed(input, error);
  }

  try {
    const response = await dataConnection.queryGovernedDataset(Math.min(50, Math.max(limit, 20)), {
      ...projectAccessFromAgentInput(input),
      projectId,
      resourceId,
      resourceType,
      sourceId,
      targetDatasetId,
      active: true,
      staleAfterSeconds: freshnessSeconds
    });
    throwIfAborted(runOptions.signal);
    const terms = mode === "search" ? searchTerms(query) : [];
    const rows = [...response.items]
      .sort((left, right) => recordTimestamp(right.payload, right.updatedAt, timestampFields)
        - recordTimestamp(left.payload, left.updatedAt, timestampFields))
      .filter((row) => !terms.length || terms.every((term) => searchable(row.payload).includes(term)))
      .slice(0, limit)
      .map((row) => ({
        rowId: row.rowId,
        sourcePrimaryKey: row.sourcePrimaryKey,
        payload: projectPayload(row.payload, previewFields),
        contentDigest: row.contentDigest,
        updatedAt: row.updatedAt,
        sourceId: row.sourceId,
        targetDatasetId: row.targetDatasetId,
        security: row.security,
        provenance: row.provenance
      }));
    const governanceReady = response.governance.health.status === "healthy";
    const result = {
      ok: response.ok && governanceReady,
      kind: "agent_governed_data_connection_records",
      projectId,
      connectionId: selectedBinding.connectionId,
      sourceId,
      targetDatasetId,
      resourceId,
      mode,
      query,
      previewFields,
      freshnessSeconds,
      rows,
      matched: rows.length,
      governance: response.governance,
      kernel: response.kernel,
      ...(governanceReady ? {} : { error: "Governed dataset health is not ready." })
    };
    return {
      tool: PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL,
        input,
        mode === "recent"
          ? `受治理连接 [${selectedBinding.connectionId}]：已读取最近 ${rows.length} 条记录。`
          : `受治理连接 [${selectedBinding.connectionId}]：已找到 ${rows.length} 条匹配记录。`
      ),
      result
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    return failed(input, error instanceof Error ? error.message : String(error));
  }
}

function projectPayload(payloadValue: unknown, previewFields: string[]): unknown {
  const payload = recordValue(payloadValue);
  const entries = previewFields.length
    ? previewFields
      .filter((field) => Object.prototype.hasOwnProperty.call(payload, field))
      .map((field) => [field, payload[field]] as const)
    : Object.entries(payload).slice(0, 48);
  return Object.fromEntries(entries.map(([key, value]) => [key, sanitizeToolValue(value, key, 0)]));
}

function sanitizeToolValue(value: unknown, key: string, depth: number): unknown {
  if (depth >= 5) return "[nested value omitted]";
  if (typeof value === "string") {
    if (isBinaryContentKey(key)) {
      return { omitted: true, encoding: "base64", characters: value.length };
    }
    const trimmed = value.trim();
    if ((trimmed.startsWith("[") || trimmed.startsWith("{")) && trimmed.length <= 20_000_000) {
      try {
        return sanitizeToolValue(JSON.parse(trimmed), key, depth + 1);
      } catch {
        // Preserve non-JSON text below.
      }
    }
    return value.length <= 4_000
      ? value
      : `${value.slice(0, 4_000)}\n[truncated ${value.length - 4_000} characters]`;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeToolValue(item, key, depth + 1));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .slice(0, 48)
      .map(([childKey, childValue]) => [childKey, sanitizeToolValue(childValue, childKey, depth + 1)]));
  }
  return value;
}

function isBinaryContentKey(key: string): boolean {
  const normalized = key.replace(/[^a-z0-9]/giu, "").toLocaleLowerCase();
  return normalized === "database64"
    || normalized === "database64url"
    || normalized === "contentbase64"
    || normalized === "contentbase64url"
    || normalized === "blobbase64"
    || normalized === "rawbase64";
}

function configuredConnectionBinding(
  config: Record<string, unknown>,
  requestedConnectionId: string | undefined
): { ok: true; connectionId: string; config: Record<string, unknown> } | { ok: false; error: string } {
  const connections = Array.isArray(config.connections)
    ? config.connections.map(recordValue).filter((item) => Object.keys(item).length)
    : [];
  if (!connections.length) {
    if (requestedConnectionId) {
      return { ok: false, error: `Connection alias ${requestedConnectionId} is not configured for this Agent.` };
    }
    return { ok: true, connectionId: "default", config };
  }
  const byId = new Map<string, Record<string, unknown>>();
  for (const connection of connections) {
    const id = stringValue(connection.id);
    if (!id || byId.has(id)) {
      return { ok: false, error: "Governed Data Connection aliases must be non-empty and unique." };
    }
    byId.set(id, connection);
  }
  const firstConnectionId = byId.keys().next().value as string | undefined;
  const connectionId = requestedConnectionId
    ?? stringValue(config.defaultConnectionId)
    ?? firstConnectionId;
  const selected = connectionId ? byId.get(connectionId) : undefined;
  if (!connectionId || !selected) {
    return { ok: false, error: `Connection alias ${connectionId ?? "(missing)"} is not configured for this Agent.` };
  }
  return { ok: true, connectionId, config: selected };
}

function failed(input: unknown, error: string): PlatformToolRun {
  return {
    tool: PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL,
    call: toolCall(PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL, input, `Governed Data Connection query failed: ${error}`),
    result: { ok: false, kind: "agent_governed_data_connection_records", error, rows: [], matched: 0 }
  };
}

function searchTerms(value: string): string[] {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .split(/[^\p{Letter}\p{Number}@._-]+/gu)
    .map((term) => term.trim())
    .filter((term) => term.length >= 3)
    .slice(0, 8);
}

function searchable(value: unknown): string {
  return JSON.stringify(value).normalize("NFKC").toLocaleLowerCase();
}

function recordTimestamp(payloadValue: unknown, updatedAt: string, timestampFields: string[]): number {
  const payload = recordValue(payloadValue);
  for (const field of timestampFields) {
    const parsed = Date.parse(stringValue(payload[field]) ?? "");
    if (Number.isFinite(parsed)) return parsed;
  }
  const fallback = Date.parse(updatedAt);
  return Number.isFinite(fallback) ? fallback : 0;
}
