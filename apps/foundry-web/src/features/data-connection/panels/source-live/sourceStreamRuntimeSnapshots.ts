import type {
  DataConnectionStreamAlertsResponse,
  DataConnectionStreamArchiveManifestRecord,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamHealthResponse,
  DataConnectionStreamRecord
} from "#shared/data-connection";
import { mapWithConcurrency } from "../../../../shared/mapWithConcurrency";
import {
  loadDataConnectionStreamAlerts,
  loadDataConnectionStreamArchives,
  loadDataConnectionStreamHealth,
  loadDataConnectionStreamMetrics,
  loadDataConnectionStreamRecords
} from "../../shared/services/dataConnectionClient";

export const SOURCE_STREAM_RUNTIME_SNAPSHOT_CONCURRENCY = 4;

export type StreamRuntimeSnapshot = {
  alerts?: DataConnectionStreamAlertsResponse;
  archives?: DataConnectionStreamArchiveManifestRecord[];
  health?: DataConnectionStreamHealthResponse;
  metrics?: Awaited<ReturnType<typeof loadDataConnectionStreamMetrics>>;
  records?: DataConnectionStreamRecord[];
  streamId: string;
  errors: string[];
};

export async function loadStreamRuntimeSnapshot(
  projectId: string,
  streamId: string,
  signal: AbortSignal,
  options: { newlyCreated?: boolean } = {}
): Promise<StreamRuntimeSnapshot> {
  signal.throwIfAborted();
  const [metrics, records, health, alerts, archives] = await Promise.allSettled([
    loadDataConnectionStreamMetrics(projectId, streamId, signal),
    options.newlyCreated ? { items: [] } : loadDataConnectionStreamRecords(projectId, streamId, 5, signal),
    loadDataConnectionStreamHealth(projectId, streamId, signal),
    loadDataConnectionStreamAlerts(projectId, streamId, signal),
    options.newlyCreated ? { archives: [] } : loadDataConnectionStreamArchives(projectId, streamId, signal)
  ]);
  signal.throwIfAborted();
  const errors: string[] = [];
  function value<T>(result: PromiseSettledResult<T>): T | undefined {
    if (result.status === "fulfilled") return result.value;
    errors.push(result.reason instanceof Error ? result.reason.message : String(result.reason));
    return undefined;
  }
  return {
    streamId,
    metrics: value(metrics),
    records: value(records)?.items,
    health: value(health),
    alerts: value(alerts),
    archives: value(archives)?.archives,
    errors
  };
}

export function loadStreamRuntimeSnapshots(
  projectId: string,
  streams: readonly DataConnectionStreamDefinitionRecord[],
  signal: AbortSignal
): Promise<StreamRuntimeSnapshot[]> {
  return mapWithConcurrency(
    streams,
    SOURCE_STREAM_RUNTIME_SNAPSHOT_CONCURRENCY,
    (stream) => loadStreamRuntimeSnapshot(projectId, stream.streamId, signal)
  );
}
