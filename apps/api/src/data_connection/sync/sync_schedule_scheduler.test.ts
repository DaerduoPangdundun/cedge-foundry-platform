import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionSyncScheduleDrainResponse } from "#shared/data-connection";
import {
  createDataConnectionSyncScheduleScheduler,
  type DataConnectionSyncScheduleSchedulerTimer
} from "./sync_schedule_scheduler.js";

describe("Data Connection sync schedule scheduler", () => {
  it("drains due schedules as real runs with bounded platform identity", async () => {
    const requests: unknown[] = [];
    const scheduler = createDataConnectionSyncScheduleScheduler({
      dataConnection: {
        drainSyncSchedules: async (request, scope) => {
          requests.push({ request, scope });
          return response({ due: 2, drained: 2, completed: 2 });
        }
      },
      scope: { organizationId: "org-one", spaceId: "space-one" },
      intervalMs: 5_000,
      limit: 12
    });

    const result = await scheduler.runOnce();

    assert.equal(result.ok, true);
    assert.equal(result.status, "completed");
    assert.deepEqual(requests, [{
      request: {
        limit: 12,
        dryRun: false,
        requestedBy: "platform:data-connection-sync-scheduler"
      },
      scope: { organizationId: "org-one", spaceId: "space-one" }
    }]);
    assert.deepEqual(scheduler.status(), {
      started: false,
      running: false,
      intervalMs: 5_000,
      limit: 12,
      ticks: 1,
      skippedTicks: 0,
      completedTicks: 1,
      emptyTicks: 0,
      failedTicks: 0,
      drainedSchedules: 2,
      completedSchedules: 2,
      blockedSchedules: 0,
      lastStartedAt: scheduler.status().lastStartedAt,
      lastFinishedAt: scheduler.status().lastFinishedAt
    });
  });

  it("distinguishes empty and blocked drains and exposes the failure", async () => {
    const warnings: string[] = [];
    const responses = [
      response({ due: 0, drained: 0, completed: 0 }),
      response({ due: 1, drained: 1, completed: 0, blocked: 1 }, ["source unavailable"])
    ];
    const scheduler = createDataConnectionSyncScheduleScheduler({
      dataConnection: {
        drainSyncSchedules: async () => responses.shift()!
      },
      scope: { organizationId: "org-one", spaceId: "space-one" },
      logger: { warn: (message) => warnings.push(String(message)) }
    });

    assert.equal((await scheduler.runOnce()).status, "empty");
    const failed = await scheduler.runOnce();

    assert.equal(failed.ok, false);
    assert.equal(failed.status, "failed");
    assert.equal(scheduler.status().emptyTicks, 1);
    assert.equal(scheduler.status().failedTicks, 1);
    assert.equal(scheduler.status().lastError, "source unavailable");
    assert.match(warnings[0] ?? "", /source unavailable/);
  });

  it("uses a self-rescheduling timer and stops it during shutdown", () => {
    const timers: Array<{ callback: () => void; ms: number; cleared: boolean }> = [];
    const scheduler = createDataConnectionSyncScheduleScheduler({
      dataConnection: {
        drainSyncSchedules: async () => response({ due: 0, drained: 0, completed: 0 })
      },
      scope: { organizationId: "org-one", spaceId: "space-one" },
      intervalMs: 2_500,
      setTimer: (callback, ms) => {
        const timer = { callback, ms, cleared: false };
        timers.push(timer);
        return timer as DataConnectionSyncScheduleSchedulerTimer;
      },
      clearTimer: (timer) => {
        (timer as typeof timers[number]).cleared = true;
      }
    });

    scheduler.start();
    scheduler.start();
    assert.equal(timers.length, 1);
    assert.equal(timers[0]?.ms, 2_500);
    assert.equal(scheduler.status().started, true);
    assert.match(scheduler.status().startedAt ?? "", /^\d{4}-\d{2}-\d{2}T/);

    scheduler.stop();
    assert.equal(timers[0]?.cleared, true);
    assert.equal(scheduler.status().started, false);
  });

  it("fails construction when schedule drain is unavailable", () => {
    assert.throws(
      () => createDataConnectionSyncScheduleScheduler({
        dataConnection: {},
        scope: { organizationId: "org-one", spaceId: "space-one" }
      }),
      /drain service is required/
    );
  });
});

function response(
  summary: Partial<DataConnectionSyncScheduleDrainResponse["summary"]> & Pick<DataConnectionSyncScheduleDrainResponse["summary"], "due" | "drained" | "completed">,
  diagnostics: string[] = []
): DataConnectionSyncScheduleDrainResponse {
  const blocked = summary.blocked ?? 0;
  return {
    ok: blocked === 0,
    kind: "data_connection_sync_schedule_drain",
    generatedAt: "2026-07-22T16:00:00.000Z",
    schedules: [],
    runs: [],
    results: blocked ? [{
      scheduleId: "schedule-one",
      syncId: "sync-one",
      status: "blocked",
      diagnostics
    }] : [],
    summary: {
      due: summary.due,
      drained: summary.drained,
      completed: summary.completed,
      blocked,
      skipped: summary.skipped ?? 0,
      rows: summary.rows ?? 0
    }
  };
}
