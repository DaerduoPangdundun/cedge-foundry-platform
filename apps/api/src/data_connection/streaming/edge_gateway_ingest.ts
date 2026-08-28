import { createHash } from "node:crypto";
import type { DataConnectionStreamSchemaField } from "#shared/data-connection";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";

export const EDGE_TELEMETRY_MAX_BATCH_RECORDS = 1_000;
export const EDGE_TELEMETRY_MAX_BATCH_BYTES = 1_048_576;
export const EDGE_TELEMETRY_MAX_REQUEST_BYTES = EDGE_TELEMETRY_MAX_BATCH_BYTES + 65_536;
export const EDGE_TELEMETRY_MAX_FUTURE_SKEW_MS = 5 * 60 * 1_000;
export const EDGE_TELEMETRY_MAX_OFFLINE_AGE_MS = 30 * 24 * 60 * 60 * 1_000;

export interface EdgeTelemetryReading {
  deviceId: string;
  bootId: string;
  sequence: number;
  observedAt: string;
  quality?: "good" | "uncertain" | "bad";
  measurements: Record<string, unknown>;
}

export interface EdgeTelemetryBatchRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  streamId: string;
  gatewayId: string;
  batchId: string;
  records: EdgeTelemetryReading[];
}

export interface EdgeTelemetryBatchResult {
  ok: true;
  kind: "edge_telemetry_batch";
  batchId: string;
  gatewayId: string;
  accepted: number;
  duplicatesWithinBatch: number;
  receivedAt: string;
  recordIds: string[];
}

export interface EdgeTelemetryIngestOptions {
  clock?: () => Date;
  maxBatchRecords?: number;
  maxBatchBytes?: number;
  maxFutureSkewMs?: number;
  maxOfflineAgeMs?: number;
}

const EDGE_TELEMETRY_SCHEMA: DataConnectionStreamSchemaField[] = [
  { name: "deviceId", type: "string", nullable: false },
  { name: "bootId", type: "string", nullable: false },
  { name: "sequence", type: "long", nullable: false },
  { name: "observedAt", type: "timestamp", nullable: false },
  { name: "quality", type: "string", nullable: false },
  { name: "measurements", type: "json", nullable: false }
];

export function edgeTelemetryStreamSchema(): DataConnectionStreamSchemaField[] {
  return EDGE_TELEMETRY_SCHEMA.map((field) => ({ ...field }));
}

export async function ingestEdgeTelemetryBatch(
  kernel: DataConnectionStreamKernel,
  request: EdgeTelemetryBatchRequest,
  options: EdgeTelemetryIngestOptions = {}
): Promise<EdgeTelemetryBatchResult> {
  const now = (options.clock ?? (() => new Date()))();
  const receivedAt = now.toISOString();
  const gatewayId = requiredSafeId(request.gatewayId, "gatewayId");
  const batchId = requiredSafeId(request.batchId, "batchId");
  if (!Array.isArray(request.records) || request.records.length === 0) {
    throw new Error("edge telemetry batch requires at least one record");
  }
  const maxBatchRecords = positiveLimit(options.maxBatchRecords, EDGE_TELEMETRY_MAX_BATCH_RECORDS);
  if (request.records.length > maxBatchRecords) {
    throw new Error(`edge telemetry batch exceeds ${maxBatchRecords} records`);
  }
  const encodedBytes = Buffer.byteLength(JSON.stringify(request.records), "utf8");
  const maxBatchBytes = positiveLimit(options.maxBatchBytes, EDGE_TELEMETRY_MAX_BATCH_BYTES);
  if (encodedBytes > maxBatchBytes) {
    throw new Error(`edge telemetry batch exceeds ${maxBatchBytes} bytes`);
  }

  const definitions = await kernel.listProjectStreams({
    organizationId: request.organizationId,
    spaceId: request.spaceId,
    projectId: request.projectId
  });
  const definition = definitions.find((candidate) => candidate.streamId === request.streamId);
  if (!definition) throw new Error(`stream definition not found: ${request.streamId}`);
  if (definition.sourceBinding.kind !== "edge_gateway") {
    throw new Error("edge telemetry ingest requires an edge_gateway stream binding");
  }
  if (definition.sourceBinding.gatewayId !== gatewayId) {
    throw new Error("edge telemetry gateway does not match the persisted stream binding");
  }
  assertEdgeTelemetrySchema(definition.schema);

  const unique = new Map<string, EdgeTelemetryReading>();
  let duplicatesWithinBatch = 0;
  for (const input of request.records) {
    const record = normalizedReading(input, now.getTime(), options);
    const identity = `${record.deviceId}\u0000${record.bootId}\u0000${record.sequence}`;
    const previous = unique.get(identity);
    if (!previous) {
      unique.set(identity, record);
      continue;
    }
    if (canonicalJson(previous) !== canonicalJson(record)) {
      throw new Error("edge telemetry batch reuses a device sequence for different payloads");
    }
    duplicatesWithinBatch += 1;
  }

  const records = [...unique.values()]
    .map((record) => ({
      partitionId: stablePartition(`${gatewayId}:${record.deviceId}`, definition.partitionCount),
      checkpointKind: "edge_sequence" as const,
      checkpointScope: edgeCheckpointScope(gatewayId, record),
      sourceCheckpoint: String(record.sequence),
      receivedAt,
      payload: {
        deviceId: record.deviceId,
        bootId: record.bootId,
        sequence: record.sequence,
        observedAt: record.observedAt,
        quality: record.quality ?? "good",
        measurements: structuredClone(record.measurements)
      }
    }))
    .sort((left, right) => left.partitionId - right.partitionId
      || left.checkpointScope.localeCompare(right.checkpointScope)
      || Number(left.sourceCheckpoint) - Number(right.sourceCheckpoint));
  const committed = await kernel.append({
    organizationId: request.organizationId,
    spaceId: request.spaceId,
    projectId: request.projectId,
    streamId: request.streamId,
    records
  });
  return {
    ok: true,
    kind: "edge_telemetry_batch",
    batchId,
    gatewayId,
    accepted: committed.records.length,
    duplicatesWithinBatch,
    receivedAt,
    recordIds: committed.records.map((record) => record.recordId)
  };
}

function normalizedReading(
  input: EdgeTelemetryReading,
  nowMs: number,
  options: EdgeTelemetryIngestOptions
): EdgeTelemetryReading {
  const deviceId = requiredSafeId(input?.deviceId, "deviceId");
  const bootId = requiredSafeId(input?.bootId, "bootId");
  if (!Number.isSafeInteger(input?.sequence) || input.sequence < 0) {
    throw new Error("edge telemetry sequence must be a non-negative safe integer");
  }
  const observedMs = Date.parse(input.observedAt);
  if (!Number.isFinite(observedMs)) throw new Error("edge telemetry observedAt must be an ISO timestamp");
  const maxFutureSkewMs = nonNegativeLimit(options.maxFutureSkewMs, EDGE_TELEMETRY_MAX_FUTURE_SKEW_MS);
  const maxOfflineAgeMs = nonNegativeLimit(options.maxOfflineAgeMs, EDGE_TELEMETRY_MAX_OFFLINE_AGE_MS);
  if (observedMs > nowMs + maxFutureSkewMs) throw new Error("edge telemetry observedAt is too far in the future");
  if (observedMs < nowMs - maxOfflineAgeMs) throw new Error("edge telemetry record exceeds the offline replay window");
  if (input.quality !== undefined && !["good", "uncertain", "bad"].includes(input.quality)) {
    throw new Error("edge telemetry quality must be good, uncertain, or bad");
  }
  if (!input.measurements || typeof input.measurements !== "object" || Array.isArray(input.measurements)) {
    throw new Error("edge telemetry measurements must be an object");
  }
  return {
    deviceId,
    bootId,
    sequence: input.sequence,
    observedAt: new Date(observedMs).toISOString(),
    ...(input.quality ? { quality: input.quality } : {}),
    measurements: structuredClone(input.measurements)
  };
}

function assertEdgeTelemetrySchema(schema: readonly DataConnectionStreamSchemaField[]): void {
  const actual = new Map(schema.map((field) => [field.name, field]));
  for (const expected of EDGE_TELEMETRY_SCHEMA) {
    const field = actual.get(expected.name);
    if (!field || field.type !== expected.type || field.nullable !== expected.nullable) {
      throw new Error(`edge telemetry stream schema requires ${expected.name}:${expected.type}`);
    }
  }
  if (actual.size !== EDGE_TELEMETRY_SCHEMA.length) {
    throw new Error("edge telemetry stream schema must use the canonical telemetry envelope");
  }
}

function edgeCheckpointScope(gatewayId: string, record: EdgeTelemetryReading): string {
  return `${gatewayId}/${record.deviceId}/${record.bootId}`;
}

function stablePartition(value: string, partitionCount: number): number {
  if (!Number.isSafeInteger(partitionCount) || partitionCount < 1) {
    throw new Error("edge telemetry stream partition count is invalid");
  }
  const hash = createHash("sha256").update(value).digest();
  return hash.readUInt32BE(0) % partitionCount;
}

function requiredSafeId(value: unknown, field: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > 160 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(normalized)) {
    throw new Error(`edge telemetry ${field} is invalid`);
  }
  return normalized;
}

function positiveLimit(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && value! > 0 ? value! : fallback;
}

function nonNegativeLimit(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && value! >= 0 ? value! : fallback;
}

function canonicalJson(value: EdgeTelemetryReading): string {
  return JSON.stringify(canonicalValue(value));
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => [key, canonicalValue(child)]));
}
