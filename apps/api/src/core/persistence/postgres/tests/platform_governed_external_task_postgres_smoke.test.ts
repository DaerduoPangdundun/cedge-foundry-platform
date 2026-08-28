import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GovernedExternalTaskRunRecord } from "#shared";

const RUN_POSTGRES_SMOKE = process.env.FOUNDRY_GOVERNED_TASK_POSTGRES_SMOKE === "1";

describe("Governed external task PostgreSQL contention smoke", () => {
  it("allows only one concurrent live lease across independent persistence pools", {
    skip: RUN_POSTGRES_SMOKE
      ? false
      : "Set FOUNDRY_GOVERNED_TASK_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL smoke."
  }, async () => {
    const { platformDatabaseUrl, PostgresPlatformPersistenceService } = await import("../platform_persistence_postgres.js");
    const pg = await import("pg");
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the governed-task PostgreSQL smoke.");
    const namespace = `governed-task-contention-smoke-${Date.now()}`;
    const first = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    const second = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    const cleanupPool = new pg.default.Pool({ connectionString });
    try {
      await Promise.all([first.ready(), second.ready()]);
      const persistence = first.governedExternalTasks;
      const queuedAt = "2026-07-16T06:30:00.000Z";
      const runs = [queuedRun("run-one", queuedAt), queuedRun("run-two", "2026-07-16T06:30:01.000Z")];
      await persistence.commit(namespace, runs.flatMap((run) => [{
        kind: "run.upsert" as const,
        record: {
          recordId: run.runId,
          payload: run,
          createdAt: run.createdAt,
          updatedAt: run.updatedAt
        }
      }, {
        kind: "event.append" as const,
        event: {
          eventType: "governed_external_task.queued",
          recordId: run.runId,
          payload: { taskId: run.taskId, status: run.status, attempt: run.attempt, approvalId: run.approvalId }
        }
      }]));

      const claimOptions = (workerId: string) => ({
        workerId,
        supportedTaskIds: ["task.one"],
        taskConcurrency: [{ taskId: "task.one", maxConcurrentRuns: 1 }],
        leaseMs: 60_000,
        now: "2026-07-16T06:31:00.000Z"
      });
      const claims = await Promise.all([
        first.governedExternalTasks.claimNextRun(namespace, claimOptions("worker-one")),
        second.governedExternalTasks.claimNextRun(namespace, claimOptions("worker-two"))
      ]);
      const claimed = claims.filter((claim) => claim !== null);
      assert.equal(claimed.length, 1);
      assert.equal(claimed[0]?.payload.runId, "run-one");

      const stored = await persistence.listAllRuns(namespace);
      assert.equal(stored.filter((record) => record.payload.status === "running").length, 1);
      assert.equal(stored.filter((record) => record.payload.status === "queued").length, 1);
      const client = await cleanupPool.connect();
      try {
        await client.query("select set_config('foundry.organization_id', 'platform', false), set_config('foundry.space_id', 'platform-default', false)");
        const dedicated = await client.query(
          "select count(*)::integer as count from platform_governed_external_task_runs where namespace = $1",
          [namespace]
        );
        assert.equal(dedicated.rows[0]?.count, 2);
      } finally {
        client.release();
      }
    } finally {
      await Promise.allSettled([first.close(), second.close()]);
      const client = await cleanupPool.connect();
      try {
        await client.query("begin");
        await client.query("select set_config('foundry.organization_id', 'platform', true), set_config('foundry.space_id', 'platform-default', true)");
        await client.query("delete from platform_governed_external_task_alerts where namespace = $1", [namespace]);
        await client.query("delete from platform_governed_external_task_workers where namespace = $1", [namespace]);
        await client.query("delete from platform_governed_external_task_runs where namespace = $1", [namespace]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
        await cleanupPool.end();
      }
    }
  });
});

function queuedRun(runId: string, queuedAt: string): GovernedExternalTaskRunRecord {
  return {
    kind: "governed_external_task_run",
    runId,
    taskId: "task.one",
    idempotencyKey: `key-${runId}`,
    approvalId: "approval-one",
    status: "queued",
    requestedBy: "requester",
    approvedBy: "reviewer",
    parameters: {},
    attempt: 0,
    maxAttempts: 2,
    createdAt: queuedAt,
    updatedAt: queuedAt,
    queuedAt
  };
}
