import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createDataConnectionStreamAlertProjectionWorker,
  runDataConnectionStreamAlertProjectionBatch
} from "./stream_alert_worker.js";

describe("Data Connection Stream alert projection worker", () => {
  it("registers an independent Stream alert projection and counts durable transitions", async () => {
    const scope = {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one"
    };
    const calls: unknown[] = [];
    const streamWorkers = {
      reconcileAlertSubscriptions: async (requestedScope: unknown) => {
        calls.push(requestedScope);
        return {
          generatedAt: "2026-07-28T07:00:00.000Z",
          checkedStreams: 2,
          transitionedAlerts: 1,
          deliveredNotifications: 2
        };
      }
    };
    const worker = createDataConnectionStreamAlertProjectionWorker({
      streamWorkers,
      workerId: "worker-one",
      scope
    });
    assert.equal(worker.area, "data-connection");
    assert.equal(worker.stream, "stream-health-alerts");
    assert.equal(worker.projectionId, "data-connection.stream-health-alerts");

    const timestamps = [
      new Date("2026-07-28T07:00:00.000Z"),
      new Date("2026-07-28T07:00:01.000Z")
    ];
    const result = await runDataConnectionStreamAlertProjectionBatch({
      streamWorkers,
      workerId: "worker-one",
      scope,
      clock: { now: () => timestamps.shift()! }
    });
    assert.equal(result.status, "completed");
    assert.equal(result.transactionCount, 3);
    assert.deepEqual(calls, [scope]);
  });
});
