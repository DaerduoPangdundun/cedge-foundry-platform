import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectionWorker } from "../../core/persistence/platform_projection_workers.js";
import type { PlatformProjectionRunResult } from "../../core/persistence/platform_projection_runner.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type {
  DataConnectionStreamWorkerRegistry
} from "./stream_worker_registry.js";
import type {
  DataConnectionStreamAlertSweepResponse
} from "./stream_alerts.js";

const DATA_CONNECTION_AREA = "data-connection";
const STREAM_ALERT_STREAM = "stream-health-alerts";
const STREAM_ALERT_PROJECTION_ID = "data-connection.stream-health-alerts";

export interface DataConnectionStreamAlertProjectionWorkerOptions {
  streamWorkers: Pick<DataConnectionStreamWorkerRegistry, "reconcileAlertSubscriptions">;
  storage?: PlatformStorageOptions;
  workerId: string;
  scope: DataConnectionProjectScope;
  clock?: { now(): Date };
}

export function createDataConnectionStreamAlertProjectionWorker(
  options: DataConnectionStreamAlertProjectionWorkerOptions
): PlatformProjectionWorker<DataConnectionStreamAlertSweepResponse> {
  return {
    workerId: options.workerId,
    label: "Data Connection Stream health alerts",
    namespace: persistenceNamespace(options.storage?.namespace),
    area: DATA_CONNECTION_AREA,
    stream: STREAM_ALERT_STREAM,
    projectionId: STREAM_ALERT_PROJECTION_ID,
    runBatch: () => runDataConnectionStreamAlertProjectionBatch(options)
  };
}

export async function runDataConnectionStreamAlertProjectionBatch(
  options: DataConnectionStreamAlertProjectionWorkerOptions
): Promise<PlatformProjectionRunResult<DataConnectionStreamAlertSweepResponse>> {
  const clock = options.clock ?? { now: () => new Date() };
  const claimedAt = clock.now().toISOString();
  const sweep = await options.streamWorkers.reconcileAlertSubscriptions(options.scope);
  const finishedAt = clock.now().toISOString();
  return {
    status: sweep.transitionedAlerts > 0 || sweep.deliveredNotifications > 0
      ? "completed"
      : "empty",
    claimedAt,
    leaseUntil: finishedAt,
    leaseToken: `data-connection-stream-alert-sweep:${claimedAt}`,
    transactionCount: sweep.transitionedAlerts + sweep.deliveredNotifications,
    transactions: []
  };
}
