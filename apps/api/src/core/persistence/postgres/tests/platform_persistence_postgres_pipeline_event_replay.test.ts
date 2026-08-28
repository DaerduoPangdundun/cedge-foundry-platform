import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PostgresPipelineEventReplayGovernancePersistence } from "../domains/platform_persistence_postgres_pipeline_event_replay.js";
import type { PipelineEventReplayGovernanceSchedulerRunEvidence } from "../../../../pipeline/scheduling/event_replay_governance_scheduler.js";

describe("PostgresPipelineEventReplayGovernancePersistence", () => {
  it("stages resources incrementally and finalizes only changed status rows", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return sql.includes("from platform_pipeline_replay_sweeps") && sql.includes("for update")
          ? { rows: [{ "?column?": 1 }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPipelineEventReplayGovernancePersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const run = runEvidence("run-one", 1, 1);
    await persistence.beginSweep(run.runId, run.startedAt);
    await persistence.stageResourceSweep({
      runId: run.runId,
      projectId: "project-one",
      resourceId: "pipeline-one",
      scanStatus: "completed",
      alerts: [{
        eventId: "alert-one",
        timestamp: "2026-07-22T00:01:00.000Z",
        action: "opened",
        projectId: "project-one",
        resourceId: "pipeline-one",
        outputId: "events",
        status: "expired",
        severity: "critical",
        blockers: ["licence_expired"]
      }],
      statuses: [{ projectId: "project-one", resourceId: "pipeline-one", outputId: "events", status: "expired" }]
    });
    await persistence.completeSweep(run);

    const sql = queries.map((query) => query.sql.trim());
    assert.ok(sql.includes("begin"));
    assert.ok(sql.includes("set local lock_timeout = '5000ms'"));
    assert.ok(sql.includes("set local idle_in_transaction_session_timeout = '15000ms'"));
    assert.ok(sql.some((statement) => statement.includes("platform_pipeline_replay_sweep_alerts")));
    assert.ok(sql.some((statement) => statement.includes("platform_pipeline_replay_runs")));
    assert.ok(sql.some((statement) => statement.includes("platform_pipeline_replay_sweep_statuses")));
    assert.ok(sql.some((statement) => statement.startsWith("insert into platform_pipeline_replay_statuses")));
    assert.ok(sql.some((statement) => statement.includes("status is distinct from excluded.status")));
    assert.ok(!sql.some((statement) => /^delete from platform_pipeline_replay_statuses\s+where organization_id/u.test(statement)));
    assert.ok(sql.includes("commit"));
    assert.ok(!sql.includes("rollback"));
  });

  it("rolls back a resource stage without publishing partial sweep state", async () => {
    const queries: string[] = [];
    const client = {
      query: async (sql: string) => {
        queries.push(sql.trim());
        if (sql.includes("insert into platform_pipeline_replay_sweep_statuses")) throw new Error("write failed");
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPipelineEventReplayGovernancePersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    await persistence.beginSweep("run-one", "2026-07-22T00:00:00.000Z");
    queries.length = 0;
    await assert.rejects(() => persistence.stageResourceSweep({
      runId: "run-one",
      projectId: "project-one",
      resourceId: "pipeline-one",
      scanStatus: "completed",
      alerts: [],
      statuses: [{ projectId: "project-one", resourceId: "pipeline-one", outputId: "events", status: "active" }]
    }), /write failed/);
    assert.ok(queries.includes("rollback"));
    assert.ok(!queries.includes("commit"));
  });

  it("bounds large alert payloads by encoded bytes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPipelineEventReplayGovernancePersistence(
      { connect: async () => client } as never,
      async () => undefined
    );
    const largeBlocker = "x".repeat(3 * 1024 * 1024);

    await persistence.beginSweep("run-large", "2026-07-22T00:00:00.000Z");
    await persistence.stageResourceSweep({
      runId: "run-large",
      projectId: "project-one",
      resourceId: "pipeline-one",
      scanStatus: "completed",
      alerts: Array.from({ length: 3 }, (_, index) => ({
        eventId: `alert-${index}`,
        timestamp: "2026-07-22T00:01:00.000Z",
        action: "opened" as const,
        projectId: "project-one",
        resourceId: "pipeline-one",
        outputId: "events",
        status: "expired" as const,
        severity: "critical" as const,
        blockers: [`${largeBlocker}-${index}`]
      })),
      statuses: []
    });

    const alertWrites = queries.filter((item) =>
      item.sql.trimStart().startsWith("insert into platform_pipeline_replay_sweep_alerts")
    );
    assert.deepEqual(
      alertWrites.map((item) => JSON.parse(String(item.params?.[5])).length),
      [2, 1]
    );
    assert.ok(alertWrites.every((item) => Buffer.byteLength(String(item.params?.[5]), "utf8") <= 8 * 1024 * 1024));
  });
});

function runEvidence(
  runId: string,
  resourcesScanned: number,
  alertsRecorded: number
): PipelineEventReplayGovernanceSchedulerRunEvidence {
  return {
    runId,
    startedAt: "2026-07-22T00:00:00.000Z",
    finishedAt: "2026-07-22T00:01:00.000Z",
    resourcesScanned,
    scannedResources: [{ projectId: "project-one", resourceId: "pipeline-one" }],
    sourcesScanned: 1,
    alertsRecorded,
    resourceFailures: 0,
    failures: [],
    summary: { active: 0, expiring: 0, expired: 1, revoked: 0, invalid: 0 }
  };
}
