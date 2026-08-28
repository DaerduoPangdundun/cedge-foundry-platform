import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionOperationRecord,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import {
  deletePostgresDataConnectionSyncSchedule,
  PostgresDataConnectionAuditPersistence,
  upsertPostgresDataConnectionWriteBackProposal
} from "../domains/platform_persistence_postgres_data_connection.js";

describe("Postgres Data Connection writeback and operations persistence", () => {
  it("deletes an exact tenant-scoped sync schedule", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    await deletePostgresDataConnectionSyncSchedule(postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.sync-schedule.delete",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      scheduleId: "schedule-visible"
    });

    const deletion = queries.find((query) => query.sql.includes("delete from platform_data_connection_sync_schedules"));
    assert.ok(deletion);
    assert.equal(deletion.params?.[2], "runtime-one");
    assert.equal(deletion.params?.[3], "schedule-visible");
  });

  it("upserts writeback proposals through the dedicated Data Connection table", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    });

    await upsertPostgresDataConnectionWriteBackProposal(client as never, {
      kind: "data-connection.writeback-proposal.upsert",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      proposal: proposalRecord({
        proposalId: "dcwb-postgres-1",
        executedAt: "2026-06-14T10:00:00.000Z"
      })
    });

    const upsert = queries.find((query) => query.sql.includes("insert into platform_data_connection_writeback_proposals"));
    assert.ok(upsert);
    assert.equal(upsert.params?.[2], "runtime-one");
    assert.equal(upsert.params?.[3], "dcwb-postgres-1");
    assert.equal(upsert.params?.[4], "dry_run_ready");
    assert.equal(upsert.params?.[22], "2026-06-14T10:00:00.000Z");
    assert.deepEqual(JSON.parse(String(upsert.params?.[27])).records[0].fields, { Name: "Updated title" });
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("lists and reads writeback proposals with project/resource filtering", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const visible = proposalRecord({
      proposalId: "dcwb-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "codebeamer-tracker-3538",
      createdAt: "2026-06-14T11:00:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (
          sql.includes("from platform_data_connection_writeback_proposals")
          && sql.includes("proposal_id = $4")
          && !params?.includes("other-project")
        ) {
          return { rows: [{ payload: visible }], rowCount: 1 };
        }
        if (sql.includes("from platform_data_connection_writeback_proposals") && !sql.includes("proposal_id = $4")) {
          return { rows: [proposalPageRow(visible)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const listed = await audit.listWriteBackProposalsPage("runtime-one", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "demo-manufacturing-ops",
      resourceId: "codebeamer-tracker-3538",
      limit: 10
    });
    const read = await audit.getWriteBackProposal("runtime-one", "dcwb-visible", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "demo-manufacturing-ops",
      resourceId: "codebeamer-tracker-3538"
    });
    const hiddenRead = await audit.getWriteBackProposal("runtime-one", "dcwb-visible", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "other-project"
    });

    assert.deepEqual(listed.proposals.map((proposal) => proposal.proposalId), ["dcwb-visible"]);
    assert.equal(read?.proposalId, "dcwb-visible");
    assert.equal(hiddenRead, null);
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(queries.some((query) => query.params?.includes("demo-manufacturing-ops")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("pages writeback proposals through keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = proposalRecord({
      proposalId: "dcwb-page-b",
      projectId: "demo-manufacturing-ops",
      createdAt: "2026-06-14T11:00:00.000Z"
    });
    const second = proposalRecord({
      proposalId: "dcwb-page-a",
      projectId: "demo-manufacturing-ops",
      createdAt: "2026-06-14T10:00:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_writeback_proposals")) {
          return {
            rows: [proposalPageRow(first), proposalPageRow(second)],
            rowCount: 2
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listWriteBackProposalsPage("runtime-one", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "demo-manufacturing-ops",
      limit: 1,
      cursor: { createdAt: "2026-06-14T12:00:00.000Z", proposalId: "dcwb-page-c" }
    });

    assert.deepEqual(page.proposals.map((proposal) => proposal.proposalId), ["dcwb-page-b"]);
    assert.deepEqual(page.nextCursor, { createdAt: "2026-06-14T11:00:00.000Z", proposalId: "dcwb-page-b" });
    const pageQuery = queries.find((query) => query.sql.includes("from platform_data_connection_writeback_proposals"));
    assert.ok(pageQuery);
    assert.match(pageQuery.sql, /created_at < \$5::timestamptz/);
    assert.match(pageQuery.sql, /proposal_id < \$6/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });

  it("summarizes and selects writeback drain candidates without reading proposal history", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const runnable = proposalRecord({ proposalId: "dcwb-runnable", status: "approved" });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("with filtered as")) {
          return {
            rows: [{
              total: "13",
              review: "2",
              approved: "1",
              runnable: "1",
              waiting_retry: "1",
              failed: "3",
              executed: "4",
              rejected: "3",
              field_conflicts: "2",
              edited_resolutions: "1",
              oldest_review_at: new Date("2026-06-10T00:00:00.000Z"),
              activity: [{
                date: "2026-06-14",
                created: 2,
                approved: 1,
                rejected: 0,
                executed: 0,
                failed: 0,
                reconciled: 0
              }]
            }],
            rowCount: 1
          };
        }
        if (sql.includes("select payload")) return { rows: [{ payload: runnable }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const scope = {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "demo-manufacturing-ops"
    };

    const summary = await audit.summarizeWriteBackProposals("runtime-one", {
      ...scope,
      now: "2026-06-14T12:00:00.000Z"
    });
    const candidates = await audit.listWriteBackProposalCandidates("runtime-one", {
      ...scope,
      selection: "runnable",
      dueAt: "2026-06-14T12:00:00.000Z",
      limit: 5
    });

    assert.equal(summary.total, 13);
    assert.equal(summary.runnable, 1);
    assert.equal(summary.activity?.[0]?.created, 2);
    assert.deepEqual(candidates.map((proposal) => proposal.proposalId), ["dcwb-runnable"]);
    const summaryQuery = queries.find((query) => query.sql.includes("with filtered as"));
    const candidateQuery = queries.find((query) => query.sql.includes("select payload"));
    assert.ok(summaryQuery);
    assert.match(summaryQuery.sql, /count\(\*\) filter/);
    assert.match(summaryQuery.sql, /jsonb_path_query_array/);
    assert.ok(candidateQuery);
    assert.match(candidateQuery.sql, /status = 'approved'/);
    assert.match(candidateQuery.sql, /next_retry_at is null or next_retry_at <= \$4::timestamptz/);
    assert.equal(candidateQuery.params?.at(-1), 5);
  });

  it("pages operations through finishedAt keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = operationRecord("operation-page-b", "2026-07-10T05:00:00.000Z");
    const second = operationRecord("operation-page-a", "2026-07-10T04:00:00.000Z");
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_execution_records")) {
          return { rows: [operationRecordRow(first), operationRecordRow(second)], rowCount: 2 };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listOperationsPage("runtime-one", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "demo-manufacturing-ops",
      operationType: "test_source",
      limit: 1,
      cursor: { finishedAt: "2026-07-10T06:00:00.000Z", operationId: "operation-page-c" }
    });

    assert.deepEqual(page.operations.map((operation) => operation.operationId), ["operation-page-b"]);
    assert.deepEqual(page.nextCursor, {
      finishedAt: "2026-07-10T05:00:00.000Z",
      operationId: "operation-page-b"
    });
    const query = queries.find((candidate) => candidate.sql.includes("from platform_execution_records"));
    assert.ok(query);
    assert.match(query.sql, /metadata @> \$6::jsonb/);
    assert.match(query.sql, /finished_at < \$7::timestamptz/);
    assert.match(query.sql, /execution_id < \$8/);
    assert.equal(query.params?.[5], JSON.stringify({ operationType: "test_source" }));
    assert.equal(query.params?.at(-1), 2);
  });
});

function postgresClient(
  query: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    query: async (sql: string, params?: unknown[]) => query(sql, params),
    release: () => undefined
  };
}

function proposalPageRow(proposal: DataConnectionWriteBackProposalRecord) {
  return {
    payload: proposal,
    created_at: new Date(proposal.createdAt),
    proposal_id: proposal.proposalId
  };
}

function proposalRecord(
  overrides: Partial<DataConnectionWriteBackProposalRecord> = {}
): DataConnectionWriteBackProposalRecord {
  return {
    proposalId: "dcwb-postgres",
    status: "dry_run_ready",
    approvalRequired: true,
    executionMode: "dry_run",
    title: "Update Codebeamer item",
    target: "tracker:3538",
    createdAt: "2026-06-14T09:00:00.000Z",
    dryRun: true,
    nextActions: ["Review dry-run result."],
    projectId: "demo-manufacturing-ops",
    resourceId: "codebeamer-tracker-3538",
    resourceType: "data-connection-source",
    sourceTypeId: "codebeamer-rest",
    objectRef: "tracker:3538",
    operationId: "operation-dry-run",
    action: "update",
    records: [{
      recordId: "1552",
      expectedRevision: "1",
      currentFields: { Name: "Current title" },
      fields: { Name: "Updated title" }
    }],
    recordCount: 1,
    blockedCount: 0,
    completedCount: 1,
    ...overrides
  };
}

function operationRecord(operationId: string, finishedAt: string): DataConnectionOperationRecord {
  return {
    operationId,
    projectId: "demo-manufacturing-ops",
    operationType: "test_source",
    targetKind: "source",
    targetId: "source-one",
    targetName: "Source one",
    status: "completed",
    detail: "Completed",
    diagnostics: [],
    icon: "database",
    createdAt: finishedAt,
    finishedAt,
    provenance: {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay"
    }
  };
}

function operationRecordRow(operation: DataConnectionOperationRecord) {
  return {
    body: operation,
    finished_at: operation.finishedAt,
    execution_id: `data-connection/operation/${operation.operationId}`
  };
}
