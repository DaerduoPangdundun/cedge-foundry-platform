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
  alerts: DataConnectionStreamAlertsResponse;
  archives: DataConnectionStreamArchiveManifestRecord[];
  health: DataConnectionStreamHealthResponse;
  metrics: Awaited<ReturnType<typeof loadDataConnectionStreamMetrics>>;
  records: DataConnectionStreamRecord[];
  streamId: string;
};

export function loadStreamRuntimeSnapshots(
  projectId: string,
  streams: readonly DataConnectionStreamDefinitionRecord[],
  signal: AbortSignal
): Promise<StreamRuntimeSnapshot[]> {
  return mapWithConcurrency(
    streams,
    SOURCE_STREAM_RUNTIME_SNAPSHOT_CONCURRENCY,
    async (stream) => {
      const [metrics, records, health, alerts, archives] = await Promise.all([
        loadDataConnectionStreamMetrics(projectId, stream.streamId, signal),
        loadDataConnectionStreamRecords(projectId, stream.streamId, 5, signal),
        loadDataConnectionStreamHealth(projectId, stream.streamId, signal),
        loadDataConnectionStreamAlerts(projectId, stream.streamId, signal),
        loadDataConnectionStreamArchives(projectId, stream.streamId, signal)
      ]);
      return {
        streamId: stream.streamId,
        metrics,
        records: records.items,
        health,
        alerts,
        archives: archives.archives
      };
    }
  );
}
