import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GovernedExternalTaskRunRecord } from "#shared";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { PostgresPlatformGovernedExternalTaskPersistence } from "../domains/platform_persistence_postgres_governed_external_tasks.js";

describe("Postgres governed external task persistence", () => {
  it("claims through task-scoped transaction locks and skip-locked queue SQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = queryClient(queries, (sql, params) => {
      if (sql.includes("select policies.task_id")) {
        return {
          rows: [
            { task_id: "task.one", max_concurrent_runs: 2 },
            { task_id: "task.two", max_concurrent_runs: 1 }
          ],
          rowCount: 2
        };
      }
      if (sql.includes("pg_try_advisory_xact_lock")) {
        return { rows: [{ locked: params?.[3] === "task.two" }], rowCount: 1 };
      }
      if (sql.includes("with candidate as")) {
        return {
          rows: [runRow({ taskId: "task.two", status: "running", attempt: 1, workerId: "worker-a" })],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const persistence = new PostgresPlatformGovernedExternalTaskPersistence(
      { connect: async () => client } as never,
      async () => undefined,
      async (_key, task) => task()
    );

    const claimed = await persistence.claimNextRun("foundry", {
      workerId: "worker-a",
      supportedTaskIds: ["task.one", "task.two"],
      taskConcurrency: [
        { taskId: "task.one", maxConcurrentRuns: 2 },
        { taskId: "task.two", maxConcurrentRuns: 1 }
      ],
      routingBindings: [{
        taskId: "task.two",
        projectId: "project-a",
        resourceType: "simulation_worker_fleet",
        resourceId: "project-a"
      }],
      leaseMs: 60_000,
      now: "2026-07-16T06:00:00.000Z"
    });

    const candidates = queries.find((query) => query.sql.includes("select policies.task_id"));
    const taskLocks = queries.filter((query) => query.sql.includes("pg_try_advisory_xact_lock"));
    const claim = queries.find((query) => query.sql.includes("with candidate as"));
    assert.ok(candidates);
    assert.ok(claim);
    assert.match(candidates.sql, /join lateral/);
    assert.match(candidates.sql, /jsonb_array_elements\(\$7::jsonb\)/);
    assert.match(candidates.sql, /order by candidate\.queued_at asc/);
    assert.deepEqual(candidates.params?.[4], ["task.one", "task.two"]);
    assert.equal(taskLocks.length, 2);
    assert.deepEqual(taskLocks.map((query) => query.params?.[3]), ["task.one", "task.two"]);
    assert.match(claim.sql, /for update of runs skip locked/);
    assert.match(claim.sql, /select count\(\*\)[\s\S]*active\.status = 'running'/);
    assert.match(claim.sql, /runs\.attempt < runs\.max_attempts/);
    assert.equal(claim.params?.[7], "task.two");
    assert.equal(claim.params?.[8], 1);
    assert.match(claim.sql, /jsonb_array_elements\(\$10::jsonb\)/);
    assert.equal(String(candidates.params?.[6]), String(claim.params?.[9]));
    assert.equal(String(claim.params?.[9]), JSON.stringify([{
      taskId: "task.two",
      projectId: "project-a",
      resourceType: "simulation_worker_fleet",
      resourceId: "project-a"
    }]));
    assert.equal(String(candidates.params?.[5]), JSON.stringify([
      { task_id: "task.one", max_concurrent_runs: 2 },
      { task_id: "task.two", max_concurrent_runs: 1 }
    ]));
    assert.equal(queries.some((query) => query.sql === "begin"), true);
    assert.equal(queries.some((query) => query.sql === "commit"), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
    assert.equal(claimed?.payload.status, "running");
    assert.equal(claimed?.payload.taskId, "task.two");
    assert.equal(claimed?.payload.workerId, "worker-a");
  });

  it("rejects oversized or inconsistent claim parameters before PostgreSQL", async () => {
    const persistence = new PostgresPlatformGovernedExternalTaskPersistence(
      { connect: async () => { throw new Error("must not connect"); } } as never,
      async () => undefined,
      async (_key, task) => task()
    );
    const supportedTaskIds = Array.from({ length: 257 }, (_, index) => `task-${index}`);

    await assert.rejects(
      () => persistence.claimNextRun("foundry", {
        workerId: "worker-a",
        supportedTaskIds,
        taskConcurrency: supportedTaskIds.map((taskId) => ({ taskId, maxConcurrentRuns: 1 })),
        leaseMs: 60_000,
        now: "2026-07-16T06:00:00.000Z"
      }),
      /between 1 and 256 supported task ids/
    );
    await assert.rejects(
      () => persistence.claimNextRun("foundry", {
        workerId: "worker-a",
        supportedTaskIds: ["task.one", "task.two"],
        taskConcurrency: [{ taskId: "task.one", maxConcurrentRuns: 1 }],
        leaseMs: 60_000,
        now: "2026-07-16T06:00:00.000Z"
      }),
      /one bounded concurrency policy per supported task id/
    );
  });

  it("waits on only the oldest candidate when every non-blocking task lock is busy", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = queryClient(queries, (sql) => {
      if (sql.includes("select policies.task_id")) {
        return { rows: [{ task_id: "task.one", max_concurrent_runs: 2 }], rowCount: 1 };
      }
      if (sql.includes("pg_try_advisory_xact_lock")) {
        return { rows: [{ locked: false }], rowCount: 1 };
      }
      if (sql.includes("with candidate as")) {
        return { rows: [runRow({ status: "running", attempt: 1, workerId: "worker-b" })], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const persistence = new PostgresPlatformGovernedExternalTaskPersistence(
      { connect: async () => client } as never,
      async () => undefined,
      async (_key, task) => task()
    );

    const claimed = await persistence.claimNextRun("foundry", {
      workerId: "worker-b",
      supportedTaskIds: ["task.one"],
      taskConcurrency: [{ taskId: "task.one", maxConcurrentRuns: 2 }],
      leaseMs: 60_000,
      now: "2026-07-16T06:00:00.000Z"
    });

    const tryLockIndex = queries.findIndex((query) => query.sql.includes("pg_try_advisory_xact_lock"));
    const blockingLockIndex = queries.findIndex((query) => query.sql.includes("pg_advisory_xact_lock"));
    const claimIndex = queries.findIndex((query) => query.sql.includes("with candidate as"));
    assert.ok(tryLockIndex >= 0);
    assert.ok(blockingLockIndex > tryLockIndex);
    assert.ok(claimIndex > blockingLockIndex);
    assert.equal(queries[blockingLockIndex]?.params?.[3], "task.one");
    assert.equal(claimed?.payload.workerId, "worker-b");
  });

  it("commits run state and its transition event through one dedicated-table transaction", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = queryClient(queries, () => ({ rows: [], rowCount: 1 }));
    const persistence = new PostgresPlatformGovernedExternalTaskPersistence(
      { connect: async () => client } as never,
      async () => undefined,
      async (_key, task) => task()
    );
    const run = queuedRun();

    await persistence.commit("foundry", [{
      kind: "run.upsert",
      record: {
        recordId: run.runId,
        payload: run,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt
      }
    }, {
      kind: "event.append",
      event: {
        eventType: "governed_external_task.queued",
        recordId: run.runId,
        payload: { taskId: run.taskId, status: run.status }
      }
    }]);

    const upsert = queries.find((query) => query.sql.includes("insert into platform_governed_external_task_runs"));
    const event = queries.find((query) => query.sql.includes("insert into platform_events"));
    assert.ok(upsert);
    assert.ok(event);
    assert.match(upsert.sql, /on conflict \(organization_id, space_id, namespace, run_id\)/);
    assert.equal(upsert.params?.length, 17);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
    assert.ok(queries.indexOf(upsert) < queries.indexOf(event));
    const commit = queries.find((query) => query.sql === "commit");
    assert.ok(commit);
    assert.ok(queries.indexOf(event) < queries.indexOf(commit));
    assert.match(queries.at(-1)?.sql ?? "", /set_config\('foundry\.organization_id', '', false\)/);
  });

  it("rolls back the transaction when an expected run version no longer matches", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = queryClient(queries, (sql) => ({
      rows: [],
      rowCount: sql.includes("update platform_governed_external_task_runs") ? 0 : 1
    }));
    const persistence = new PostgresPlatformGovernedExternalTaskPersistence(
      { connect: async () => client } as never,
      async () => undefined,
      async (_key, task) => task()
    );
    const run = queuedRun();

    await assert.rejects(
      () => persistence.commit("foundry", [{
        kind: "run.upsert",
        record: {
          recordId: run.runId,
          payload: { ...run, status: "cancelled" },
          createdAt: run.createdAt,
          updatedAt: "2026-07-16T06:01:00.000Z"
        },
        expected: { updatedAt: run.updatedAt, payloadStatus: "queued" }
      }, {
        kind: "event.append",
        event: {
          eventType: "governed_external_task.cancelled",
          recordId: run.runId,
          payload: { taskId: run.taskId, status: "cancelled" }
        }
      }]),
      PlatformPersistenceConflictError
    );

    assert.equal(queries.some((query) => query.sql === "rollback"), true);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_events")), false);
    assert.equal(queries.some((query) => query.sql === "commit"), false);
  });

  it("pushes supported run filters into dedicated indexed columns", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = queryClient(queries, (sql) => sql.includes("from platform_governed_external_task_runs")
      ? { rows: [runRow()], rowCount: 1 }
      : { rows: [], rowCount: 0 });
    const persistence = new PostgresPlatformGovernedExternalTaskPersistence(
      { connect: async () => client } as never,
      async () => undefined,
      async (_key, task) => task()
    );

    const runs = await persistence.listRuns("foundry", {
      limit: 25,
      payloadTextFilters: [
        { path: ["taskId"], equals: "task.one" },
        { path: ["status"], equals: "queued" }
      ]
    });

    const query = queries.find((item) => item.sql.includes("from platform_governed_external_task_runs"));
    assert.ok(query);
    assert.match(query.sql, /task_id = \$4/);
    assert.match(query.sql, /status = \$5/);
    assert.match(query.sql, /limit \$6/);
    assert.deepEqual(query.params, ["platform", "platform-default", "foundry", "task.one", "queued", 25]);
    assert.equal(runs[0]?.recordId, "run-one");
  });
});

function queryClient(
  queries: Array<{ sql: string; params?: unknown[] }>,
  response: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return response(sql, params);
    },
    release: () => undefined
  };
}

function queuedRun(): GovernedExternalTaskRunRecord {
  return {
    kind: "governed_external_task_run",
    runId: "run-one",
    taskId: "task.one",
    idempotencyKey: "approval-one:task-one",
    approvalId: "approval-one",
    status: "queued",
    requestedBy: "requester",
    approvedBy: "reviewer",
    parameters: {},
    attempt: 0,
    maxAttempts: 2,
    createdAt: "2026-07-16T05:00:00.000Z",
    updatedAt: "2026-07-16T05:00:00.000Z",
    queuedAt: "2026-07-16T05:00:00.000Z"
  };
}

function runRow(overrides: Partial<GovernedExternalTaskRunRecord> = {}) {
  const payload = { ...queuedRun(), ...overrides };
  return {
    record_id: payload.runId,
    payload,
    created_at: payload.createdAt,
    updated_at: payload.updatedAt
  };
}
