import { describe, expect, it, vi } from "vitest";
import type { DataConnectionStreamDefinitionRecord } from "#shared/data-connection";
import {
  loadStreamRuntimeSnapshots,
  SOURCE_STREAM_RUNTIME_SNAPSHOT_CONCURRENCY
} from "./sourceStreamRuntimeSnapshots";

const loaders = vi.hoisted(() => ({
  alerts: vi.fn(),
  archives: vi.fn(),
  health: vi.fn(),
  metrics: vi.fn(),
  records: vi.fn()
}));

vi.mock("../../shared/services/dataConnectionClient", () => ({
  loadDataConnectionStreamAlerts: loaders.alerts,
  loadDataConnectionStreamArchives: loaders.archives,
  loadDataConnectionStreamHealth: loaders.health,
  loadDataConnectionStreamMetrics: loaders.metrics,
  loadDataConnectionStreamRecords: loaders.records
}));

describe("Source stream runtime snapshots", () => {
  it("bounds per-stream request waves and preserves stream order", async () => {
    let active = 0;
    let peak = 0;
    const delay = async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
    };
    loaders.alerts.mockImplementation(async () => { await delay(); return { alerts: [] }; });
    loaders.archives.mockImplementation(async () => { await delay(); return { archives: [] }; });
    loaders.health.mockImplementation(async (_projectId: string, streamId: string) => {
      await delay();
      return { streamId, health: { status: "healthy", reasons: [] } };
    });
    loaders.metrics.mockImplementation(async (_projectId: string, streamId: string) => {
      await delay();
      return { streamId, status: "running" };
    });
    loaders.records.mockImplementation(async () => { await delay(); return { records: [] }; });

    const streams = Array.from({ length: SOURCE_STREAM_RUNTIME_SNAPSHOT_CONCURRENCY * 2 + 1 }, (_, index) =>
      streamDefinition(`stream-${index}`));
    const snapshots = await loadStreamRuntimeSnapshots("project-one", streams, new AbortController().signal);

    expect(peak).toBe(SOURCE_STREAM_RUNTIME_SNAPSHOT_CONCURRENCY * 5);
    expect(snapshots.map((snapshot) => snapshot.streamId)).toEqual(streams.map((stream) => stream.streamId));
    expect(loaders.metrics).toHaveBeenCalledTimes(streams.length);
  });
});

function streamDefinition(streamId: string): DataConnectionStreamDefinitionRecord {
  return {
    streamId,
    projectId: "project-one",
    resourceId: `resource-${streamId}`,
    sourceId: "source-one",
    syncId: "sync-one",
    sourceBinding: { kind: "redis_stream", streamKey: streamId, consumerGroup: "group-one" },
    name: streamId,
    status: "running",
    partitionCount: 1,
    compression: "none",
    schemaMode: "explicit",
    schemaDigest: "schema-one",
    schema: [{ name: "id", type: "string", nullable: false }],
    hotRetentionSeconds: 60,
    createdAt: "2026-07-28T06:00:00.000Z",
    updatedAt: "2026-07-28T06:00:00.000Z"
  };
}
