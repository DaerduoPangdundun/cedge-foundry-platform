import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionStreamDefinitionRecord } from "#shared/data-connection";
import {
  EDGE_TELEMETRY_MAX_BATCH_RECORDS,
  edgeTelemetryStreamSchema,
  ingestEdgeTelemetryBatch
} from "./edge_gateway_ingest.js";
import type {
  DataConnectionStreamAppendRequest,
  DataConnectionStreamKernel
} from "./stream_kernel.js";

describe("edge gateway telemetry ingest", () => {
  it("commits a bounded tenant-scoped batch with deterministic device checkpoints", async () => {
    const appended: DataConnectionStreamAppendRequest[] = [];
    const kernel = fakeKernel(edgeDefinition(), appended);
    const result = await ingestEdgeTelemetryBatch(kernel, {
      organizationId: "org-farm",
      spaceId: "farm-north",
      projectId: "project-shrimp",
      streamId: "stream-water-quality",
      gatewayId: "gateway-pond-a",
      batchId: "batch-0001",
      records: [
        reading(2, { dissolvedOxygen: 4.8, pH: 7.8 }),
        reading(1, { pH: 7.9, dissolvedOxygen: 5.1 }),
        reading(1, { dissolvedOxygen: 5.1, pH: 7.9 })
      ]
    }, { clock: () => new Date("2026-08-20T12:00:00.000Z") });

    assert.equal(result.accepted, 2);
    assert.equal(result.duplicatesWithinBatch, 1);
    assert.equal(appended.length, 1);
    assert.deepEqual(appended[0] && {
      organizationId: appended[0].organizationId,
      spaceId: appended[0].spaceId,
      projectId: appended[0].projectId,
      streamId: appended[0].streamId
    }, {
      organizationId: "org-farm",
      spaceId: "farm-north",
      projectId: "project-shrimp",
      streamId: "stream-water-quality"
    });
    assert.deepEqual(
      appended[0]?.records.map((record) => record.checkpointKind),
      ["edge_sequence", "edge_sequence"]
    );
    assert.deepEqual(
      appended[0]?.records.map((record) => record.sourceCheckpoint).sort(),
      ["1", "2"]
    );
    assert.deepEqual(
      [...new Set(appended[0]?.records.map((record) => record.checkpointScope))],
      ["gateway-pond-a/sensor-do-01/boot-20260820"]
    );
    assert.equal(appended[0]?.records.every((record) => record.receivedAt === "2026-08-20T12:00:00.000Z"), true);
  });

  it("rejects conflicting sequence reuse before persistence", async () => {
    const appended: DataConnectionStreamAppendRequest[] = [];
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(fakeKernel(edgeDefinition(), appended), {
        organizationId: "org-farm",
        spaceId: "farm-north",
        projectId: "project-shrimp",
        streamId: "stream-water-quality",
        gatewayId: "gateway-pond-a",
        batchId: "batch-conflict",
        records: [reading(1, { pH: 7.9 }), reading(1, { pH: 6.5 })]
      }, { clock: () => new Date("2026-08-20T12:00:00.000Z") }),
      /reuses a device sequence for different payloads/
    );
    assert.equal(appended.length, 0);
  });

  it("bounds batch count, encoded bytes, clock skew, and offline replay age", async () => {
    const kernel = fakeKernel(edgeDefinition(), []);
    const base = {
      organizationId: "org-farm",
      spaceId: "farm-north",
      projectId: "project-shrimp",
      streamId: "stream-water-quality",
      gatewayId: "gateway-pond-a",
      batchId: "batch-bounds"
    };
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(kernel, {
        ...base,
        records: Array.from({ length: EDGE_TELEMETRY_MAX_BATCH_RECORDS + 1 }, (_, sequence) => reading(sequence, {}))
      }),
      /exceeds 1000 records/
    );
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(kernel, { ...base, records: [reading(1, { text: "x".repeat(500) })] }, { maxBatchBytes: 128 }),
      /exceeds 128 bytes/
    );
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(kernel, {
        ...base,
        records: [{ ...reading(1, {}), observedAt: "2026-08-20T12:06:00.000Z" }]
      }, { clock: () => new Date("2026-08-20T12:00:00.000Z") }),
      /too far in the future/
    );
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(kernel, {
        ...base,
        records: [{ ...reading(1, {}), observedAt: "2026-07-01T00:00:00.000Z" }]
      }, { clock: () => new Date("2026-08-20T12:00:00.000Z") }),
      /offline replay window/
    );
  });

  it("fails closed for the wrong gateway, binding, or schema", async () => {
    const request = {
      organizationId: "org-farm",
      spaceId: "farm-north",
      projectId: "project-shrimp",
      streamId: "stream-water-quality",
      gatewayId: "gateway-other",
      batchId: "batch-0001",
      records: [reading(1, {})]
    };
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(fakeKernel(edgeDefinition(), []), request),
      /does not match/
    );
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(fakeKernel({
        ...edgeDefinition(),
        sourceBinding: { kind: "redis_stream", streamKey: "readings", consumerGroup: "foundry" }
      }, []), { ...request, gatewayId: "gateway-pond-a" }),
      /requires an edge_gateway/
    );
    await assert.rejects(
      () => ingestEdgeTelemetryBatch(fakeKernel({
        ...edgeDefinition(),
        schema: edgeTelemetryStreamSchema().slice(0, -1)
      }, []), { ...request, gatewayId: "gateway-pond-a" }),
      /requires measurements:json/
    );
  });
});

function edgeDefinition(): DataConnectionStreamDefinitionRecord {
  return {
    streamId: "stream-water-quality",
    projectId: "project-shrimp",
    resourceId: "resource-water-quality",
    sourceId: "source-edge-gateway",
    syncId: "sync-edge-gateway",
    sourceBinding: { kind: "edge_gateway", gatewayId: "gateway-pond-a", protocol: "https_batch" },
    name: "Water quality telemetry",
    status: "running",
    partitionCount: 8,
    compression: "zstd",
    schemaMode: "explicit",
    schemaDigest: "schema-edge-v1",
    schema: edgeTelemetryStreamSchema(),
    hotRetentionSeconds: 86_400,
    createdAt: "2026-08-20T00:00:00.000Z",
    updatedAt: "2026-08-20T00:00:00.000Z"
  };
}

function reading(sequence: number, measurements: Record<string, unknown>) {
  return {
    deviceId: "sensor-do-01",
    bootId: "boot-20260820",
    sequence,
    observedAt: "2026-08-20T11:59:00.000Z",
    quality: "good" as const,
    measurements
  };
}

function fakeKernel(
  definition: DataConnectionStreamDefinitionRecord,
  appended: DataConnectionStreamAppendRequest[]
): DataConnectionStreamKernel {
  return {
    listProjectStreams: async () => [definition],
    append: async (request: DataConnectionStreamAppendRequest) => {
      appended.push(request);
      return {
        records: request.records.map((record, index) => ({
          ...record,
          recordId: `record-${index}`,
          streamId: request.streamId,
          projectId: request.projectId,
          resourceId: definition.resourceId,
          sourceId: definition.sourceId,
          syncId: definition.syncId,
          schemaDigest: definition.schemaDigest,
          storageTier: "hot" as const,
          receivedAt: record.receivedAt ?? "2026-08-20T12:00:00.000Z"
        })),
        checkpoints: []
      };
    }
  } as unknown as DataConnectionStreamKernel;
}
