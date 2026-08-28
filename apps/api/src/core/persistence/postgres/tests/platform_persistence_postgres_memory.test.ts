import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { PostgresPlatformMemoryPersistence } from "../domains/platform_persistence_postgres_memory.js";

const TEST_TENANT = { organizationId: "org-memory", spaceId: "space-memory" } as const;

describe("PostgresPlatformMemoryPersistence", () => {
  it("stores long-turn ingest jobs and queue pointers in dedicated Memory tables", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const job = longTurnJob({
      jobId: "ltm-job-visible",
      status: "queued",
      projectId: "demo-manufacturing-ops",
      resourceId: "long-turn-memory",
      updatedAt: "2026-06-20T10:05:00.000Z"
    });
    const pool = postgresPool((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_memory_ingest_jobs")) {
        return { rows: [{ payload: job }], rowCount: 1 };
      }
      if (sql.includes("from platform_memory_ingest_job_queue")) {
        return { rows: [{ payload: { jobId: job.jobId, status: job.status } }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const memory = new PostgresPlatformMemoryPersistence(pool as never, async () => undefined);

    await memory.upsertLongTurnIngestJob(
      {
        ...TEST_TENANT,
        namespace: "default",
        jobId: job.jobId,
        job,
        status: job.status,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt
      },
      {
        ...TEST_TENANT,
        namespace: "default",
        jobId: job.jobId,
        pointer: { jobId: job.jobId, status: job.status, projectId: job.projectId },
        status: job.status,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt
      },
      {
        ...TEST_TENANT,
        namespace: "default",
        area: "memory",
        eventType: "memory.long_turn.ingest_job.queued",
        recordId: job.jobId,
        payload: { jobId: job.jobId }
      }
    );
    const read = await memory.getLongTurnIngestJob<typeof job>("default", job.jobId, TEST_TENANT);
    const listed = await memory.listLongTurnIngestJobs<typeof job>("default", 10, TEST_TENANT);
    const queued = await memory.listLongTurnIngestJobQueuePointers<{ jobId: string }>("default", 10, {
      organizationId: "org-memory",
      spaceId: "space-memory"
    });

    const jobUpsert = queries.find((query) => query.sql.includes("insert into platform_memory_ingest_jobs"));
    const queueUpsert = queries.find((query) => query.sql.includes("insert into platform_memory_ingest_job_queue"));
    assert.ok(jobUpsert);
    assert.ok(queueUpsert);
    assert.equal(jobUpsert.params?.[2], "default");
    assert.equal(jobUpsert.params?.[3], "ltm-job-visible");
    assert.equal(jobUpsert.params?.[4], "queued");
    assert.equal(jobUpsert.params?.[5], "demo-manufacturing-ops");
    assert.equal(JSON.parse(String(jobUpsert.params?.[8])).resourceId, "long-turn-memory");
    assert.equal(queueUpsert.params?.[3], "ltm-job-visible");
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_events")), true);
    assert.equal(queries.some((query) => query.sql === "set local lock_timeout = '5000ms'"), true);
    assert.equal(queries.some((query) => query.sql === "set local idle_in_transaction_session_timeout = '15000ms'"), true);
    assert.equal(read?.jobId, "ltm-job-visible");
    assert.deepEqual(listed.map((record) => record.jobId), ["ltm-job-visible"]);
    assert.deepEqual(queued.map((record) => record.jobId), ["ltm-job-visible"]);
    const queueRead = queries.find((query) => query.sql.includes("from platform_memory_ingest_job_queue"));
    assert.deepEqual(queueRead?.params?.slice(0, 2), ["org-memory", "space-memory"]);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("keeps expected-status conflicts before queue pointer writes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const job = longTurnJob({ jobId: "ltm-conflict", status: "running" });
    const pool = postgresPool((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("update platform_memory_ingest_jobs")) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 1 };
    });
    const memory = new PostgresPlatformMemoryPersistence(pool as never, async () => undefined);

    await assert.rejects(
      () => memory.upsertLongTurnIngestJob(
        {
          ...TEST_TENANT,
          namespace: "default",
          jobId: job.jobId,
          job,
          status: job.status,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt
        },
        {
          ...TEST_TENANT,
          namespace: "default",
          jobId: job.jobId,
          pointer: { jobId: job.jobId, status: job.status },
          status: job.status,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt
        },
        {
          ...TEST_TENANT,
          namespace: "default",
          area: "memory",
          eventType: "memory.long_turn.ingest_job.running",
          recordId: job.jobId,
          payload: { jobId: job.jobId }
        },
        { payloadStatus: "queued" }
      ),
      PlatformPersistenceConflictError
    );

    assert.equal(queries.some((query) => query.sql.includes("update platform_memory_ingest_jobs")), true);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_memory_ingest_job_queue")), false);
    assert.equal(queries.some((query) => query.sql === "rollback"), true);
  });

  it("pages long-turn ingest jobs through keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = longTurnJob({
      jobId: "ltm-job-page-b",
      updatedAt: "2026-06-20T10:05:00.000Z"
    });
    const second = longTurnJob({
      jobId: "ltm-job-page-a",
      updatedAt: "2026-06-20T10:04:00.000Z"
    });
    const pool = postgresPool((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_memory_ingest_jobs")) {
        return {
          rows: [
            longTurnJobPageRow(first),
            longTurnJobPageRow(second)
          ],
          rowCount: 2
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const memory = new PostgresPlatformMemoryPersistence(pool as never, async () => undefined);

    const page = await memory.listLongTurnIngestJobsPage<LongTurnJob>("default", {
      ...TEST_TENANT,
      limit: 1,
      cursor: { updatedAt: "2026-06-20T10:06:00.000Z", jobId: "ltm-job-page-c" }
    });

    assert.deepEqual(page.jobs.map((job) => job.jobId), ["ltm-job-page-b"]);
    assert.deepEqual(page.nextCursor, { updatedAt: "2026-06-20T10:05:00.000Z", jobId: "ltm-job-page-b" });
    const pageQuery = queries.find((query) => query.sql.includes("from platform_memory_ingest_jobs"));
    assert.ok(pageQuery);
    assert.match(pageQuery.sql, /updated_at < \$4::timestamptz/);
    assert.match(pageQuery.sql, /job_id < \$5/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });

  it("pages long-turn ingest queue pointers through keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = longTurnJob({
      jobId: "ltm-queue-page-b",
      updatedAt: "2026-06-20T10:05:00.000Z"
    });
    const second = longTurnJob({
      jobId: "ltm-queue-page-a",
      updatedAt: "2026-06-20T10:04:00.000Z"
    });
    const pool = postgresPool((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_memory_ingest_job_queue")) {
        return {
          rows: [
            longTurnJobPageRow(first),
            longTurnJobPageRow(second)
          ],
          rowCount: 2
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const memory = new PostgresPlatformMemoryPersistence(pool as never, async () => undefined);

    const page = await memory.listLongTurnIngestJobQueuePointersPage<LongTurnJob>("default", {
      ...TEST_TENANT,
      limit: 1,
      cursor: { updatedAt: "2026-06-20T10:06:00.000Z", jobId: "ltm-queue-page-c" }
    });

    assert.deepEqual(page.pointers.map((job) => job.jobId), ["ltm-queue-page-b"]);
    assert.deepEqual(page.nextCursor, { updatedAt: "2026-06-20T10:05:00.000Z", jobId: "ltm-queue-page-b" });
    const pageQuery = queries.find((query) => query.sql.includes("from platform_memory_ingest_job_queue"));
    assert.ok(pageQuery);
    assert.match(pageQuery.sql, /updated_at < \$4::timestamptz/);
    assert.match(pageQuery.sql, /job_id < \$5/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });
});

function postgresPool(
  query: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => query(sql, params),
      release: () => undefined
    })
  };
}

function longTurnJob(overrides: Partial<LongTurnJob> = {}): LongTurnJob {
  return {
    jobId: "ltm-job",
    datasetId: "supplier-quality-long-turn",
    status: "queued",
    projectId: "demo-manufacturing-ops",
    resourceId: "long-turn-memory",
    resourceType: "long-turn-memory",
    createdAt: "2026-06-20T10:00:00.000Z",
    updatedAt: "2026-06-20T10:00:00.000Z",
    requestedDocuments: 1,
    completedDocuments: 0,
    chunks: 0,
    embedded: 0,
    failedEmbeddings: 0,
    ...overrides
  };
}

function longTurnJobPageRow(job: LongTurnJob) {
  return {
    payload: job,
    updated_at: new Date(job.updatedAt),
    job_id: job.jobId
  };
}

type LongTurnJob = {
  jobId: string;
  datasetId: string;
  status: "queued" | "running" | "completed" | "failed";
  projectId: string;
  resourceId: string;
  resourceType: string;
  createdAt: string;
  updatedAt: string;
  requestedDocuments: number;
  completedDocuments: number;
  chunks: number;
  embedded: number;
  failedEmbeddings: number;
};
