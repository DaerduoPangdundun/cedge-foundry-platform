import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PlatformMaterializationJobStateConflictError,
  type PlatformMaterializationJobRecord
} from "../../platform_materialization_persistence.js";
import {
  cancelQueuedPostgresMaterializationJobOrThrow,
  cancelExpiredRunningPostgresMaterializationJobOrThrow,
  completePostgresMaterializationJob,
  PostgresPlatformMaterializationPersistence,
  renewPostgresMaterializationJobLease,
  upsertPostgresMaterializationJobs
} from "../domains/platform_persistence_postgres_materializations.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("Postgres materialization persistence", () => {
  it("bulk upserts materialization jobs through one recordset statement", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    };

    await upsertPostgresMaterializationJobs(client as never, [
      {
        ...TEST_TENANT,
        kind: "materialization-job.upsert",
        namespace: "foundry",
        job: materializationJob("job-a")
      },
      {
        ...TEST_TENANT,
        kind: "materialization-job.upsert",
        namespace: "foundry",
        job: materializationJob("job-b")
      }
    ]);

    const upsert = queries.find((query) => query.sql.includes("insert into platform_materialization_jobs"));
    assert.ok(upsert);
    assert.match(upsert.sql, /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(upsert.sql, /on conflict \(organization_id, space_id, namespace, job_id\)/);
    const rows = JSON.parse(String(upsert.params?.[0])) as Array<{
      job_id: string;
      materialization_id: string;
      target_kind: string;
      input_checkpoint_seq: number;
    }>;
    assert.deepEqual(rows.map((row) => row.job_id), ["job-a", "job-b"]);
    assert.equal(rows[0]?.materialization_id, "object-index:support-request");
    assert.equal(rows[0]?.target_kind, "object_type");
    assert.equal(rows[0]?.input_checkpoint_seq, 42);
  });

  it("bounds large materialization job payloads by encoded bytes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    };
    const largeDetail = "x".repeat(3 * 1024 * 1024);

    await upsertPostgresMaterializationJobs(client as never, Array.from({ length: 3 }, (_, index) => ({
      ...TEST_TENANT,
      kind: "materialization-job.upsert" as const,
      namespace: "foundry",
      job: materializationJob(`large-job-${index}`, {
        progress: { phase: "queued", message: `${largeDetail}-${index}` }
      })
    })));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_materialization_jobs"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });

  it("claims the next queued materialization with a skip-locked lease update", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("update platform_materialization_jobs jobs")) {
          return {
            rows: [materializationJobRow()],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformMaterializationPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const claimed = await persistence.claimNextMaterializationJob("foundry", {
      ...TEST_TENANT,
      workerId: "worker-a",
      leaseMs: 60_000,
      kinds: ["object_index_rebuild"],
      projectId: "project-one",
      now: "2026-06-19T00:01:00.000Z"
    });

    const claim = queries.find((query) => query.sql.includes("update platform_materialization_jobs jobs"));
    assert.ok(claim);
    assert.match(claim.sql, /for update skip locked/);
    assert.match(claim.sql, /status = 'queued' or \(status = 'running' and lease_until <=/);
    assert.match(claim.sql, /worker_id = \$5::text/);
    assert.match(claim.sql, /progress = coalesce\(jobs\.progress, '\{\}'::jsonb\)/);
    assert.match(claim.sql, /'phase', 'running'/);
    assert.match(claim.sql, /'progress', coalesce\(jobs\.progress, '\{\}'::jsonb\)/);
    assert.match(claim.sql, /'workerId', \$5::text/);
    assert.match(claim.sql, /'leaseToken', \$6::text/);
    assert.deepEqual(claim.params?.slice(0, 5), [
      "platform",
      "platform-default",
      "foundry",
      "2026-06-19T00:01:00.000Z",
      "worker-a"
    ]);
    assert.equal(claimed?.jobId, "job-a");
    assert.equal(claimed?.status, "running");
    assert.equal(claimed?.workerId, "worker-a");
    assert.equal(claimed?.target.expectedSnapshotId, "snapshot-before");
    assert.equal(claimed?.target.idempotencyKey, "activation-one");
    assert.equal(claimed?.target.approvalId, "approval-one");
    assert.equal(queries.some((query) => query.sql === "begin"), true);
    assert.equal(queries.some((query) => query.sql === "commit"), true);
  });

  it("completes materialization jobs only when the running lease still matches", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("update platform_materialization_jobs")) return { rows: [], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
    };

    const completed = await completePostgresMaterializationJob(client as never, {
      ...TEST_TENANT,
      kind: "materialization-job.upsert",
      namespace: "foundry",
      job: materializationJob("job-a", {
        status: "succeeded",
        workerId: "worker-a",
        leaseToken: "lease-token",
        leaseUntil: "2026-06-19T00:03:00.000Z",
        startedAt: "2026-06-19T00:01:00.000Z",
        finishedAt: "2026-06-19T00:02:00.000Z",
        updatedAt: "2026-06-19T00:02:00.000Z",
        output: { kind: "projection", snapshotId: "snapshot-one" },
        progress: { phase: "succeeded" }
      })
    });

    const update = queries.find((query) => query.sql.includes("update platform_materialization_jobs"));
    assert.equal(completed, true);
    assert.ok(update);
    assert.match(update.sql, /set status = \$5/);
    assert.match(update.sql, /and status = 'running'/);
    assert.match(update.sql, /and worker_id = \$20/);
    assert.match(update.sql, /and lease_token = \$21/);
    assert.match(update.sql, /and lease_until > \$7::timestamptz/);
    assert.equal(update.params?.length, 21);
    assert.equal(update.params?.[4], "succeeded");
    assert.equal(update.params?.[19], "worker-a");
    assert.equal(update.params?.[20], "lease-token");
    assert.equal(update.params?.[15], "snapshot-one");

    queries.length = 0;
    const staleClient = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("update platform_materialization_jobs")) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 0 };
      }
    };
    const stale = await completePostgresMaterializationJob(staleClient as never, {
      ...TEST_TENANT,
      kind: "materialization-job.upsert",
      namespace: "foundry",
      job: materializationJob("job-a", {
        status: "failed",
        workerId: "stale-worker",
        leaseToken: "stale-token",
        finishedAt: "2026-06-19T00:02:00.000Z",
        updatedAt: "2026-06-19T00:02:00.000Z",
        progress: { phase: "failed" }
      })
    });
    assert.equal(stale, false);
  });

  it("renews a materialization lease only for its current unexpired owner", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 1 };
      }
    };

    const renewed = await renewPostgresMaterializationJobLease(
      client as never,
      "foundry",
      {
        ...TEST_TENANT,
        jobId: "job-a",
        workerId: "worker-a",
        leaseToken: "lease-token",
        leaseMs: 60_000,
        now: "2026-06-19T00:01:30.000Z"
      },
      TEST_TENANT
    );

    assert.equal(renewed, true);
    const update = queries.find((query) => query.sql.includes("update platform_materialization_jobs"));
    assert.ok(update);
    assert.match(update.sql, /and status = 'running'/);
    assert.match(update.sql, /and worker_id = \$7/);
    assert.match(update.sql, /and lease_token = \$8/);
    assert.match(update.sql, /and lease_until > \$5::timestamptz/);
    assert.equal(update.params?.[5], "2026-06-19T00:02:30.000Z");
  });

  it("cancels materialization jobs only while they are still queued", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const canceledJob = materializationJob("job-cancel", {
      status: "canceled",
      updatedAt: "2026-06-19T00:00:30.000Z",
      finishedAt: "2026-06-19T00:00:30.000Z",
      progress: { phase: "canceled", message: "operator canceled" },
      diagnostics: ["canceledBy=operator"]
    });
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("update platform_materialization_jobs")) return { rows: [], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
    };
    await cancelQueuedPostgresMaterializationJobOrThrow(client as never, {
      ...TEST_TENANT,
      kind: "materialization-job.cancel-queued",
      namespace: "foundry",
      job: canceledJob
    });
    const update = queries.find((query) => query.sql.includes("update platform_materialization_jobs"));
    assert.ok(update);
    assert.match(update.sql, /set status = 'canceled'/);
    assert.match(update.sql, /and status = 'queued'/);
    assert.equal(update.params?.[3], "job-cancel");

    const claimedClient = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    };
    await assert.rejects(
      cancelQueuedPostgresMaterializationJobOrThrow(claimedClient as never, {
        ...TEST_TENANT,
        kind: "materialization-job.cancel-queued",
        namespace: "foundry",
        job: canceledJob
      }),
      PlatformMaterializationJobStateConflictError
    );
  });

  it("cancels running jobs only when the exact lease is expired", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const canceledAt = "2026-06-19T00:02:00.000Z";
    const canceledJob = materializationJob("job-expired", {
      status: "canceled",
      updatedAt: canceledAt,
      finishedAt: canceledAt,
      progress: { phase: "canceled", message: "expired legacy lease" },
      diagnostics: ["canceledBy=history-reconciler"]
    });
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("update platform_materialization_jobs")) return { rows: [], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
    };
    await cancelExpiredRunningPostgresMaterializationJobOrThrow(client as never, {
      ...TEST_TENANT,
      kind: "materialization-job.cancel-expired-running",
      namespace: "foundry",
      job: canceledJob,
      expectedWorkerId: "legacy-worker",
      expectedLeaseToken: "legacy-lease",
      canceledAt
    });
    const update = queries.find((query) => query.sql.includes("update platform_materialization_jobs"));
    assert.ok(update);
    assert.match(update.sql, /and status = 'running'/);
    assert.match(update.sql, /and worker_id = \$10/);
    assert.match(update.sql, /and lease_token = \$11/);
    assert.match(update.sql, /and lease_until <= \$12::timestamptz/);
    assert.match(update.sql, /worker_id = null/);
    assert.equal(update.params?.[9], "legacy-worker");
    assert.equal(update.params?.[10], "legacy-lease");
    assert.equal(update.params?.[11], canceledAt);
  });
});

function materializationJob(
  jobId: string,
  overrides: Partial<PlatformMaterializationJobRecord> = {}
): PlatformMaterializationJobRecord {
  return {
    jobId,
    materializationId: "object-index:support-request",
    kind: "object_index_rebuild",
    status: "queued",
    target: {
      kind: "object_type",
      projectId: "project-one",
      objectTypeId: "SupportRequest"
    },
    trigger: "projection_lag",
    requestedAt: "2026-06-19T00:00:00.000Z",
    queuedAt: "2026-06-19T00:00:00.000Z",
    updatedAt: "2026-06-19T00:00:00.000Z",
    priority: 50,
    inputCheckpointSeq: 42,
    progress: { phase: "queued" },
    ...overrides
  };
}

function materializationJobRow() {
  return {
    organization_id: "platform",
    space_id: "platform-default",
    namespace: "foundry",
    job_id: "job-a",
    materialization_id: "object-index:support-request",
    kind: "object_index_rebuild",
    status: "running",
    target_kind: "object_type",
    project_id: "project-one",
    resource_id: null,
    resource_type: null,
    object_type_id: "SupportRequest",
    object_set_id: null,
    projection_id: null,
    stream: null,
    runtime_id: null,
    priority: 50,
    trigger: "projection_lag",
    requested_at: "2026-06-19T00:00:00.000Z",
    queued_at: "2026-06-19T00:00:00.000Z",
    started_at: "2026-06-19T00:01:00.000Z",
    finished_at: null,
    updated_at: "2026-06-19T00:01:00.000Z",
    created_by: null,
    worker_id: "worker-a",
    lease_token: "lease-token",
    lease_until: "2026-06-19T00:02:00.000Z",
    input_snapshot_id: null,
    input_checkpoint_seq: 42,
    output_kind: null,
    output_dataset_id: null,
    output_blob_ref: null,
    output_project_id: null,
    output_resource_id: null,
    output_transaction_id: null,
    output_snapshot_id: null,
    progress: { phase: "running" },
    diagnostics: [],
    payload: {
      target: {
        kind: "object_type",
        projectId: "project-one",
        objectTypeId: "SupportRequest",
        expectedSnapshotId: "snapshot-before",
        idempotencyKey: "activation-one",
        approvalId: "approval-one"
      }
    }
  };
}
