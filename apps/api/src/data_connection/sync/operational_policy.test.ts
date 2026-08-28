import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionSyncRunRecord,
  DataConnectionSyncScheduleOperationalPolicy
} from "#shared/data-connection";
import { dataConnectionOperationalPolicyBlockers } from "./operational_policy.js";

describe("Data Connection operational schedule policy", () => {
  it("enforces the internal freshness objective against processing time", () => {
    const blockers = dataConnectionOperationalPolicyBlockers(
      policy(),
      run({ finishedAt: "2026-08-02T00:00:00.000Z" }),
      { now: "2026-08-02T00:02:01.000Z" }
    );
    assert.deepEqual(blockers, [
      "Data Connection freshness objective exceeded: observed data is older than 120 seconds."
    ]);
  });

  it("requires and parses a configured source event-time field before commit", () => {
    const sourcePolicy: DataConnectionSyncScheduleOperationalPolicy = {
      ...policy(),
      eventTime: { mode: "source_event_time", field: "Modified At", maxLatenessSeconds: 30 },
      freshnessObjective: { ...policy().freshnessObjective, maxDataAgeSeconds: 300 }
    };
    const valid = dataConnectionOperationalPolicyBlockers(
      sourcePolicy,
      run({
        rows: 1,
        artifacts: [{
          artifactId: "artifact-one",
          kind: "change_events",
          name: "Changes",
          fields: [{ name: "Modified At", type: "DATETIME", origin: "test", linked: 0 }],
          rows: [["2026-08-02T00:04:30.000Z"]],
          rowCount: 1,
          truncated: false,
          generatedAt: "2026-08-02T00:04:30.000Z"
        }]
      }),
      { now: "2026-08-02T00:05:00.000Z" }
    );
    assert.deepEqual(valid, []);

    const missing = dataConnectionOperationalPolicyBlockers(
      sourcePolicy,
      run({
        rows: 1,
        artifacts: [{
          artifactId: "artifact-two",
          kind: "change_events",
          name: "Changes",
          fields: [{ name: "Name", type: "TEXT", origin: "test", linked: 0 }],
          rows: [["part"]],
          rowCount: 1,
          truncated: false,
          generatedAt: "2026-08-02T00:05:00.000Z"
        }]
      }),
      { now: "2026-08-02T00:05:00.000Z" }
    );
    assert.deepEqual(missing, [
      "Data Connection source event-time field \"Modified At\" was not present in any materialized tabular artifact.",
      "Data Connection freshness objective could not be proven because the run has rows but no valid observed timestamp."
    ]);
  });

  it("blocks invalid source event-time values and future clock skew", () => {
    const sourcePolicy: DataConnectionSyncScheduleOperationalPolicy = {
      ...policy(),
      eventTime: { mode: "source_event_time", field: "eventAt", maxLatenessSeconds: 0 }
    };
    const blockers = dataConnectionOperationalPolicyBlockers(
      sourcePolicy,
      run({
        rows: 2,
        artifacts: [{
          artifactId: "artifact-three",
          kind: "snapshot_table",
          name: "Events",
          fields: [{ name: "eventAt", type: "DATETIME", origin: "test", linked: 0 }],
          rows: [["not-a-timestamp"], ["2026-08-02T00:06:00.000Z"]],
          rowCount: 2,
          truncated: false,
          generatedAt: "2026-08-02T00:05:00.000Z"
        }]
      }),
      { now: "2026-08-02T00:05:00.000Z" }
    );
    assert.deepEqual(blockers, [
      "Data Connection source event-time field \"eventAt\" contains an invalid timestamp in artifact artifact-three.",
      "Data Connection source event-time field \"eventAt\" contains a timestamp beyond the configured 0-second clock-skew allowance."
    ]);
  });
});

function policy(): DataConnectionSyncScheduleOperationalPolicy {
  return {
    ingestionSemantics: "snapshot_polling",
    eventTime: { mode: "processing_time" },
    freshnessObjective: {
      kind: "internal_slo",
      maxDataAgeSeconds: 120,
      upstreamSlaVerified: false
    },
    executionBudget: {
      maxConnectorCalls: 2,
      maxWallClockMs: 30_000
    },
    failurePolicy: {
      maxConsecutiveFailures: 2,
      initialBackoffMs: 60_000,
      maxBackoffMs: 300_000
    }
  };
}

function run(overrides: Partial<DataConnectionSyncRunRecord> = {}): DataConnectionSyncRunRecord {
  return {
    runId: "run-one",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-one",
    sourceName: "Source one",
    status: "completed",
    mode: "batch",
    transactionType: "snapshot",
    target: "Dataset one",
    dryRun: false,
    rows: 0,
    startedAt: "2026-08-02T00:00:00.000Z",
    finishedAt: "2026-08-02T00:00:00.000Z",
    detail: "completed",
    blockers: [],
    toolNames: [],
    ...overrides
  };
}
