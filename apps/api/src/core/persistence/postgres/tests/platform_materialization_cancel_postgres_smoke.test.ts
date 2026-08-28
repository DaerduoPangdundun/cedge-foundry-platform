import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import {
  PlatformMaterializationJobStateConflictError,
  type PlatformMaterializationJobRecord
} from "../../platform_materialization_persistence.js";
import {
  cancelQueuedPostgresMaterializationJobOrThrow,
  PostgresPlatformMaterializationPersistence
} from "../domains/platform_persistence_postgres_materializations.js";

const enabled = process.env.FOUNDRY_MATERIALIZATION_CANCEL_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("queued materialization cancellation is atomic in real PostgreSQL", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_MATERIALIZATION_CANCEL_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  const pool = new pg.Pool({ connectionString });
  const namespace = `materialization-cancel-smoke-${Date.now()}`;
  const persistence = new PostgresPlatformMaterializationPersistence(pool, async () => undefined);
  const queued = job("queued-job", "queued");
  const running = job("running-job", "running");
  try {
    await persistence.upsertMaterializationJob(namespace, queued);
    await persistence.upsertMaterializationJob(namespace, running);
    const client = await pool.connect();
    try {
      const canceled = {
        ...queued,
        status: "canceled" as const,
        updatedAt: "2026-07-21T02:01:00.000Z",
        finishedAt: "2026-07-21T02:01:00.000Z",
        progress: { phase: "canceled", message: "smoke cancellation" },
        diagnostics: ["canceledBy=postgres-smoke"]
      };
      await cancelQueuedPostgresMaterializationJobOrThrow(client, {
        kind: "materialization-job.cancel-queued",
        namespace,
        job: canceled
      });
      await assert.rejects(
        cancelQueuedPostgresMaterializationJobOrThrow(client, {
          kind: "materialization-job.cancel-queued",
          namespace,
          job: { ...running, status: "canceled", finishedAt: canceled.finishedAt }
        }),
        PlatformMaterializationJobStateConflictError
      );
    } finally {
      client.release();
    }
    assert.equal((await persistence.getMaterializationJob(namespace, queued.jobId))?.status, "canceled");
    assert.equal((await persistence.getMaterializationJob(namespace, running.jobId))?.status, "running");
  } finally {
    await pool.query("delete from platform_materialization_jobs where namespace = $1", [namespace]);
    await pool.end();
  }
});

function job(jobId: string, status: "queued" | "running"): PlatformMaterializationJobRecord {
  return {
    jobId,
    materializationId: "object-index:project:smoke",
    kind: "object_index_rebuild",
    status,
    target: {
      kind: "projection",
      projectionId: "object-index",
      projectId: "project-smoke",
      approvalId: "approval-smoke",
      idempotencyKey: "plan-smoke"
    },
    trigger: "api",
    requestedAt: "2026-07-21T02:00:00.000Z",
    queuedAt: "2026-07-21T02:00:00.000Z",
    updatedAt: "2026-07-21T02:00:00.000Z",
    ...(status === "running" ? {
      startedAt: "2026-07-21T02:00:30.000Z",
      workerId: "worker-smoke",
      leaseToken: "lease-smoke",
      leaseUntil: "2026-07-21T02:05:00.000Z"
    } : {})
  };
}
