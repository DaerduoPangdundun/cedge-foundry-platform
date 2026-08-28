import assert from "node:assert/strict";
import test from "node:test";

import { enqueueMaterializationJobRows } from "./run_foundry_platform_db_maintenance_job_queue.mjs";

test("materialization queue helper groups tenant rows in one transaction", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql === "insert jobs") {
        const rows = JSON.parse(params[0]);
        return { rows: rows.map((row) => ({ job_id: row.job_id })) };
      }
      return { rows: [] };
    }
  };

  const queued = await enqueueMaterializationJobRows(client, [
    { organization_id: "org-a", space_id: "space-a", job_id: "a-1" },
    { organization_id: "org-b", space_id: "space-b", job_id: "b-1" },
    { organization_id: "org-a", space_id: "space-a", job_id: "a-2" }
  ], {
    insertSql: "insert jobs",
    mapQueuedRow: (row, group) => ({
      jobId: row.job_id,
      organizationId: group.organizationId,
      spaceId: group.spaceId
    })
  });

  assert.deepEqual(queries.map((query) => query.sql), [
    "begin",
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    "insert jobs",
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    "insert jobs",
    "commit"
  ]);
  assert.deepEqual(queries[1].params, ["org-a", "space-a"]);
  assert.deepEqual(queries[3].params, ["org-b", "space-b"]);
  assert.deepEqual(queued.map((job) => job.jobId), ["a-1", "a-2", "b-1"]);
});

test("materialization queue helper rolls back and preserves the insertion error", async () => {
  const queries = [];
  const insertionError = new Error("insert failed");
  const client = {
    async query(sql) {
      queries.push(sql);
      if (sql === "insert jobs") throw insertionError;
      if (sql === "rollback") throw new Error("rollback failed");
      return { rows: [] };
    }
  };

  await assert.rejects(
    enqueueMaterializationJobRows(client, [
      { organization_id: "org-a", space_id: "space-a", job_id: "a-1" }
    ], {
      insertSql: "insert jobs",
      mapQueuedRow: () => ({})
    }),
    insertionError
  );
  assert.deepEqual(queries, [
    "begin",
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    "insert jobs",
    "rollback"
  ]);
});
